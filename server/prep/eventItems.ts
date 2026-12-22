import type { Context, Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { SESSION_COOKIE } from '../auth/session'
import type { AppEnv } from '../env'
import { type Exception, occurrenceTimes } from '../events/occurrences'
import { isOccurrence, parseRule } from '../events/rrule'
import { shoppingToken } from '../events/shoppingToken'
import { isYmd, jstMidnight } from '../garbage/days'
import { hashToken, nowSec } from '../lib/crypto'
import { DAY } from '../lib/time'
import { text } from '../lib/validate'

type C = Context<AppEnv>
type Series = {
  id: string
  title: string
  allDay: number
  startAt: number
  endAt: number
  rrule: string | null
  version: number
}
type Row = {
  id: string
  eventId: string
  occurrenceKey: number
  kind: string
  memberId: string | null
  title: string
  checked: number
}
const limit = 50
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const forbidden = (c: C) =>
  c.json({ error: { code: 'forbidden', message: '大人だけが操作できます。' } }, 403)
const changed = (c: C) =>
  c.json({ error: { code: 'scope_changed', message: 'ログイン状態を確認してください。' } }, 403)
const stale = (c: C) =>
  c.json({ error: { code: 'changed', message: '予定が変わりました。読み直してください。' } }, 409)
const active = `SELECT 1 FROM members m JOIN sessions s ON s.user_id=m.user_id
   WHERE m.family_id=? AND m.id=? AND m.user_id=? AND m.role=? AND m.deleted_at IS NULL
   AND s.id_hash=? AND s.revoked_at IS NULL AND s.expires_at>?`
async function scope(c: C) {
  const { familyId, memberId, role } = c.get('me')
  return [
    familyId,
    memberId,
    c.get('user').id,
    role,
    await hashToken(c.env.SESSION_PEPPER, getCookie(c, SESSION_COOKIE, 'host') ?? ''),
    nowSec(),
  ]
}

const shared = "e.family_id=? AND e.visibility='full' AND e.deleted_at IS NULL"
const inRange = `${shared} AND ((e.rrule IS NULL AND e.start_at >= ? AND e.start_at < ?)
 OR (e.rrule IS NOT NULL AND ((e.start_at < ? AND (e.rrule_until IS NULL OR e.rrule_until > ?))
 OR EXISTS (SELECT 1 FROM event_exceptions x WHERE x.event_id=e.id AND x.start_at>=? AND x.start_at<?))))`

/** 同じスナップショットで対象日の予定、例外、品を絞る。日付は登録先に使わない。 */
async function day(c: C, date: string) {
  const db = c.env.DB
  const { familyId, role } = c.get('me')
  const from = jstMidnight(date),
    to = from + DAY
  const args = [familyId, from, to, to, from, from, to]
  const [viewer, series, exceptions, packing, legacy] = await db.batch([
    db.prepare(active).bind(...(await scope(c))),
    db
      .prepare(
        `SELECT e.id,e.title,e.start_at AS startAt,e.end_at AS endAt,e.rrule,e.version,e.all_day AS allDay FROM events e WHERE ${inRange}`,
      )
      .bind(...args),
    db
      .prepare(`SELECT x.event_id AS eventId,x.occurrence_key AS occurrenceKey,x.kind,x.start_at AS startAt,x.end_at AS endAt,x.title
 FROM event_exceptions x JOIN events e ON e.id=x.event_id WHERE ${shared} AND
 ((x.occurrence_key>=? AND x.occurrence_key<?) OR (x.start_at>=? AND x.start_at<?))`)
      .bind(familyId, from, to, from, to),
    db
      .prepare(`SELECT p.id,p.event_id AS eventId,p.occurrence_key AS occurrenceKey,p.member_id AS memberId,p.kind,p.title,p.checked
 FROM event_packing p JOIN events e ON e.id=p.event_id AND e.family_id=p.family_id
 LEFT JOIN event_exceptions x ON x.event_id=p.event_id AND x.occurrence_key=p.occurrence_key
 WHERE ${inRange} AND (p.occurrence_key=0 OR COALESCE(x.start_at,p.occurrence_key) BETWEEN ? AND ?)
 ORDER BY p.created_at,p.rowid`)
      .bind(...args, from, to - 1),
    db
      .prepare("SELECT 1 FROM prep_items WHERE family_id=? AND ? <> 'child' LIMIT 1")
      .bind(familyId, role),
  ])
  if (!viewer.results.length) return null
  const targets = []
  for (const e of series.results as Series[]) {
    const xs = (exceptions.results as Exception[]).filter((x) => x.eventId === e.id)
    const times = e.rrule
      ? occurrenceTimes(e, xs, from, to).filter((t) => t.startAt >= from)
      : [{ startAt: e.startAt, occurrenceKey: 0, exception: undefined }]
    const token = await shoppingToken(c.env.SESSION_PEPPER, e.id, e.version)
    for (const t of times) {
      const groupId = await hashToken(
        c.env.SESSION_PEPPER,
        JSON.stringify(['packing', e.id, t.occurrenceKey]),
      )
      targets.push({
        version: e.version,
        key: t.occurrenceKey,
        target: {
          eventId: e.id,
          title: t.exception?.title ?? e.title,
          startAt: t.startAt,
          allDay: !!e.allDay,
          token,
          groupId,
          ambiguous: times.some((x) => x.startAt === t.startAt && x !== t),
        },
      })
    }
  }
  targets.sort((a, b) => a.target.startAt - b.target.startAt)
  const items = targets.flatMap(({ key, target: t }) =>
    (packing.results as Row[])
      .filter((p) => p.eventId === t.eventId && p.occurrenceKey === key)
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        memberId: p.memberId,
        title: p.title,
        checked: !!p.checked,
        eventId: t.eventId,
        eventTitle: t.title,
        startAt: t.startAt,
        allDay: t.allDay,
        groupId: t.groupId,
        token: t.token,
      })),
  )
  return {
    targets,
    output: { items, events: targets.map((x) => x.target), hasLegacy: legacy.results.length > 0 },
  }
}

const sharedVersion = `SELECT 1 FROM events e WHERE ${shared} AND e.id=? AND e.version=?`
async function add(c: C) {
  const { familyId, role } = c.get('me')
  if (role === 'child') return forbidden(c)
  const body = await c.req.json().catch(() => null)
  if (!isYmd(body?.date)) return bad(c, '日付を確かめてください')
  const { target, date } = body
  if (!target || typeof target.eventId !== 'string') return bad(c, '追加する予定を選んでください。')
  const memberId = body.memberId ?? null
  if (memberId !== null && typeof memberId !== 'string') return bad(c, '家族を選び直してください')
  const batch = body.titles !== undefined
  const titles: unknown[] = batch ? body.titles : [body.kind === 'lunch' ? 'お弁当' : body.title]
  if (!Array.isArray(titles) || !titles.length || titles.length > limit)
    return bad(c, '持ち物は1〜50件選んでください')
  const incoming = new Map<string, { title: string; kind: string; id: string }>()
  for (const raw of titles) {
    const title = text(raw, 60)
    if (!title || title.includes('\0')) return bad(c, '持ち物の名前を確かめてください')
    const kind = batch ? (title === 'お弁当' ? 'lunch' : 'item') : body.kind
    if (!['item', 'lunch', 'submit'].includes(kind)) return bad(c, '種類を選んでください')
    incoming.set(title, { title, kind, id: crypto.randomUUID() })
  }
  const data = await day(c, date)
  if (!data) return changed(c)
  const match = data.targets.find(
    ({ target: t }) =>
      t.eventId === target.eventId &&
      t.startAt === target.startAt &&
      t.token === target.token &&
      !t.ambiguous,
  )
  if (!match) return stale(c)
  const db = c.env.DB
  const { key, version } = match
  const eventId = target.eventId
  const names = JSON.stringify([...incoming.values()])
  const stamp = nowSec()
  const guard = `EXISTS (${active}) AND EXISTS (${sharedVersion}) AND
 (? IS NULL OR EXISTS (SELECT 1 FROM members WHERE family_id=? AND id=? AND deleted_at IS NULL))`
  const params = [...(await scope(c)), familyId, eventId, version, memberId, familyId, memberId]
  // 追加前に同じ予定・回・対象の重複を除く。満杯でも再送だけなら成功。
  const pending = `WITH current AS (SELECT title,kind,member_id FROM event_packing
 WHERE family_id=? AND event_id=? AND occurrence_key=?),
 incoming AS (SELECT value->>'$.id' AS id,value->>'$.kind' AS kind,value->>'$.title' AS title FROM json_each(?)),
 pending AS (SELECT * FROM incoming i WHERE NOT EXISTS (SELECT 1 FROM current p
 WHERE p.member_id IS ? AND p.kind=i.kind AND p.title=i.title))`
  const args = [familyId, eventId, key, names, memberId]
  const [valid, remaining] = await db.batch([
    db.prepare(`SELECT 1 WHERE ${guard}`).bind(...params),
    db
      .prepare(
        `${pending} SELECT 1 WHERE (SELECT COUNT(*) FROM current)+(SELECT COUNT(*) FROM pending)<=?`,
      )
      .bind(...args, limit),
    db
      .prepare(`${pending}
 INSERT INTO event_packing (id,family_id,event_id,occurrence_key,member_id,kind,title,checked,created_by_user_id,created_at,updated_at)
 SELECT id,?,?,?,?,kind,title,0,?,?,? FROM pending
 WHERE (SELECT COUNT(*) FROM current)+(SELECT COUNT(*) FROM pending)<=? AND ${guard}`)
      .bind(
        ...args,
        familyId,
        eventId,
        key,
        memberId,
        c.get('user').id,
        stamp,
        stamp,
        limit,
        ...params,
      ),
  ])
  if (!valid.results.length) return stale(c)
  if (!remaining.results.length) return bad(c, '1回の予定に入れられる持ち物は50件までです')
  const fresh = await day(c, date)
  return fresh ? c.json(fresh.output) : changed(c)
}

async function modify(c: C, remove: boolean) {
  const { familyId, role } = c.get('me')
  if (remove && role === 'child') return forbidden(c)
  const body = await c.req.json().catch(() => null)
  if (!body || (!remove && typeof body.checked !== 'boolean'))
    return bad(c, 'チェックを確かめてください')
  const db = c.env.DB
  const id = c.req.param('id')
  const e = await db
    .prepare(`SELECT e.id,e.version,e.start_at AS startAt,e.rrule,p.occurrence_key AS k,x.kind AS exception
 FROM event_packing p JOIN events e ON p.event_id=e.id AND e.family_id=p.family_id
 LEFT JOIN event_exceptions x ON x.event_id=p.event_id AND x.occurrence_key=p.occurrence_key
 WHERE ${shared} AND p.id=?`)
    .bind(familyId, id)
    .first<{
      id: string
      version: number
      startAt: number
      rrule: string | null
      k: number
      exception: string | null
    }>()
  if (
    !e ||
    e.exception === 'cancelled' ||
    body.token !== (await shoppingToken(c.env.SESSION_PEPPER, e.id, e.version))
  )
    return stale(c)
  const rule = parseRule(e.rrule)
  if (rule ? !isOccurrence(rule, e.startAt, e.k) : e.k !== 0) return stale(c)
  const op = remove
    ? 'DELETE FROM event_packing'
    : 'UPDATE event_packing SET checked=?,updated_at=?'
  const result = await db
    .prepare(`${op} WHERE id=? AND family_id=? AND event_id=? AND occurrence_key=?
 AND EXISTS (${active}) AND EXISTS (${sharedVersion})`)
    .bind(
      ...(remove ? [] : [body.checked ? 1 : 0, nowSec()]),
      id,
      familyId,
      e.id,
      e.k,
      ...(await scope(c)),
      familyId,
      e.id,
      e.version,
    )
    .run()
  return result.meta.changes ? c.json({ ok: true }) : stale(c)
}

export function eventItems(prep: Hono<AppEnv>) {
  const outdated = (c: C) =>
    c.json(
      {
        error: {
          code: 'upgrade',
          message: '持ち物の登録方法が変わりました。アプリを更新してください。',
        },
      },
      410,
    )
  prep.all('/items', outdated)
  prep.all('/items/:id', outdated)
  prep.all('/packing', outdated)
  prep.use('*', async (c, next) => {
    if (
      c.req.header('X-Prep-User') !== c.get('user').id ||
      c.req.header('X-Prep-Member') !== c.get('me').memberId ||
      c.req.header('X-Prep-Family') !== c.get('me').familyId
    )
      return changed(c)
    await next()
  })
  prep.get('/event-items', async (c) => {
    const date = c.req.query('date')
    if (!isYmd(date)) return bad(c, '日付を確かめてください')
    const data = await day(c, date)
    return data ? c.json(data.output) : changed(c)
  })
  prep.post('/event-items', add)
  prep.patch('/event-items/:id', (c) => modify(c, false))
  prep.delete('/event-items/:id', (c) => modify(c, true))
  prep.get('/legacy-items', async (c) => {
    if (c.get('me').role === 'child') return forbidden(c)
    const offset = Number(c.req.query('offset') ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0) return bad(c, '表示範囲を確かめてください')
    const rows =
      await c.env.DB.prepare(`SELECT id,date,member_id AS memberId,kind,title,checked FROM prep_items
 WHERE family_id=? AND EXISTS (${active}) ORDER BY date DESC,created_at,rowid LIMIT 51 OFFSET ?`)
        .bind(c.get('me').familyId, ...(await scope(c)), offset)
        .all()
    return c.json({
      items: rows.results.slice(0, 50).map((item) => ({ ...item, checked: !!item.checked })),
      more: rows.results.length > 50,
    })
  })
}
