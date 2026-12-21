import { type Context, Hono } from 'hono'
import { requireMember, requireUser } from '../auth/require'
import { readExceptions } from '../car/rules'
import type { AppEnv } from '../env'
import { type Exception, occurrences, occurrenceTimes } from '../events/occurrences'
import { shoppingToken } from '../events/shoppingToken'
import { isYmd, jstDate, jstMidnight } from '../garbage/days'
import { nowSec } from '../lib/crypto'
import { minuteAt } from '../lib/time'
import { text } from '../lib/validate'

/*
 * 明日の準備（4-4）の API（/api/prep）。予定・車・やること・ゴミ・天気は、それぞれの API から画面が読む。
 * ここは手入力の3項目（学校の持ち物・提出物・お弁当）と、起床の目安。
 * - 手入力の項目は家族で共有（家族の大人が足す・消す、家族の全員がチェックできる）
 * - 起床の目安は本人だけ（architecture.md の 3.10。基準の予定の時刻が推測できるため、家族には出さない）。
 *   選んだ予定が消えた・その日の回が無くなった・見られなくなったら、選び直しを求める（古い時刻で計算しない）
 */
export const prep = new Hono<AppEnv>()
prep.use('*', requireUser, requireMember)
prep.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)
const forbidden = (c: C) =>
  c.json({ error: { code: 'forbidden', message: '変えられるのは大人だけです' } }, 403)

const KINDS = ['item', 'submit', 'lunch'] as const
const MAX_ITEMS_PER_DAY = 50

// 別の画面でログインし直しても、元の予定から別の人・家族の持ち物を扱わない。
// 従来の「明日の準備」からは照合用のヘッダーを付けずに利用できる。
function sameViewer(c: C, required = false) {
  const user = c.req.header('X-Prep-User')
  const member = c.req.header('X-Prep-Member')
  const family = c.req.header('X-Prep-Family')
  if (!required && user === undefined && member === undefined && family === undefined) return true
  return (
    user === c.get('user').id && member === c.get('me').memberId && family === c.get('me').familyId
  )
}
const changed = (c: C) =>
  c.json({ error: { code: 'scope_changed', message: 'ログイン状態を確認してください。' } }, 403)

const active =
  'SELECT 1 FROM members WHERE family_id = ? AND id = ? AND user_id = ? AND deleted_at IS NULL'
function scope(c: C) {
  return [c.get('me').familyId, c.get('me').memberId, c.get('user').id]
}

function dayItems(c: C, date: string) {
  return c.env.DB.prepare(
    `SELECT id, date, member_id AS memberId, kind, title, checked FROM prep_items
      WHERE family_id = ? AND date = ? ORDER BY created_at, rowid`,
  ).bind(c.get('me').familyId, date)
}
function list(c: C, rows: Record<string, unknown>[]) {
  return c.json({ items: rows.map((r) => ({ ...r, checked: r.checked === 1 })) })
}

prep.get('/items', async (c) => {
  if (!sameViewer(c)) return changed(c)
  const date = c.req.query('date')
  if (!isYmd(date)) return bad(c, '日付を確かめてください')
  const [member, rows] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(active).bind(...scope(c)),
    dayItems(c, date),
  ])
  if (!member.results.length) return changed(c)
  return list(c, rows.results)
})

const staleEvent = (c: C) =>
  c.json(
    { error: { code: 'changed', message: '予定が変わりました。週表示で確認してください。' } },
    409,
  )

/** フォームからの再送時も、保存した版の初日・回にだけ登録する。週表示は従来どおり日付のみ。 */
async function packingGuard(c: C, date: string, target: unknown) {
  if (target === undefined) return { sql: 'SELECT 1', args: [] }
  if (!target || typeof target !== 'object') return null
  const { eventId, startAt, token } = target as Record<string, unknown>
  const at = minuteAt(startAt)
  if (typeof eventId !== 'string' || !at || jstDate(at) !== date) return null
  const shared = "id = ? AND family_id = ? AND visibility = 'full' AND deleted_at IS NULL"
  const ids = [eventId, c.get('me').familyId]
  const db = c.env.DB
  const event = await db
    .prepare(
      `SELECT version, rrule, start_at AS startAt, end_at AS endAt FROM events WHERE ${shared}`,
    )
    .bind(...ids)
    .first<{ version: number; rrule: string | null; startAt: number; endAt: number }>()
  if (!event || token !== (await shoppingToken(c.env.SESSION_PEPPER, eventId, event.version)))
    return null
  if (event.rrule) {
    const xs = await readExceptions(db, eventId)
    const matches = occurrenceTimes(event, xs, at, at + 1).filter((x) => x.startAt === at)
    if (matches.length !== 1) return null
  } else if (event.startAt !== at) return null
  // 回だけの移動や中止でも版は進む。追加と同じ取引で再確認する。
  return {
    sql: `SELECT 1 FROM events WHERE ${shared} AND version = ?`,
    args: [...ids, event.version],
  }
}

/** 選んだ持ち物を一度に登録。同日の重複を除いた後、残りが上限を超えたら1件も追加しない。 */
prep.post('/packing', async (c) => {
  if (!sameViewer(c, true)) return changed(c)
  if (c.get('me').role === 'child') return forbidden(c)
  const body = await c.req.json().catch(() => null)
  if (!isYmd(body?.date)) return bad(c, '日付を確かめてください')
  const { date, titles } = body
  if (!Array.isArray(titles) || titles.length < 1 || titles.length > MAX_ITEMS_PER_DAY)
    return bad(c, '持ち物は1〜50件選んでください')
  const unique = new Set<string>()
  for (const raw of titles) {
    const title = text(raw, 60)
    if (!title || title.includes('\0')) return bad(c, '持ち物の名前を確かめてください')
    unique.add(title)
  }
  const db = c.env.DB
  const now = nowSec()
  const family = c.get('me').familyId
  const adult = `${active} AND role IN ('admin', 'adult')`
  const guard = await packingGuard(c, date, body.target)
  if (!guard) return staleEvent(c)
  const incoming = [...unique].map((title) => ({ id: crypto.randomUUID(), title }))
  const [member, , rows] = await db.batch<Record<string, unknown>>([
    db
      .prepare(`SELECT EXISTS (${guard.sql}) AS valid WHERE EXISTS (${adult})`)
      .bind(...guard.args, ...scope(c)),
    db
      .prepare(
        `WITH today AS (SELECT member_id, kind, title FROM prep_items WHERE family_id = ? AND date = ?),
       pending AS (
         SELECT value ->> '$.id' AS id, value ->> '$.title' AS title FROM json_each(?)
         WHERE NOT EXISTS (SELECT 1 FROM today WHERE member_id IS NULL AND kind <> 'submit'
                           AND title = (value ->> '$.title'))
       )
       INSERT INTO prep_items (id, family_id, date, member_id, kind, title, checked, created_by_user_id, created_at, updated_at)
       SELECT id, ?, ?, NULL, CASE title WHEN 'お弁当' THEN 'lunch' ELSE 'item' END, title, 0, ?, ?, ?
       FROM pending WHERE (SELECT count(*) FROM today) + (SELECT count(*) FROM pending) <= ?
         AND EXISTS (${adult}) AND EXISTS (${guard.sql})`,
      )
      .bind(
        family,
        date,
        JSON.stringify(incoming),
        family,
        date,
        c.get('user').id,
        now,
        now,
        MAX_ITEMS_PER_DAY,
        ...scope(c),
        ...guard.args,
      ),
    dayItems(c, date),
  ])
  if (!member.results.length) return changed(c)
  if (!member.results[0].valid) return staleEvent(c)
  const common = new Set(
    rows.results.filter((r) => r.memberId === null && r.kind !== 'submit').map((r) => r.title),
  )
  if (incoming.some(({ title }) => !common.has(title)))
    return bad(c, '1日に入れられるのは50件までです')
  return list(c, rows.results)
})

prep.post('/items', async (c) => {
  if (c.get('me').role === 'child') return forbidden(c)
  const body = await c.req.json().catch(() => ({}))
  const { date, kind, memberId } = body as Record<string, unknown>
  const title = kind === 'lunch' ? 'お弁当' : text(body.title, 60)
  if (!isYmd(date)) return bad(c, '日付を確かめてください')
  if (!KINDS.includes(kind as (typeof KINDS)[number])) return bad(c, '種類を選んでください')
  if (!title) return bad(c, '中身を入れてください')
  const me = c.get('me')
  if (memberId !== null && memberId !== undefined) {
    const m = await c.env.DB.prepare(
      'SELECT id FROM members WHERE id = ? AND family_id = ? AND deleted_at IS NULL',
    )
      .bind(memberId, me.familyId)
      .first()
    if (!m) return bad(c, '家族を選び直してください')
  }
  const id = crypto.randomUUID()
  const now = nowSec()
  // 同じ提案を夫婦で同時に足しても1件。手入力やチェック済みの分も同じ文で確かめる。
  const suggested = body.suggested === true && kind !== 'submit'
  const result = await c.env.DB.prepare(
    `INSERT INTO prep_items (id, family_id, date, member_id, kind, title, checked, created_by_user_id, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, 0, ?, ?, ?
      WHERE (SELECT count(*) FROM prep_items WHERE family_id = ? AND date = ?) < ?
      AND NOT EXISTS (
        SELECT 1 FROM prep_items
         WHERE ? = 1 AND family_id = ? AND date = ? AND member_id IS ?
           AND kind <> 'submit' AND title = ?
      )`,
  )
    .bind(
      id,
      me.familyId,
      date,
      memberId ?? null,
      kind,
      title,
      c.get('user').id,
      now,
      now,
      me.familyId,
      date,
      MAX_ITEMS_PER_DAY,
      suggested ? 1 : 0,
      me.familyId,
      date,
      memberId ?? null,
      title,
    )
    .run()
  if (!result.meta.changes) {
    const n = await c.env.DB.prepare(
      'SELECT count(*) AS n FROM prep_items WHERE family_id = ? AND date = ?',
    )
      .bind(me.familyId, date)
      .first<{ n: number }>()
    if (!suggested || (n?.n ?? 0) >= MAX_ITEMS_PER_DAY)
      return bad(c, '1日に入れられるのは50件までです')
    return c.json(
      { error: { code: 'duplicate', message: 'この持ち物はすでに追加されています。' } },
      409,
    )
  }
  return c.json({ id }, 201)
})

/** チェックは家族の全員ができる（子どもの持ち物を子ども自身がチェックする） */
prep.patch('/items/:id', async (c) => {
  if (!sameViewer(c)) return changed(c)
  const body = await c.req.json().catch(() => ({}))
  if (typeof body.checked !== 'boolean') return bad(c, 'チェックを確かめてください')
  const [member, r] = await c.env.DB.batch([
    c.env.DB.prepare(active).bind(...scope(c)),
    c.env.DB.prepare(
      `UPDATE prep_items SET checked = ?, updated_at = ? WHERE id = ? AND family_id = ? AND EXISTS (${active})`,
    ).bind(body.checked ? 1 : 0, nowSec(), c.req.param('id'), c.get('me').familyId, ...scope(c)),
  ])
  if (!member.results.length) return changed(c)
  if (!r.meta.changes) return notFound(c)
  return c.json({ ok: true })
})

prep.delete('/items/:id', async (c) => {
  if (c.get('me').role === 'child') return forbidden(c)
  const r = await c.env.DB.prepare('DELETE FROM prep_items WHERE id = ? AND family_id = ?')
    .bind(c.req.param('id'), c.get('me').familyId)
    .run()
  if (!r.meta.changes) return notFound(c)
  return c.json({ ok: true })
})

/* ---- 起床の目安（本人だけ） ---- */

type Occurrence = { eventId: string; occurrenceKey: number; title: string; startAt: number }

/** 本人が見られる、その日に始まる時刻ありの予定の回 */
export async function morningCandidates(
  db: D1Database,
  familyId: string,
  userId: string,
  date: string,
  onlyEventId?: string,
): Promise<Occurrence[]> {
  const from = jstMidnight(date)
  const to = from + 24 * 3600
  const rows = await db
    .prepare(
      `SELECT id, title, start_at AS startAt, end_at AS endAt, rrule FROM events
        WHERE family_id = ? AND deleted_at IS NULL AND all_day = 0
          AND (owner_user_id = ? OR visibility = 'full')
          ${onlyEventId ? 'AND id = ?' : ''}
          AND ((rrule IS NULL AND start_at >= ? AND start_at < ?)
            OR (rrule IS NOT NULL AND start_at < ? AND (rrule_until IS NULL OR rrule_until > ?))
            OR (rrule IS NOT NULL AND EXISTS (SELECT 1 FROM event_exceptions x WHERE x.event_id = events.id
                  AND x.start_at >= ? AND x.start_at < ?)))`,
    )
    .bind(familyId, userId, ...(onlyEventId ? [onlyEventId] : []), from, to, to, from, from, to)
    .all<{ id: string; title: string; startAt: number; endAt: number; rrule: string | null }>()
  const out: Occurrence[] = []
  for (const r of rows.results) {
    if (!r.rrule) {
      out.push({ eventId: r.id, occurrenceKey: 0, title: r.title, startAt: r.startAt })
      continue
    }
    const xs = await db
      .prepare(
        `SELECT event_id AS eventId, occurrence_key AS occurrenceKey, kind, start_at AS startAt,
                end_at AS endAt, title, location, memo FROM event_exceptions WHERE event_id = ?`,
      )
      .bind(r.id)
      .all<Exception>()
    const rec = {
      id: r.id,
      ownerUserId: '',
      ownerMemberId: null,
      visibility: 'full' as const,
      title: r.title,
      location: null,
      memo: null,
      category: null,
      allDay: false,
      startAt: r.startAt,
      endAt: r.endAt,
      version: 0,
      memberIds: [],
      car: null,
      rrule: r.rrule,
      occurrenceKey: null,
      carRule: null,
      carOff: false,
    }
    for (const o of occurrences(rec, xs.results, from, to)) {
      if (o.startAt >= from && o.startAt < to)
        out.push({
          eventId: r.id,
          occurrenceKey: o.occurrenceKey ?? 0,
          title: o.title,
          startAt: o.startAt,
        })
    }
  }
  return out.sort((a, b) => a.startAt - b.startAt)
}

prep.get('/wake', async (c) => {
  const date = c.req.query('date')
  if (!isYmd(date)) return bad(c, '日付を確かめてください')
  const me = c.get('me')
  const userId = c.get('user').id
  const settings = await c.env.DB.prepare(
    `SELECT travel_min AS travelMin, prep_min AS prepMin, buffer_min AS bufferMin
       FROM wake_settings WHERE member_id = ?`,
  )
    .bind(me.memberId)
    .first<{ travelMin: number; prepMin: number; bufferMin: number }>()
  const choice = await c.env.DB.prepare(
    `SELECT event_id AS eventId, occurrence_key AS occurrenceKey FROM wake_choices
      WHERE member_id = ? AND date = ? AND chosen_by_user_id = ?`,
  )
    .bind(me.memberId, date, userId)
    .first<{ eventId: string; occurrenceKey: number }>()
  const candidates = await morningCandidates(c.env.DB, me.familyId, userId, date)
  const chosen = choice
    ? (candidates.find(
        (o) => o.eventId === choice.eventId && o.occurrenceKey === choice.occurrenceKey,
      ) ?? null)
    : null
  const wakeAt =
    chosen && settings
      ? chosen.startAt - (settings.travelMin + settings.prepMin + settings.bufferMin) * 60
      : null
  return c.json({
    settings: settings ?? null,
    candidates,
    chosen,
    /** 選んだ予定が無くなった・動いて別の日になった・見られなくなった */
    stale: Boolean(choice && !chosen),
    wakeAt,
  })
})

const minutes = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 600

prep.put('/wake/settings', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  if (!minutes(body.travelMin) || !minutes(body.prepMin) || !minutes(body.bufferMin))
    return bad(c, '時間（分）を確かめてください')
  await c.env.DB.prepare(
    `INSERT INTO wake_settings (member_id, travel_min, prep_min, buffer_min, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET travel_min = excluded.travel_min, prep_min = excluded.prep_min,
       buffer_min = excluded.buffer_min, updated_at = excluded.updated_at`,
  )
    .bind(c.get('me').memberId, body.travelMin, body.prepMin, body.bufferMin, nowSec())
    .run()
  return c.json({ ok: true })
})

prep.put('/wake/choice', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const { date, eventId, occurrenceKey } = body as Record<string, unknown>
  if (!isYmd(date) || typeof eventId !== 'string' || !Number.isInteger(occurrenceKey))
    return bad(c, '予定を選び直してください')
  const me = c.get('me')
  const userId = c.get('user').id
  const found = await morningCandidates(c.env.DB, me.familyId, userId, date, eventId)
  if (!found.some((o) => o.occurrenceKey === occurrenceKey)) return notFound(c)
  await c.env.DB.prepare(
    `INSERT INTO wake_choices (member_id, date, chosen_by_user_id, event_id, occurrence_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(member_id, date) DO UPDATE SET chosen_by_user_id = excluded.chosen_by_user_id,
       event_id = excluded.event_id, occurrence_key = excluded.occurrence_key`,
  )
    .bind(me.memberId, date, userId, eventId, occurrenceKey, nowSec())
    .run()
  return c.json({ ok: true })
})

prep.delete('/wake/choice', async (c) => {
  const date = c.req.query('date')
  if (!isYmd(date)) return bad(c, '日付を確かめてください')
  await c.env.DB.prepare('DELETE FROM wake_choices WHERE member_id = ? AND date = ?')
    .bind(c.get('me').memberId, date)
    .run()
  return c.json({ ok: true })
})
