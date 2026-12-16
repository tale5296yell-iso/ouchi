import { type Context, Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { text } from '../lib/validate'
import { type EventRecord, projectEventFor, type Visibility } from './share'

/*
 * 予定の API（PR 2-1。1回だけの予定。繰り返しは 2-5a）。architecture.md の 3.3・4章・5章。
 * - 読み取りは必ず projectEventFor を通す。SQL でも、ほかの人の非公開の予定は読まない（二重の守り）
 * - 見えない予定と無い予定は、同じ 404。見えるが本人でない予定の変更は 403
 * - 変更・削除は版（version）が合うときだけ。違えば 409
 * - 応答は Cache-Control: no-store
 */
export const events = new Hono<AppEnv>()
events.use('*', requireUser, requireMember)
events.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)

const DAY = 24 * 60 * 60
const JST = 9 * 60 * 60
/** 2000-01-01〜2100-01-01 の外の時刻は断る */
const MIN_AT = 946_684_800
const MAX_AT = 4_102_444_800
/** 1つの予定の長さと、一覧で読む期間の上限 */
const MAX_LENGTH = 366 * DAY
const MAX_RANGE = 100 * DAY
const MAX_MEMBERS = 10

const VISIBILITIES: readonly Visibility[] = ['private', 'busy', 'full']

/** 分の単位にそろった時刻（秒は0）。それ以外は null */
export function minuteAt(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v % 60 === 0 && v >= MIN_AT && v <= MAX_AT
    ? v
    : null
}

/** 日本時間の0時か */
export function isJstMidnight(t: number): boolean {
  return (t + JST) % DAY === 0
}

const SELECT = `
  SELECT e.id, e.owner_user_id AS ownerUserId, om.id AS ownerMemberId, e.visibility,
         e.title, e.location, e.memo, e.category, e.all_day AS allDay,
         e.start_at AS startAt, e.end_at AS endAt, e.version,
         (SELECT group_concat(em.member_id) FROM event_members em
            JOIN members m ON m.id = em.member_id AND m.deleted_at IS NULL
           WHERE em.event_id = e.id) AS memberIds
    FROM events e
    LEFT JOIN members om ON om.user_id = e.owner_user_id AND om.family_id = e.family_id
                        AND om.deleted_at IS NULL
   WHERE e.family_id = ? AND e.deleted_at IS NULL
     AND NOT (e.visibility = 'private' AND e.owner_user_id != ?)`

type Row = Omit<EventRecord, 'allDay' | 'memberIds'> & {
  allDay: number
  memberIds: string | null
}

function toRecord(r: Row): EventRecord {
  return {
    ...r,
    allDay: Boolean(r.allDay),
    memberIds: r.memberIds ? r.memberIds.split(',').sort() : [],
  }
}

async function findVisible(c: C, id: string): Promise<EventRecord | null> {
  const me = c.get('me')
  const row = await c.env.DB.prepare(`${SELECT} AND e.id = ?`)
    .bind(me.familyId, c.get('user').id, id)
    .first<Row>()
  return row ? toRecord(row) : null
}

/** 期間 [from, to) に重なる予定（見る人に合わせて削った物） */
events.get('/', async (c) => {
  const from = Number(c.req.query('from'))
  const to = Number(c.req.query('to'))
  if (!Number.isInteger(from) || !Number.isInteger(to) || from >= to || to - from > MAX_RANGE) {
    return bad(c, '期間を確かめてください')
  }
  const me = c.get('me')
  const viewer = c.get('user').id
  const rows = await c.env.DB.prepare(
    `${SELECT} AND e.start_at < ? AND e.end_at > ? AND e.start_at > ?
     ORDER BY e.start_at, e.end_at, e.id`,
  )
    .bind(me.familyId, viewer, to, from, from - MAX_LENGTH)
    .all<Row>()
  const list = rows.results.map((r) => projectEventFor(viewer, toRecord(r))).filter((v) => v)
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
  return { title, location, memo, category, allDay, startAt, endAt, visibility, memberIds }
}

function memberStatements(c: C, eventId: string, memberIds: string[], version: number) {
  const db = c.env.DB
  // 予定の版がまだ version のとき（同じ一括の中で、予定の書き換えより前）だけ、対象の家族を入れ替える
  const guard = 'EXISTS (SELECT 1 FROM events WHERE id = ? AND version = ?)'
  return [
    db
      .prepare(`DELETE FROM event_members WHERE event_id = ? AND ${guard}`)
      .bind(eventId, eventId, version),
    ...memberIds.map((m) =>
      db
        .prepare(`INSERT INTO event_members (event_id, member_id) SELECT ?, ? WHERE ${guard}`)
        .bind(eventId, m, eventId, version),
    ),
  ]
}

events.post('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return bad(c, '入力を確かめてください')
  const f = await readFields(c, body)
  if (typeof f === 'string') return bad(c, f)
  const me = c.get('me')
  const id = crypto.randomUUID()
  const now = nowSec()
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO events (id, family_id, owner_user_id, visibility, title, location, memo, category,
                           all_day, start_at, end_at, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).bind(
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
      now,
      now,
    ),
    ...memberStatements(c, id, f.memberIds, 1),
  ])
  const rec = await findVisible(c, id)
  return c.json({ event: rec && projectEventFor(c.get('user').id, rec) }, 201)
})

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
  const next = rec.version + 1
  // 対象の家族の入れ替え（読んだ版の条件つき）と予定の書き換えを、1回の一括（同じトランザクション）で行う。
  // 入れ替えを先に置くので、負けた側（版が進んでいる）は何も書き換えず、勝った側だけが両方とも通る。
  const update = c.env.DB.prepare(
    `UPDATE events SET visibility = ?, title = ?, location = ?, memo = ?, category = ?, all_day = ?,
            start_at = ?, end_at = ?, version = ?, updated_at = ?
      WHERE id = ? AND owner_user_id = ? AND version = ? AND deleted_at IS NULL`,
  ).bind(
    f.visibility,
    f.title,
    f.location,
    f.memo,
    f.category,
    f.allDay ? 1 : 0,
    f.startAt,
    f.endAt,
    next,
    nowSec(),
    id,
    c.get('user').id,
    rec.version,
  )
  const results = await c.env.DB.batch([
    ...memberStatements(c, id, f.memberIds, rec.version),
    update,
  ])
  if (!results[results.length - 1].meta.changes) {
    // 読んだ後に、ほかの端末が先に書き換えた・消した
    const now = await findVisible(c, id)
    return now ? conflict(c, now) : notFound(c)
  }
  const after = await findVisible(c, id)
  return c.json({ event: after && projectEventFor(c.get('user').id, after) })
})

events.delete('/:id', async (c) => {
  const id = c.req.param('id')
  const own = await ownEvent(c, id, Number(c.req.query('version')))
  if (own.res) return own.res
  const now = nowSec()
  const r = await c.env.DB.prepare(
    `UPDATE events SET deleted_at = ?, updated_at = ?, version = version + 1
      WHERE id = ? AND owner_user_id = ? AND version = ? AND deleted_at IS NULL`,
  )
    .bind(now, now, id, c.get('user').id, own.rec.version)
    .run()
  if (!r.meta.changes) {
    const cur = await findVisible(c, id)
    return cur ? conflict(c, cur) : notFound(c)
  }
  return c.json({ ok: true })
})
