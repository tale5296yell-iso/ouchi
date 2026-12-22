import { type Context, Hono } from 'hono'
import { requireMember, requireUser } from '../auth/require'
import {
  blockedByRules,
  bookings,
  HORIZON,
  insertBookings,
  isAllDayCar,
  readExceptions,
} from '../car/rules'
import { projectCarFor } from '../car/share'
import { carConflict, carTimes, MAX_CAR_LENGTH, NO_OVERLAP } from '../car/sql'
import type { AppEnv } from '../env'
import { carMatcher, type HomeCar } from '../home/share'
import { nowSec } from '../lib/crypto'
import { isJstMidnight, MAX_LENGTH, MAX_RANGE, minuteAt } from '../lib/time'
import { text } from '../lib/validate'
import { type Exception, occurrences, occurrenceTimes } from './occurrences'
import { eventBatch } from './packing'
import { countBefore, isOccurrence, jstYmd, lastEnd, parseRule, withEnd } from './rrule'
import { indexExceptions, scheduleQueries } from './schedule'
import { type EventRecord, type EventView, projectEventFor, type Visibility } from './share'
import { moveShoppingLinks, shoppingLinksChanged } from './shoppingLinks'
import { shoppingToken } from './shoppingToken'

/*
 * 予定の API（PR 2-1。1回だけの予定。繰り返しは 2-5a）。architecture.md の 3.3・4章・5章。
 * - 読み取りは必ず projectEventFor を通す。SQL でも、ほかの人の非公開の予定は読まない（二重の守り）
 * - 見えない予定と無い予定は、同じ 404。見えるが本人でない予定の変更は 403
 * - 変更・削除は版（version）が合うときだけ。違えば 409
 * - 応答は Cache-Control: no-store
 */
export const events = new Hono<AppEnv>()
events.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

events.use('*', requireUser, requireMember)

// 準備を一緒に登録するときは、別のタブでログインし直していたら予定の保存前に止める。
events.use('*', async (c, next) => {
  const user = c.req.header('X-Prep-User')
  const member = c.req.header('X-Prep-Member')
  const family = c.req.header('X-Prep-Family')
  if (user !== undefined || member !== undefined || family !== undefined) {
    const me = c.get('me')
    if (
      user !== c.get('user').id ||
      member !== me.memberId ||
      family !== me.familyId ||
      me.role === 'child'
    ) {
      return c.json(
        { error: { code: 'scope_changed', message: 'ログイン状態を確認してください。' } },
        403,
      )
    }
  }
  await next()
})

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const tooLongCar = (c: C) => bad(c, '車の予約は7日までです')
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)

const MAX_MEMBERS = 10

const VISIBILITIES: readonly Visibility[] = ['private', 'busy', 'full']

const SELECT = `
  SELECT e.id, e.owner_user_id AS ownerUserId, om.id AS ownerMemberId, e.visibility,
         e.title, e.location, e.memo, e.category, e.all_day AS allDay,
         e.start_at AS startAt, e.end_at AS endAt, e.version, e.rrule,
         (SELECT group_concat(em.member_id) FROM event_members em
            JOIN members m ON m.id = em.member_id AND m.family_id = e.family_id AND m.deleted_at IS NULL
           WHERE em.event_id = e.id) AS memberIds,
         cr.id AS carId, cr.start_at AS carStartAt, cr.end_at AS carEndAt, cr.version AS carVersion,
         rl.before_min AS ruleBefore, rl.after_min AS ruleAfter
    FROM events e
    LEFT JOIN car_rules rl ON rl.event_id = e.id
    LEFT JOIN car_reservations cr ON cr.event_id = e.id AND cr.occurrence_key = 0
                                 AND cr.status = 'active' AND cr.family_id = e.family_id AND cr.user_id = e.owner_user_id
    LEFT JOIN members om ON om.user_id = e.owner_user_id AND om.family_id = e.family_id
                        AND om.deleted_at IS NULL
   WHERE e.family_id = ? AND e.deleted_at IS NULL
     AND NOT (e.visibility = 'private' AND e.owner_user_id != ?)`

type Row = Omit<
  EventRecord,
  'allDay' | 'memberIds' | 'car' | 'occurrenceKey' | 'carRule' | 'carOff'
> & {
  ruleBefore: number | null
  ruleAfter: number | null
  allDay: number
  memberIds: string | null
  carId: string | null
  carStartAt: number | null
  carEndAt: number | null
  carVersion: number | null
}

function toRecord({
  carId,
  carStartAt,
  carEndAt,
  carVersion,
  ruleBefore,
  ruleAfter,
  ...r
}: Row): EventRecord {
  return {
    ...r,
    allDay: Boolean(r.allDay),
    memberIds: r.memberIds ? r.memberIds.split(',').sort() : [],
    car:
      carId && carStartAt !== null && carEndAt !== null && carVersion !== null
        ? { id: carId, startAt: carStartAt, endAt: carEndAt, version: carVersion }
        : null,
    occurrenceKey: null,
    carRule:
      ruleBefore !== null && ruleAfter !== null
        ? { beforeMin: ruleBefore, afterMin: ruleAfter }
        : null,
    carOff: false,
  }
}

/**
 * 入力の car：無い（undefined）なら車は変えない、null なら車を外す、時刻の組なら車を付ける・動かす。
 * 読めなければ false
 */
function readCar(body: Record<string, unknown>) {
  if (!('car' in body) || body.car === undefined) return undefined
  if (body.car === null) return null
  return carTimes(body.car) ?? false
}

const forbiddenChild = (c: C) =>
  c.json({ error: { code: 'forbidden', message: '車の予約は大人だけができます' } }, 403)

async function findVisible(c: C, id: string): Promise<EventRecord | null> {
  const me = c.get('me')
  const row = await c.env.DB.prepare(`${SELECT} AND e.id = ?`)
    .bind(me.familyId, c.get('user').id, id)
    .first<Row>()
  return row ? toRecord(row) : null
}

/** 予定タブだけ、同じ時点の予定と確定枠を読み、両方の表示が許された回の位置を添える。 */
async function calendar(c: C, from: number, to: number) {
  const userId = c.get('user').id
  const { memberId, familyId, role } = c.get('me')
  const [member, rows, exceptions, cars, disabled] = await c.env.DB.batch([
    ...scheduleQueries(c, from, to, SELECT),
    // 本人の編集用。予約の行が無い「この回だけ車なし」も拾う。
    c.env.DB.prepare(`SELECT x.event_id AS e, x.occurrence_key AS k
      FROM events e JOIN car_rules r ON r.event_id = e.id JOIN car_exceptions x ON x.event_id = e.id
      LEFT JOIN event_exceptions a ON a.event_id = x.event_id AND a.occurrence_key = x.occurrence_key
     WHERE e.family_id = ? AND e.owner_user_id = ? AND e.deleted_at IS NULL
       AND ((x.occurrence_key < ? AND x.occurrence_key > ?) OR (a.start_at < ? AND a.end_at > ?))`).bind(
      familyId,
      userId,
      to,
      from - MAX_LENGTH,
      to,
      from,
    ),
  ])
  if (!member.results.length) {
    return c.json({ error: { code: 'no_family', message: '家族の情報を確認してください' } }, 403)
  }
  const off = new Set((disabled.results as { e: string; k: number }[]).map((x) => `${x.e}:${x.k}`))
  const byEvent = indexExceptions(exceptions.results as Exception[])
  const records = (rows.results as Row[]).flatMap((row) => {
    const record = toRecord(row)
    if (record.rrule === null) return [record]
    return occurrences(record, byEvent.get(record.id) ?? [], from, to).map((e) => ({
      ...e,
      carOff: off.has(`${e.id}:${e.occurrenceKey}`),
    }))
  })
  records.sort((a, b) => a.startAt - b.startAt || a.endAt - b.endAt || a.id.localeCompare(b.id))
  const reservations = cars.results as HomeCar[]
  const match = carMatcher(userId, role, reservations)
  const requestTokens = role !== 'child' && c.req.query('preparation') === '1'
  const tokens = new Map<string, Promise<string>>()
  const events: EventView[] = []
  const pairs: { eventIndex: number; carIndex: number }[] = []
  for (const record of records) {
    const event = projectEventFor(userId, record)
    if (!event) continue
    if (requestTokens && event.visibility === 'full' && !tokens.has(event.id)) {
      tokens.set(event.id, shoppingToken(c.env.SESSION_PEPPER, event.id, record.version))
    }
    const carIndex = match(record)
    if (carIndex !== undefined) pairs.push({ eventIndex: events.length, carIndex })
    events.push(event)
  }
  return c.json({
    viewer: { userId, memberId, familyId },
    events,
    reservations: reservations.map((r) => projectCarFor(userId, r)),
    pairs,
    ...(requestTokens
      ? {
          shoppingTokens: await Promise.all(
            [...tokens].map(async ([eventId, t]) => ({ eventId, token: await t })),
          ),
        }
      : {}),
  })
}

/** 期間 [from, to) に重なる予定（見る人に合わせて削った物） */
events.get('/', async (c) => {
  const from = Number(c.req.query('from'))
  const to = Number(c.req.query('to'))
  if (!Number.isInteger(from) || !Number.isInteger(to) || from >= to || to - from > MAX_RANGE) {
    return bad(c, '期間を確かめてください')
  }
  if (c.req.query('calendar') === '1') return calendar(c, from, to)
  const me = c.get('me')
  const viewer = c.get('user').id
  const db = c.env.DB
  const [once, series] = await Promise.all([
    db
      .prepare(
        `${SELECT} AND e.rrule IS NULL AND e.start_at < ? AND e.end_at > ? AND e.start_at > ?`,
      )
      .bind(me.familyId, viewer, to, from, from - MAX_LENGTH)
      .all<Row>(),
    // 繰り返し：期間より前に始まり、まだ終わっていない物と、期間の中へ動かした回を持つ物
    db
      .prepare(
        `${SELECT} AND e.rrule IS NOT NULL
           AND ((e.start_at < ? AND (e.rrule_until IS NULL OR e.rrule_until > ?))
             OR EXISTS (SELECT 1 FROM event_exceptions x WHERE x.event_id = e.id
                          AND x.start_at < ? AND x.end_at > ?))`,
      )
      .bind(me.familyId, viewer, to, from, to, from)
      .all<Row>(),
  ])
  const records = once.results.map(toRecord)
  if (series.results.length > 0) {
    const ids = series.results.map((r) => r.id)
    const xs = await db
      .prepare(
        `SELECT event_id AS eventId, occurrence_key AS occurrenceKey, kind, start_at AS startAt,
                end_at AS endAt, title, location, memo
           FROM event_exceptions WHERE event_id IN (${ids.map(() => '?').join(',')})
            AND ((occurrence_key < ? AND occurrence_key > ?) OR (start_at < ? AND end_at > ?))`,
      )
      .bind(...ids, to, from - MAX_LENGTH, to, from)
      .all<Exception>()
    // 「この回だけ車なし」（本人の繰り返しの車だけ。家族の応答には出さない）
    const withRule = series.results.filter((r) => r.ruleBefore !== null && r.ownerUserId === viewer)
    const offs = new Set<string>()
    if (withRule.length > 0) {
      const rows = await db
        .prepare(
          `SELECT event_id AS e, occurrence_key AS k FROM car_exceptions
            WHERE event_id IN (${withRule.map(() => '?').join(',')})`,
        )
        .bind(...withRule.map((r) => r.id))
        .all<{ e: string; k: number }>()
      for (const x of rows.results) offs.add(`${x.e}:${x.k}`)
    }
    for (const r of series.results) {
      records.push(
        ...occurrences(
          toRecord(r),
          xs.results.filter((x) => x.eventId === r.id),
          from,
          to,
        ).map((o) => ({ ...o, carOff: offs.has(`${o.id}:${o.occurrenceKey}`) })),
      )
    }
  }
  records.sort((a, b) => a.startAt - b.startAt || a.endAt - b.endAt || a.id.localeCompare(b.id))
  const list = records.map((r) => projectEventFor(viewer, r)).filter((v) => v)
  return c.json({ events: list })
})

events.get('/:id', async (c) => {
  const rec = await findVisible(c, c.req.param('id'))
  const view = rec && projectEventFor(c.get('user').id, rec)
  return view ? c.json({ event: view }) : notFound(c)
})

type Fields = {
  title: string
  location: string | null
  memo: string | null
  category: string | null
  allDay: boolean
  startAt: number
  endAt: number
  visibility: Visibility
  memberIds: string[]
  /** 繰り返しの規則（server/events/rrule.ts の形）。無ければ1回だけ */
  rrule: string | null
}

/** 空の文字列と null は「無し」。それ以外は 1〜max 文字 */
function optionalText(v: unknown, max: number): string | null | undefined {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null
  return text(v, max) ?? undefined
}

/**
 * 入力を確かめる。base があれば、来なかった項目は base の値を使う（PATCH）。
 * 通らなければ、理由の文を返す。
 */
async function readFields(
  c: C,
  body: Record<string, unknown>,
  base?: Fields,
): Promise<Fields | string> {
  const has = (k: string) => base === undefined || k in body
  const title = has('title') ? text(body.title, 100) : base?.title
  if (!title) return '件名を1〜100文字で入れてください'
  const location = has('location') ? optionalText(body.location, 100) : base?.location
  if (location === undefined) return '場所は100文字までです'
  const memo = has('memo') ? optionalText(body.memo, 1000) : base?.memo
  if (memo === undefined) return 'メモは1000文字までです'
  let category: string | null | undefined = base?.category ?? null
  if (has('category')) {
    category =
      body.category === null || body.category === undefined || body.category === ''
        ? null
        : typeof body.category === 'string' && /^[a-z_]{1,20}$/.test(body.category)
          ? body.category
          : undefined
  }
  if (category === undefined) return 'カテゴリを確かめてください'
  const allDay = has('allDay') ? body.allDay === true : (base?.allDay ?? false)
  const startAt = has('startAt') ? minuteAt(body.startAt) : (base?.startAt ?? null)
  const endAt = has('endAt') ? minuteAt(body.endAt) : (base?.endAt ?? null)
  if (startAt === null || endAt === null) return '日時を確かめてください'
  if (startAt >= endAt) return '終わりは始まりより後にしてください'
  if (endAt - startAt > MAX_LENGTH) return '予定の長さは1年までです'
  if (allDay && !(isJstMidnight(startAt) && isJstMidnight(endAt))) {
    return '終日の予定は日付で入れてください'
  }
  const visibility = has('visibility')
    ? VISIBILITIES.find((v) => v === body.visibility)
    : base?.visibility
  if (!visibility) return '共有の範囲を選んでください'

  let memberIds = base?.memberIds ?? []
  if (has('memberIds')) {
    const raw = body.memberIds ?? []
    if (!Array.isArray(raw) || raw.length > MAX_MEMBERS || raw.some((m) => typeof m !== 'string')) {
      return '家族の選び方を確かめてください'
    }
    memberIds = [...new Set(raw as string[])].sort()
    if (memberIds.length > 0) {
      const found = await c.env.DB.prepare(
        `SELECT count(*) AS n FROM members WHERE family_id = ? AND deleted_at IS NULL
            AND id IN (${memberIds.map(() => '?').join(',')})`,
      )
        .bind(c.get('me').familyId, ...memberIds)
        .first<{ n: number }>()
      if (found?.n !== memberIds.length) return '家族の選び方を確かめてください'
    }
  }
  let rrule = base?.rrule ?? null
  if (has('rrule')) {
    if (body.rrule === null || body.rrule === undefined || body.rrule === '') rrule = null
    else if (!parseRule(body.rrule)) return '繰り返しの決まりを確かめてください'
    else rrule = body.rrule as string
  }
  return { title, location, memo, category, allDay, startAt, endAt, visibility, memberIds, rrule }
}

/** 範囲を絞るための写し（最後の回の終わり。終わりが無ければ null） */
function rruleUntil(f: Fields): number | null {
  const rule = f.rrule ? parseRule(f.rrule) : null
  return rule ? lastEnd(rule, f.startAt, f.endAt - f.startAt) : null
}

type Cond = { sql: string; args: unknown[] }
const ALWAYS: Cond = { sql: '1', args: [] }

function memberStatements(
  c: C,
  eventId: string,
  memberIds: string[],
  version: number,
  extra: Cond = ALWAYS,
) {
  const db = c.env.DB
  // 予定の版がまだ version のとき（同じ一括の中で、予定の書き換えより前）で、
  // 車の書き込みも通ったときだけ、対象の家族を入れ替える
  const guard = `EXISTS (SELECT 1 FROM events WHERE id = ? AND version = ?) AND ${extra.sql}`
  return [
    db
      .prepare(`DELETE FROM event_members WHERE event_id = ? AND ${guard}`)
      .bind(eventId, eventId, version, ...extra.args),
    ...memberIds.map((m) =>
      db
        .prepare(`INSERT INTO event_members (event_id, member_id) SELECT ?, ? WHERE ${guard}`)
        .bind(eventId, m, eventId, version, ...extra.args),
    ),
  ]
}

/** 繰り返しの車の前後（分）。車の時間と最初の回から決める。範囲の外は null */
function marginsOf(f: Fields, car: { startAt: number; endAt: number }) {
  const before = (f.startAt - car.startAt) / 60
  const after = (car.endAt - f.endAt) / 60
  const ok = (n: number) => Number.isInteger(n) && n >= -1440 && n <= 1440
  return ok(before) && ok(after) && car.startAt < car.endAt
    ? { beforeMin: before, afterMin: after }
    : null
}

async function readCarRule(c: C, eventId: string) {
  return c.env.DB.prepare(
    `SELECT before_min AS beforeMin, after_min AS afterMin, rule_version AS ruleVersion
       FROM car_rules WHERE event_id = ?`,
  )
    .bind(eventId)
    .first<{ beforeMin: number; afterMin: number; ruleVersion: number }>()
}

/**
 * 繰り返しの車の規則を付ける・付け直す文：規則の版を1つ進め、先の回の行を作り直す
 * （過去の回の行は残す）。どの文も guard（予定の版など）が通るときだけ
 */
function setRuleStatements(
  c: C,
  a: {
    eventId: string
    series: EventRecord
    xs: Exception[]
    margins: { beforeMin: number; afterMin: number }
    prevVersion: number
    previousAllDay?: boolean
    guard: Cond
    now: number
  },
) {
  const db = c.env.DB
  const version = a.prevVersion + 1
  const until = a.now + HORIZON
  const items = bookings(a.series, a.xs, a.margins, a.now, until)
  const ins = insertBookings(db, {
    allDay: isAllDayCar(a.series, a.margins),
    familyId: c.get('me').familyId,
    userId: c.get('user').id,
    eventId: a.eventId,
    ruleVersion: version,
    items,
    now: a.now,
    guard: a.guard,
  })
  return [
    db
      .prepare(
        `INSERT INTO car_rules (event_id, before_min, after_min, rule_version, materialized_until,
                                created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${a.guard.sql}
         ON CONFLICT (event_id) DO UPDATE SET before_min = excluded.before_min,
           after_min = excluded.after_min, rule_version = excluded.rule_version,
           materialized_until = excluded.materialized_until, updated_at = excluded.updated_at`,
      )
      .bind(
        a.eventId,
        a.margins.beforeMin,
        a.margins.afterMin,
        version,
        until,
        a.now,
        a.now,
        ...a.guard.args,
      ),
    ...removeFutureRows(c, a.eventId, a.guard, a.now, a.previousAllDay),
    ...ins,
  ]
}

/** 繰り返しの車の先の回の行を消す（作り直す・やめるとき）。過去の回は残す */
function removeFutureRows(c: C, eventId: string, guard: Cond, now: number, previousAllDay = false) {
  // 変更前が終日ちょうどなら、今日を含む進行中の予約も対象。終了済みの予約は残す。
  const range = previousAllDay ? 'end_at > ?' : 'start_at >= ?'
  return [
    c.env.DB.prepare(
      `DELETE FROM car_reservations WHERE event_id = ? AND occurrence_key != 0 AND ${range}
          AND ${guard.sql}`,
    ).bind(eventId, now, ...guard.args),
  ]
}

/** 繰り返しの車をやめる文 */
function removeRuleStatements(
  c: C,
  eventId: string,
  guard: Cond,
  now: number,
  previousAllDay: boolean,
) {
  return [
    c.env.DB.prepare(`DELETE FROM car_rules WHERE event_id = ? AND ${guard.sql}`).bind(
      eventId,
      ...guard.args,
    ),
    ...removeFutureRows(c, eventId, guard, now, previousAllDay),
  ]
}

/** 「この回だけ車なし」を、新しい繰り返しの回へ時刻の差で対応づける */
async function remapCarOffs(
  c: C,
  eventId: string,
  sinceKey: number,
  newStart: number,
  newRrule: string | null,
  delta: number,
) {
  const keys = (
    await c.env.DB.prepare(
      'SELECT occurrence_key AS k FROM car_exceptions WHERE event_id = ? AND occurrence_key >= ?',
    )
      .bind(eventId, sinceKey)
      .all<{ k: number }>()
  ).results.map((r) => r.k)
  const rule = newRrule ? parseRule(newRrule) : null
  const mapped = keys.map((k) => {
    const to = k + delta
    const ok = rule !== null && (to === newStart || isOccurrence(rule, newStart, to))
    return { from: k, to: ok ? to : null }
  })
  return { mapped, lost: mapped.filter((m) => m.to === null).map((m) => m.from) }
}

function insertCarOffs(c: C, eventId: string, tos: number[], guard: Cond, now: number) {
  return tos.map((k) =>
    c.env.DB.prepare(
      `INSERT INTO car_exceptions (event_id, occurrence_key, created_at) SELECT ?, ?, ?
        WHERE ${guard.sql} ON CONFLICT DO NOTHING`,
    ).bind(eventId, k, now, ...guard.args),
  )
}

/** 単発の車が、まだ行の無い先の繰り返しの車と重なるとき（決定 9-A） */
const ruleConflict = (c: C) =>
  c.json(
    {
      error: { code: 'car_conflict', message: '繰り返しの車の予約と重なります' },
      conflicts: [],
    },
    409,
  )

/** 今回保存した版だけを対象とする。初回（単回変更ではその回）を一意に示せないなら返さない。 */
async function prepTarget(
  c: C,
  eventId: string,
  version: number,
  series: Fields,
  key = series.startAt,
  startAt = key,
) {
  if (!c.req.header('X-Prep-User') || series.visibility !== 'full') return undefined
  if (series.rrule) {
    // 保存済みなので、例外の読み取りに失敗しても予定の再登録を促さない。
    const xs = await readExceptions(c.env.DB, eventId).catch(() => null)
    if (!xs) return undefined
    const matches = occurrenceTimes(series, xs, startAt, startAt + 1).filter(
      (x) => x.startAt === startAt,
    )
    if (matches.length !== 1 || matches[0].occurrenceKey !== key) return undefined
  }
  return { eventId, startAt, token: await shoppingToken(c.env.SESSION_PEPPER, eventId, version) }
}

events.post('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return bad(c, '入力を確かめてください')
  const f = await readFields(c, body)
  if (typeof f === 'string') return bad(c, f)
  const carIn = readCar(body)
  if (carIn === false) return bad(c, '車を使う時間を確かめてください')
  const me = c.get('me')
  if (carIn && me.role === 'child') return forbiddenChild(c)
  // 単発の予定の車（occurrence_key 0 の1行）と、繰り返しの予定の車（規則と回ごとの行）
  const carReq = f.rrule ? undefined : carIn
  const margins = f.rrule && carIn ? marginsOf(f, carIn) : null
  if (f.rrule && carIn && !margins) return bad(c, '車を使う時間を確かめてください')
  const id = crypto.randomUUID()
  const now = nowSec()
  const db = c.env.DB
  if (carReq && (await blockedByRules(db, me.familyId, carReq.startAt, carReq.endAt))) {
    return ruleConflict(c)
  }
  const ruleStmts = margins
    ? setRuleStatements(c, {
        eventId: id,
        series: { ...(f as unknown as EventRecord), id, occurrenceKey: null },
        xs: [],
        margins,
        prevVersion: 0,
        guard: { sql: 'EXISTS (SELECT 1 FROM events WHERE id = ?)', args: [id] },
        now,
      })
    : []
  // 車を付けるときは、予定の行の作成にも「車が空いている」を条件に入れる。
  // batch は1つの取引なので、予定と予約は両方できるか、両方できないか（予定だけが残らない）
  const free: Cond = carReq
    ? { sql: NO_OVERLAP, args: [me.familyId, '', carReq.endAt, carReq.startAt] }
    : ALWAYS
  const carStmts = carReq
    ? [
        db
          .prepare(
            `INSERT INTO car_reservations (id, family_id, user_id, event_id, occurrence_key,
                                           start_at, end_at, status, created_at, updated_at)
             SELECT ?, ?, ?, ?, 0, ?, ?, 'active', ?, ? WHERE EXISTS (SELECT 1 FROM events WHERE id = ?)`,
          )
          .bind(
            crypto.randomUUID(),
            me.familyId,
            c.get('user').id,
            id,
            carReq.startAt,
            carReq.endAt,
            now,
            now,
            id,
          ),
      ]
    : []
  const [made] = await db.batch([
    db
      .prepare(
        `INSERT INTO events (id, family_id, owner_user_id, visibility, title, location, memo, category,
                           all_day, start_at, end_at, rrule, rrule_until, version, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ? WHERE ${free.sql}`,
      )
      .bind(
        id,
        me.familyId,
        c.get('user').id,
        f.visibility,
        f.title,
        f.location,
        f.memo,
        f.category,
        f.allDay ? 1 : 0,
        f.startAt,
        f.endAt,
        f.rrule,
        rruleUntil(f),
        now,
        now,
        ...free.args,
      ),
    ...carStmts,
    ...ruleStmts,
    ...memberStatements(c, id, f.memberIds, 1),
  ])
  if (carReq && !made?.meta.changes) return carConflict(c, carReq.startAt, carReq.endAt)
  const rec = await findVisible(c, id)
  return c.json(
    {
      event: rec && projectEventFor(c.get('user').id, rec),
      prepTarget: rec?.version === 1 ? await prepTarget(c, id, 1, f) : undefined,
      carConflicts: margins ? await countConflicts(c, id) : 0,
    },
    201,
  )
})

/** 繰り返しの車で、ほかの予約と重なって確定していない回の数 */
async function countConflicts(c: C, eventId: string) {
  const r = await c.env.DB.prepare(
    "SELECT count(*) AS n FROM car_reservations WHERE event_id = ? AND status = 'conflict'",
  )
    .bind(eventId)
    .first<{ n: number }>()
  return r?.n ?? 0
}

/** 本人の予定を読み、版を確かめる。だめなら応答を返す */
async function ownEvent(c: C, id: string, version: unknown) {
  const rec = await findVisible(c, id)
  if (!rec) return { res: notFound(c) }
  if (rec.ownerUserId !== c.get('user').id) {
    return {
      res: c.json(
        { error: { code: 'forbidden', message: '予定を登録した本人だけが変えられます' } },
        403,
      ),
    }
  }
  if (!Number.isInteger(version)) return { res: bad(c, '版を付けてください') }
  if (version !== rec.version) return { res: conflict(c, rec) }
  return { rec }
}

function conflict(c: C, rec: EventRecord) {
  return c.json(
    {
      error: { code: 'conflict', message: 'ほかの端末で変わりました。読み直してください' },
      event: projectEventFor(c.get('user').id, rec),
    },
    409,
  )
}

events.patch('/:id', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return bad(c, '入力を確かめてください')
  const own = await ownEvent(c, id, body.version)
  if (own.res) return own.res
  const rec = own.rec
  const f = await readFields(c, body, rec)
  if (typeof f === 'string') return bad(c, f)
  const carIn = readCar(body)
  if (carIn === false) return bad(c, '車を使う時間を確かめてください')
  if (carIn && c.get('me').role === 'child') return forbiddenChild(c)
  // 単発の車（occurrence_key 0 の行）：繰り返しにしたら外す
  const carReq = f.rrule ? (rec.car ? null : undefined) : carIn
  // 繰り返しの車（規則）
  const rule = await readCarRule(c, id)
  const ruleReq = f.rrule ? carIn : rule ? null : undefined
  const margins = f.rrule && carIn ? marginsOf(f, carIn) : null
  if (f.rrule && carIn && !margins) return bad(c, '車を使う時間を確かめてください')
  const seriesChanged = f.startAt !== rec.startAt || f.endAt !== rec.endAt || f.rrule !== rec.rrule
  if (
    carReq &&
    (await blockedByRules(c.env.DB, c.get('me').familyId, carReq.startAt, carReq.endAt, id))
  ) {
    return ruleConflict(c)
  }
  // 「すべての回」の時刻・規則を変えたら、この回だけの変更・取消を時刻の差で新しい回へ移す。
  // 当てはまらない回があれば、confirm: true が来るまで保存しない（この回以降の分割と同じ決まり）
  const moving = rec.rrule && (f.startAt !== rec.startAt || f.rrule !== rec.rrule)
  const remap = moving
    ? await remapExceptions(c, id, 0, f.startAt, f.rrule, f.startAt - rec.startAt)
    : null
  const offRemap = moving
    ? await remapCarOffs(c, id, 0, f.startAt, f.rrule, f.startAt - rec.startAt)
    : null
  const lost = [...(remap?.lost ?? []), ...(offRemap?.lost ?? [])]
  if (lost.length > 0 && body.confirm !== true) return splitConfirm(c, [...new Set(lost)].sort())
  const next = rec.version + 1
  const db = c.env.DB
  const now = nowSec()
  // 予定の版が読んだときのままか（同じ batch の中で、予定を書き換える前に見る）
  const evGuard =
    'EXISTS (SELECT 1 FROM events WHERE id = ? AND version = ? AND deleted_at IS NULL)'
  const evArgs = [id, rec.version]
  // 車の書き込み（あれば）と、それが通ったかの印。予定の書き換えと対象の家族の入れ替えは、印が立ったときだけ通る
  let carStmts: D1PreparedStatement[] = []
  let done: Cond = ALWAYS
  let carRowId = ''
  if (carReq !== undefined) {
    // 取り消した行も残っている（同じ回に行は1つだけ）ので、あればその行を使い直す
    const row = await db
      .prepare(
        'SELECT id, status, version FROM car_reservations WHERE event_id = ? AND occurrence_key = 0',
      )
      .bind(id)
      .first<{ id: string; status: string; version: number }>()
    carRowId = row?.id ?? ''
    if (carReq && row) {
      carStmts = [
        db
          .prepare(
            `UPDATE car_reservations SET start_at = ?, end_at = ?, status = 'active',
                    version = version + 1, updated_at = ?
              WHERE id = ? AND version = ? AND ${evGuard} AND ${NO_OVERLAP}`,
          )
          .bind(
            carReq.startAt,
            carReq.endAt,
            now,
            row.id,
            row.version,
            ...evArgs,
            c.get('me').familyId,
            row.id,
            carReq.endAt,
            carReq.startAt,
          ),
      ]
      done = {
        sql: `EXISTS (SELECT 1 FROM car_reservations WHERE id = ? AND version = ? AND status = 'active'
                        AND start_at = ? AND end_at = ?)`,
        args: [row.id, row.version + 1, carReq.startAt, carReq.endAt],
      }
    } else if (carReq) {
      const carId = crypto.randomUUID()
      carStmts = [
        db
          .prepare(
            `INSERT INTO car_reservations (id, family_id, user_id, event_id, occurrence_key,
                                           start_at, end_at, status, created_at, updated_at)
             SELECT ?, ?, ?, ?, 0, ?, ?, 'active', ?, ? WHERE ${evGuard} AND ${NO_OVERLAP}`,
          )
          .bind(
            carId,
            c.get('me').familyId,
            c.get('user').id,
            id,
            carReq.startAt,
            carReq.endAt,
            now,
            now,
            ...evArgs,
            c.get('me').familyId,
            '',
            carReq.endAt,
            carReq.startAt,
          ),
      ]
      done = { sql: 'EXISTS (SELECT 1 FROM car_reservations WHERE id = ?)', args: [carId] }
    } else if (row?.status === 'active') {
      carStmts = [
        db
          .prepare(
            `UPDATE car_reservations SET status = 'cancelled', version = version + 1, updated_at = ?
              WHERE id = ? AND version = ? AND ${evGuard}`,
          )
          .bind(now, row.id, row.version, ...evArgs),
      ]
      done = {
        sql: `EXISTS (SELECT 1 FROM car_reservations WHERE id = ? AND version = ? AND status = 'cancelled')`,
        args: [row.id, row.version + 1],
      }
    }
  }
  // 対象の家族の入れ替え（読んだ版の条件つき）と予定の書き換えを、1回の一括（同じトランザクション）で行う。
  // 入れ替えを先に置くので、負けた側（版が進んでいる）は何も書き換えず、勝った側だけが両方とも通る。
  const update = c.env.DB.prepare(
    `UPDATE events SET visibility = ?, title = ?, location = ?, memo = ?, category = ?, all_day = ?,
            start_at = ?, end_at = ?, rrule = ?, rrule_until = ?, version = ?, updated_at = ?
      WHERE id = ? AND owner_user_id = ? AND version = ? AND deleted_at IS NULL AND ${done.sql}`,
  ).bind(
    f.visibility,
    f.title,
    f.location,
    f.memo,
    f.category,
    f.allDay ? 1 : 0,
    f.startAt,
    f.endAt,
    f.rrule,
    rruleUntil(f),
    next,
    now,
    id,
    c.get('user').id,
    rec.version,
    ...done.args,
  )
  let changed = false
  try {
    // 例外は消してから入れ直す（ずらした先が、別の回の元の識別子と重なることがあるため）
    const xGuard: Cond = {
      sql: `${evGuard} AND ${done.sql}`,
      args: [...evArgs, ...done.args],
    }
    const xStmts = remap
      ? [
          db
            .prepare(`DELETE FROM event_exceptions WHERE event_id = ? AND ${xGuard.sql}`)
            .bind(id, ...xGuard.args),
          ...insertExceptions(c, id, remap.mapped, xGuard, now),
        ]
      : []
    const offStmts = offRemap
      ? [
          db
            .prepare(`DELETE FROM car_exceptions WHERE event_id = ? AND ${xGuard.sql}`)
            .bind(id, ...xGuard.args),
          ...insertCarOffs(
            c,
            id,
            offRemap.mapped.flatMap((m) => (m.to === null ? [] : [m.to])),
            xGuard,
            now,
          ),
        ]
      : []
    // 繰り返しの車：付ける・前後を変える・繰り返しの時刻や規則が変わった → 先の回を作り直す
    let ruleStmts: D1PreparedStatement[] = []
    const keepMargins = rule && ruleReq === undefined && seriesChanged ? rule : null
    const useMargins = margins ?? keepMargins
    // 前後も繰り返しの時刻・規則も変わらない保存では、作り直さない（解消済みの予約時刻を保つ）
    const unchanged =
      !seriesChanged &&
      !!rule &&
      !!margins &&
      margins.beforeMin === rule.beforeMin &&
      margins.afterMin === rule.afterMin
    if (f.rrule && useMargins && !unchanged) {
      if (isAllDayCar(f, useMargins) && f.endAt - f.startAt > MAX_CAR_LENGTH) return tooLongCar(c)
      const xs = remap
        ? remap.mapped.flatMap((m) =>
            m.to === null ? [] : [{ ...m.x, eventId: id, occurrenceKey: m.to }],
          )
        : await readExceptions(db, id)
      ruleStmts = setRuleStatements(c, {
        eventId: id,
        series: { ...rec, ...f, id, occurrenceKey: null } as EventRecord,
        xs,
        margins: useMargins,
        prevVersion: rule?.ruleVersion ?? 0,
        previousAllDay: isAllDayCar(rec, rule),
        guard: xGuard,
        now,
      })
    } else if (rule && ruleReq === null) {
      ruleStmts = removeRuleStatements(c, id, xGuard, now, isAllDayCar(rec, rule))
    }
    const shopping =
      moving || (!rec.rrule && f.rrule)
        ? await moveShoppingLinks(
            db,
            c.get('me').familyId,
            id,
            rec.rrule ? rec.startAt : 0,
            { ...f, id },
            xGuard,
          )
        : []
    const change = {
      operation: 'update' as const,
      key: rec.rrule ? rec.startAt : 0,
      next: f,
      newId: id,
      car: carIn,
    }
    const result = await eventBatch(c, rec, change, [
      ...carStmts,
      ...xStmts,
      ...offStmts,
      ...ruleStmts,
      ...shopping,
      ...memberStatements(c, id, f.memberIds, rec.version, done),
      update,
    ])
    if (typeof result !== 'boolean') return result
    changed = result
  } catch (error) {
    if (shoppingLinksChanged(error)) return conflict(c, rec)
    // 同じ回の予約が同時に作られた（一意の制約）など。batch は丸ごと戻っている
    changed = false
  }
  if (!changed) {
    const cur = await findVisible(c, id)
    if (!cur) return notFound(c)
    // 予定の版が進んでいれば同時の更新。そうでなければ車が重なった
    if (cur.version !== rec.version || !carReq) return conflict(c, cur)
    return carConflict(c, carReq.startAt, carReq.endAt, carRowId)
  }
  const after = await findVisible(c, id)
  return c.json({
    event: after && projectEventFor(c.get('user').id, after),
    prepTarget: after?.version === next ? await prepTarget(c, id, next, f) : undefined,
    carConflicts: f.rrule ? await countConflicts(c, id) : 0,
  })
})

events.delete('/:id', async (c) => {
  const id = c.req.param('id')
  const own = await ownEvent(c, id, Number(c.req.query('version')))
  if (own.res) return own.res
  const now = nowSec()
  const db = c.env.DB
  // 予定を消したら、紐づく車の予約も取り消す（同じ batch。予定の版が合うときだけ）
  const changed = await eventBatch(c, own.rec, { operation: 'delete' }, [
    db
      .prepare(
        `UPDATE car_reservations SET status = 'cancelled', version = version + 1, updated_at = ?
          WHERE event_id = ? AND status IN ('active', 'conflict')
            AND EXISTS (SELECT 1 FROM events WHERE id = ? AND version = ? AND deleted_at IS NULL)`,
      )
      .bind(now, id, id, own.rec.version),
    // 繰り返しの車の規則も消す（Cron が先の回を足さない）
    db
      .prepare(
        `DELETE FROM car_rules WHERE event_id = ?
            AND EXISTS (SELECT 1 FROM events WHERE id = ? AND version = ? AND deleted_at IS NULL)`,
      )
      .bind(id, id, own.rec.version),
    db
      .prepare(
        `UPDATE events SET deleted_at = ?, updated_at = ?, version = version + 1
          WHERE id = ? AND owner_user_id = ? AND version = ? AND deleted_at IS NULL`,
      )
      .bind(now, now, id, c.get('user').id, own.rec.version),
  ])
  if (typeof changed !== 'boolean') return changed
  if (!changed) {
    const cur = await findVisible(c, id)
    return cur ? conflict(c, cur) : notFound(c)
  }
  return c.json({ ok: true })
})

/**
 * 繰り返しの「この回だけ」の変更・取消（architecture.md の 3.3）。
 * 本文：{ version, cancelled: true } で取消。{ version, title?, location?, memo?, startAt?, endAt? } で変更。
 * 時刻は片方だけ来ても、元の回の長さで両方を決めて保存し、始まり < 終わりでなければ 400。
 * 予定の版を1つ進める（同時の更新は 409）。
 */
events.put('/:id/occurrences/:key', async (c) => {
  const id = c.req.param('id')
  const key = Number(c.req.param('key'))
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return bad(c, '入力を確かめてください')
  const own = await ownEvent(c, id, body.version)
  if (own.res) return own.res
  const rec = own.rec
  const rule = parseRule(rec.rrule)
  if (!rule || !Number.isInteger(key) || !isOccurrence(rule, rec.startAt, key)) return notFound(c)
  const db = c.env.DB
  const prev = await db
    .prepare(
      `SELECT start_at AS startAt, end_at AS endAt, title, location, memo
         FROM event_exceptions WHERE event_id = ? AND occurrence_key = ? AND kind = 'modified'`,
    )
    .bind(id, key)
    .first<{
      startAt: number | null
      endAt: number | null
      title: string | null
      location: string | null
      memo: string | null
    }>()
  const duration = rec.endAt - rec.startAt

  let row: (string | number | null)[]
  let prepStart: number | undefined
  if (body.cancelled === true) {
    row = ['cancelled', null, null, null, null, null]
  } else {
    // 来なかった項目は、前の変更か元の予定の値のまま
    const curStart = prev?.startAt ?? key
    const curEnd = prev?.endAt ?? key + duration
    let startAt = curStart
    let endAt = curEnd
    if ('startAt' in body || 'endAt' in body) {
      const s = 'startAt' in body ? minuteAt(body.startAt) : curStart
      const e = 'endAt' in body ? minuteAt(body.endAt) : null
      if (s === null || ('endAt' in body && e === null)) return bad(c, '日時を確かめてください')
      startAt = s
      // 終わりが来なければ、元の回の長さを保つ
      endAt = e ?? s + (curEnd - curStart)
      if (startAt >= endAt) return bad(c, '終わりは始まりより後にしてください')
      if (endAt - startAt > MAX_LENGTH) return bad(c, '予定の長さは1年までです')
      if (rec.allDay && !(isJstMidnight(startAt) && isJstMidnight(endAt))) {
        return bad(c, '終日の予定は日付で入れてください')
      }
    }
    const title = 'title' in body ? text(body.title, 100) : (prev?.title ?? rec.title)
    if (!title) return bad(c, '件名を1〜100文字で入れてください')
    const location =
      'location' in body
        ? optionalText(body.location, 100)
        : prev?.location === ''
          ? null
          : (prev?.location ?? rec.location)
    if (location === undefined) return bad(c, '場所は100文字までです')
    const memo =
      'memo' in body
        ? optionalText(body.memo, 1000)
        : prev?.memo === ''
          ? null
          : (prev?.memo ?? rec.memo)
    if (memo === undefined) return bad(c, 'メモは1000文字までです')
    prepStart = startAt
    const moved = startAt !== key || endAt !== key + duration
    row = [
      'modified',
      moved ? startAt : null,
      moved ? endAt : null,
      title === rec.title ? null : title,
      // 親と同じなら NULL、空にしたなら ''
      location === rec.location ? null : (location ?? ''),
      memo === rec.memo ? null : (memo ?? ''),
    ]
  }
  const now = nowSec()
  const guard = 'EXISTS (SELECT 1 FROM events WHERE id = ? AND version = ? AND deleted_at IS NULL)'
  const g = [id, rec.version]
  // 繰り返しの車：取消ならその回の行も取り消す。時刻を動かせば車も同じだけ動かす（重なれば conflict）。
  // car: false で「この回だけ車なし」、car: true で戻す
  const carStmts: D1PreparedStatement[] = []
  const carRule = await readCarRule(c, id)
  if (carRule) {
    const cancelling = row[0] === 'cancelled'
    if (cancelling || body.car === false) {
      carStmts.push(
        db
          .prepare(
            `UPDATE car_reservations SET status = 'cancelled', version = version + 1, updated_at = ?
              WHERE event_id = ? AND occurrence_key = ? AND status != 'cancelled' AND ${guard}`,
          )
          .bind(now, id, key, ...g),
      )
    }
    if (!cancelling && body.car === false) {
      carStmts.push(
        ...insertCarOffs(c, id, [key], { sql: guard, args: g }, now),
        // 規則の版を進め、同時に動いた Cron の古い追加を通さない
        db
          .prepare(
            `UPDATE car_rules SET rule_version = rule_version + 1, updated_at = ?
              WHERE event_id = ? AND ${guard}`,
          )
          .bind(now, id, ...g),
      )
    }
    if (!cancelling && body.car !== false) {
      const s0 = (row[1] as number | null) ?? key
      const e0 = (row[2] as number | null) ?? key + duration
      const b = { key, startAt: s0 - carRule.beforeMin * 60, endAt: e0 + carRule.afterMin * 60 }
      const on = body.car === true
      // 件名などだけを変えた回は、確定済みの返却・延長時刻を規則の値で上書きしない。
      const moved = s0 !== (prev?.startAt ?? key) || e0 !== (prev?.endAt ?? key + duration)
      // この回の予約は時刻の組を直接受け取らず、予定の長さを使う。車なしの回は長いままでよい。
      if (isAllDayCar(rec, carRule) && e0 - s0 > MAX_CAR_LENGTH) {
        if (on) return tooLongCar(c)
        const off = await db
          .prepare('SELECT 1 FROM car_exceptions WHERE event_id = ? AND occurrence_key = ?')
          .bind(id, key)
          .first()
        if (!off) return tooLongCar(c)
      }
      if (on) {
        carStmts.push(
          db
            .prepare(
              `DELETE FROM car_exceptions WHERE event_id = ? AND occurrence_key = ? AND ${guard}`,
            )
            .bind(id, key, ...g),
        )
      }
      if (b.startAt < b.endAt) {
        carStmts.push(
          db
            .prepare(
              `UPDATE car_reservations SET start_at = ?, end_at = ?, version = version + 1, updated_at = ?,
                      status = CASE WHEN EXISTS (
                        SELECT 1 FROM car_reservations o
                         WHERE o.family_id = car_reservations.family_id AND o.status = 'active'
                           AND o.id != car_reservations.id
                           AND o.start_at < ? AND ? < o.end_at)
                        THEN 'conflict' ELSE 'active' END
                WHERE event_id = ? AND occurrence_key = ? AND (status != 'cancelled' OR ?)
                  AND (status != 'active' OR ?) AND ${guard}`,
            )
            .bind(
              b.startAt,
              b.endAt,
              now,
              b.endAt,
              b.startAt,
              id,
              key,
              on ? 1 : 0,
              moved ? 1 : 0,
              ...g,
            ),
        )
        const ins = on
          ? insertBookings(db, {
              familyId: c.get('me').familyId,
              userId: c.get('user').id,
              eventId: id,
              ruleVersion: carRule.ruleVersion,
              items: [b],
              now,
              guard: { sql: guard, args: g },
            })
          : []
        carStmts.push(...ins)
      }
    }
  }
  const operation = row[0] === 'cancelled' ? 'cancel' : 'edit'
  const changed = await eventBatch(c, rec, { operation, key }, [
    db
      .prepare(
        `INSERT INTO event_exceptions (event_id, occurrence_key, kind, start_at, end_at, title,
                                       location, memo, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}
         ON CONFLICT (event_id, occurrence_key) DO UPDATE SET kind = excluded.kind,
           start_at = excluded.start_at, end_at = excluded.end_at, title = excluded.title,
           location = excluded.location, memo = excluded.memo, updated_at = excluded.updated_at`,
      )
      .bind(id, key, ...row, now, now, id, rec.version),
    ...(row[0] === 'cancelled'
      ? [
          db
            .prepare(`DELETE FROM event_shopping
              WHERE family_id = ? AND event_id = ? AND occurrence_key = ? AND ${guard}`)
            .bind(c.get('me').familyId, id, key, id, rec.version),
        ]
      : []),
    ...carStmts,
    db
      .prepare(
        `UPDATE events SET version = version + 1, updated_at = ?
          WHERE id = ? AND owner_user_id = ? AND version = ? AND deleted_at IS NULL`,
      )
      .bind(now, id, c.get('user').id, rec.version),
  ])
  if (typeof changed !== 'boolean') return changed
  if (!changed) {
    const cur = await findVisible(c, id)
    return cur ? conflict(c, cur) : notFound(c)
  }
  return c.json({
    ok: true,
    version: rec.version + 1,
    prepTarget:
      prepStart === undefined
        ? undefined
        : await prepTarget(c, id, rec.version + 1, rec, key, prepStart),
  })
})

type Remap = { x: Omit<Exception, 'eventId'>; to: number | null }

/**
 * sinceKey 以降の「この回だけ」の変更・取消を、新しい繰り返し（newStart・newRrule）の回へ対応づける。
 * 対応は「元の回の識別子 + delta」（開始を1時間遅らせたなら、各回の1時間後）。当てはまらない回は to が null
 */
async function remapExceptions(
  c: C,
  eventId: string,
  sinceKey: number,
  newStart: number,
  newRrule: string | null,
  delta: number,
): Promise<{ mapped: Remap[]; lost: number[] }> {
  const xs = (
    await c.env.DB.prepare(
      `SELECT occurrence_key AS occurrenceKey, kind, start_at AS startAt, end_at AS endAt,
              title, location, memo
         FROM event_exceptions WHERE event_id = ? AND occurrence_key >= ?`,
    )
      .bind(eventId, sinceKey)
      .all<Omit<Exception, 'eventId'>>()
  ).results
  const rule = newRrule ? parseRule(newRrule) : null
  const mapped = xs.map((x) => {
    const to = x.occurrenceKey + delta
    const ok = rule !== null && (to === newStart || isOccurrence(rule, newStart, to))
    return { x, to: ok ? to : null }
  })
  return { mapped, lost: mapped.filter((m) => m.to === null).map((m) => m.x.occurrenceKey) }
}

function insertExceptions(c: C, eventId: string, mapped: Remap[], guard: Cond, now: number) {
  return mapped
    .filter((m) => m.to !== null)
    .map((m) =>
      c.env.DB.prepare(
        `INSERT INTO event_exceptions (event_id, occurrence_key, kind, start_at, end_at, title,
                                       location, memo, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard.sql}`,
      ).bind(
        eventId,
        m.to,
        m.x.kind,
        m.x.startAt,
        m.x.endAt,
        m.x.title,
        m.x.location,
        m.x.memo,
        now,
        now,
        ...guard.args,
      ),
    )
}

const splitConfirm = (c: C, affected: number[]) =>
  c.json(
    {
      error: {
        code: 'split_confirm',
        message: '新しい繰り返しに当てはまらない、1回だけの変更・取消があります',
      },
      affected,
    },
    409,
  )

/**
 * 繰り返しの「この回以降」を変える（分割。architecture.md の 3.3）。
 * 旧の繰り返しは分割点の前の日までにし、分割点から新しい繰り返しを作る（1つの batch）。
 * 本文：PATCH と同じ項目（新しい繰り返しの中身。startAt・endAt は分割点の回の新しい時刻）と
 *   { version, key（分割点の回の識別子）, confirm? }
 * 分割点以降の「この回だけ」の変更・取消は、時刻の差（新しい始まり − key）で新しい繰り返しの回へ移す。
 * 対応する回が無い物があれば、confirm: true が来るまで保存せず、その回を返す（409 split_confirm）。
 */
events.post('/:id/split', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return bad(c, '入力を確かめてください')
  const own = await ownEvent(c, id, body.version)
  if (own.res) return own.res
  const rec = own.rec
  const oldRule = parseRule(rec.rrule)
  const key = Number(body.key)
  if (
    !oldRule ||
    !rec.rrule ||
    !Number.isInteger(key) ||
    !isOccurrence(oldRule, rec.startAt, key)
  ) {
    return notFound(c)
  }
  if (key <= rec.startAt) return bad(c, '最初の回からなら「すべての回」を変えてください')
  const carIn = readCar(body)
  if (carIn === false) return bad(c, '車を使う時間を確かめてください')
  const f = await readFields(c, body, {
    ...rec,
    startAt: key,
    endAt: key + (rec.endAt - rec.startAt),
  })
  if (typeof f === 'string') return bad(c, f)
  const newRule = f.rrule ? parseRule(f.rrule) : null

  // 回数で終わる規則は、旧は分割点の前の日まで、新は残りの回数にする
  const before = countBefore(oldRule, rec.startAt, key)
  const oldRrule = withEnd(rec.rrule, { until: jstYmd(key - 24 * 60 * 60) })
  let newRrule = f.rrule
  if (newRule && f.rrule && oldRule.count !== undefined && newRule.count === oldRule.count) {
    newRrule = withEnd(f.rrule, { count: Math.max(1, oldRule.count - before) })
  }
  const nf: Fields = { ...f, rrule: newRrule }

  // 分割点以降の例外を、新しい繰り返しの回へ対応づける
  const db = c.env.DB
  const { mapped, lost } = await remapExceptions(c, id, key, nf.startAt, nf.rrule, nf.startAt - key)
  const offs = await remapCarOffs(c, id, key, nf.startAt, nf.rrule, nf.startAt - key)
  const allLost = [...new Set([...lost, ...offs.lost])].sort()
  if (allLost.length > 0 && body.confirm !== true) return splitConfirm(c, allLost)
  // 新しい繰り返しの車：来なければ旧の前後を引き継ぐ。null なら付けない
  const oldCar = await readCarRule(c, id)
  const newMargins =
    nf.rrule === null
      ? null
      : carIn === undefined
        ? oldCar
        : carIn === null
          ? null
          : marginsOf(nf, carIn)
  if (carIn && nf.rrule && !newMargins) return bad(c, '車を使う時間を確かめてください')
  if (isAllDayCar(nf, newMargins) && nf.endAt - nf.startAt > MAX_CAR_LENGTH) return tooLongCar(c)

  const me = c.get('me')
  // 日時・規則の変わらない分割では、既に始まった予約を新しい予定に引き継ぐ。
  // 作り直すと、終日の早期返却が消えたり、時間指定の進行中の予約が抜けたりする。
  const keepStarted =
    oldCar &&
    newMargins &&
    oldCar.beforeMin === newMargins.beforeMin &&
    oldCar.afterMin === newMargins.afterMin &&
    f.rrule === rec.rrule &&
    f.allDay === rec.allDay &&
    f.startAt === key &&
    f.endAt === key + (rec.endAt - rec.startAt)
  const newId = crypto.randomUUID()
  const now = nowSec()
  const guard = 'EXISTS (SELECT 1 FROM events WHERE id = ? AND version = ? AND deleted_at IS NULL)'
  const g = [id, rec.version]
  const shopping = await moveShoppingLinks(
    db,
    me.familyId,
    id,
    key,
    { ...nf, id: newId },
    {
      sql: guard,
      args: g,
    },
  )
  const change = { operation: 'split' as const, key, next: nf, car: carIn, newId }
  const batch = eventBatch(c, rec, change, [
    db
      .prepare(
        `INSERT INTO events (id, family_id, owner_user_id, visibility, title, location, memo, category,
                             all_day, start_at, end_at, rrule, rrule_until, version, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ? WHERE ${guard}`,
      )
      .bind(
        newId,
        me.familyId,
        c.get('user').id,
        nf.visibility,
        nf.title,
        nf.location,
        nf.memo,
        nf.category,
        nf.allDay ? 1 : 0,
        nf.startAt,
        nf.endAt,
        nf.rrule,
        rruleUntil(nf),
        now,
        now,
        ...g,
      ),
    ...memberStatements(c, newId, nf.memberIds, 1),
    // 予定の通知の設定（各人の分）は、新しい繰り返しへ引き継ぐ
    db
      .prepare(
        `INSERT INTO event_reminders (event_id, user_id, minutes_before, created_at, updated_at)
         SELECT ?, user_id, minutes_before, created_at, updated_at FROM event_reminders
          WHERE event_id = ? AND EXISTS (SELECT 1 FROM events WHERE id = ?)`,
      )
      .bind(newId, id, newId),
    // 旧の繰り返しの、分割点以降の車の行と「この回だけ車なし」は、新しい繰り返しへ移す
    ...(keepStarted
      ? [
          db
            .prepare(`UPDATE car_reservations SET event_id = ?, version = version + 1, updated_at = ?
        WHERE event_id = ? AND occurrence_key >= ? AND start_at < ? AND ${guard}`)
            .bind(newId, now, id, key, now, ...g),
        ]
      : []),
    db
      .prepare(
        `DELETE FROM car_reservations WHERE event_id = ? AND occurrence_key >= ? AND ${guard}`,
      )
      .bind(id, key, ...g),
    db
      .prepare(`DELETE FROM car_exceptions WHERE event_id = ? AND occurrence_key >= ? AND ${guard}`)
      .bind(id, key, ...g),
    ...insertCarOffs(
      c,
      newId,
      offs.mapped.flatMap((m) => (m.to === null ? [] : [m.to])),
      { sql: 'EXISTS (SELECT 1 FROM events WHERE id = ?)', args: [newId] },
      now,
    ),
    // 対応のついた例外を新しい繰り返しへ移す（時刻を動かした回は、その時刻のまま）
    ...insertExceptions(
      c,
      newId,
      mapped,
      { sql: 'EXISTS (SELECT 1 FROM events WHERE id = ?)', args: [newId] },
      now,
    ),
    ...(newMargins
      ? setRuleStatements(c, {
          eventId: newId,
          series: { ...rec, ...nf, id: newId, occurrenceKey: null } as EventRecord,
          xs: mapped.flatMap((m) =>
            m.to === null ? [] : [{ ...m.x, eventId: newId, occurrenceKey: m.to }],
          ),
          margins: newMargins,
          prevVersion: 0,
          guard: { sql: 'EXISTS (SELECT 1 FROM events WHERE id = ?)', args: [newId] },
          now,
        })
      : []),
    ...shopping,
    // 旧の繰り返しに残った分割点以降の例外は消す
    db
      .prepare(
        `DELETE FROM event_exceptions WHERE event_id = ? AND occurrence_key >= ? AND ${guard}`,
      )
      .bind(id, key, ...g),
    db
      .prepare(
        `UPDATE events SET rrule = ?, rrule_until = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND owner_user_id = ? AND version = ? AND deleted_at IS NULL`,
      )
      .bind(
        oldRrule,
        lastEnd(
          parseRule(oldRrule) as NonNullable<ReturnType<typeof parseRule>>,
          rec.startAt,
          rec.endAt - rec.startAt,
        ),
        now,
        id,
        c.get('user').id,
        rec.version,
      ),
  ])
  const changed = await batch.catch((error) => {
    if (shoppingLinksChanged(error)) return false
    throw error
  })
  if (typeof changed !== 'boolean') return changed
  if (!changed) {
    const cur = await findVisible(c, id)
    return cur ? conflict(c, cur) : notFound(c)
  }
  const made = await findVisible(c, newId)
  return c.json(
    {
      event: made && projectEventFor(c.get('user').id, made),
      prepTarget: made?.version === 1 ? await prepTarget(c, newId, 1, nf) : undefined,
    },
    201,
  )
})
