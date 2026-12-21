import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { guessSection } from '@/kondate/lib/sections'
import type { AppEnv } from '../env'
import { type Exception, occurrenceTimes } from '../events/occurrences'
import { indexExceptions } from '../events/schedule'
import { shoppingToken } from '../events/shoppingToken'
import { DAY, MAX_LENGTH, minuteAt } from '../lib/time'

export const eventShopping = new Hono<AppEnv>()

type C = Context<AppEnv>
const denied = (c: C) =>
  c.json(
    { error: { code: 'forbidden', message: '家族の大人のアカウントを確認してください。' } },
    403,
  )
const stale = (c: C) =>
  c.json(
    { error: { code: 'changed', message: '予定か買い物が変わりました。開き直してください。' } },
    409,
  )
const missing = (c: C) =>
  c.json({ error: { code: 'not_found', message: '予定を確認できません。' } }, 404)
const invalid = (c: C) =>
  c.json({ error: { code: 'bad_request', message: '日時と品物を確かめてください。' } }, 400)

const active = `EXISTS (SELECT 1 FROM members m JOIN kondate_settings k ON k.family_id=m.family_id
 WHERE m.family_id=? AND m.id=? AND m.user_id=? AND m.role IN ('admin','adult')
 AND m.deleted_at IS NULL AND k.enabled_at > 0)`
function scope(c: C) {
  const { familyId, memberId } = c.get('me')
  return [familyId, memberId, c.get('user').id]
}

type Source = { id: string; startAt: number; endAt: number; rrule: string | null; version: number }
const shared = "e.family_id=? AND e.visibility='full' AND e.deleted_at IS NULL"

/** 読み取りも書き込みも、移動・中止を含めてカレンダーと同じ回を使う。 */
function queries(c: C, from: number, to: number, id?: string) {
  const db = c.env.DB
  const family = c.get('me').familyId
  const where = `${shared} AND ${id ? 'e.id=?' : 'EXISTS(SELECT 1 FROM event_shopping l WHERE l.family_id=e.family_id AND l.event_id=e.id)'}`
  const args = id ? [family, id] : [family]
  return [
    db.prepare(`SELECT 1 WHERE ${active}`).bind(...scope(c)),
    db
      .prepare(`SELECT e.id,e.start_at AS startAt,e.end_at AS endAt,e.rrule,e.version
 FROM events e WHERE ${where}`)
      .bind(...args),
    db
      .prepare(`SELECT x.event_id AS eventId,x.occurrence_key AS occurrenceKey,x.kind,
 x.start_at AS startAt,x.end_at AS endAt,NULL AS title,NULL AS location,NULL AS memo
 FROM events e JOIN event_exceptions x ON x.event_id=e.id
 WHERE ${where} AND e.rrule IS NOT NULL AND
 ((x.occurrence_key < ? AND x.occurrence_key > ?) OR (x.start_at < ? AND x.end_at > ?))`)
      .bind(...args, to, from - MAX_LENGTH, to, from),
  ]
}

function instances(e: Source, xs: Exception[], from: number, to: number) {
  if (e.rrule === null)
    return e.startAt < to && e.endAt > from ? [{ startAt: e.startAt, occurrenceKey: 0 }] : []
  return occurrenceTimes(e, xs, from, to)
}

type Item = {
  eventId: string
  occurrenceKey: number
  itemId: string
  name: string
  checked: number
  quantity: number | null
  unit: string
}

eventShopping.get('/event-shopping', async (c) => {
  const { memberId, familyId, role } = c.get('me')
  if (role === 'child') return denied(c)
  const from = minuteAt(Number(c.req.query('from')))
  const to = minuteAt(Number(c.req.query('to')))
  if (!from || !to || to <= from || to - from > 62 * DAY) return invalid(c)
  const db = c.env.DB
  // 所属、利用中の印、予定・回、品目を同じ時点で読む。端末には元の開始時刻を渡さない。
  const [member, events, changes, items, choices] = await db.batch([
    ...queries(c, from, to),
    db
      .prepare(`SELECT l.event_id AS eventId,l.occurrence_key AS occurrenceKey,l.item_id AS itemId,i.name,i.checked,i.quantity,i.unit
 FROM event_shopping l JOIN kondate_shopping_items i ON i.family_id=l.family_id AND i.id=l.item_id
 JOIN events e ON e.family_id=l.family_id AND e.id=l.event_id
 WHERE ${shared} AND i.list='buy' AND i.deleted_at_ms IS NULL
 ORDER BY i.created_at_ms, i.id`)
      .bind(familyId),
    db
      .prepare(`SELECT id AS itemId,name,quantity,unit FROM kondate_shopping_items
 WHERE family_id=? AND list='buy' AND checked=0 AND deleted_at_ms IS NULL
 ORDER BY created_at_ms DESC,id`)
      .bind(familyId),
  ])
  if (!member.results.length) return denied(c)
  const exceptions = indexExceptions(changes.results as Exception[])
  const tokens = new Map<string, string>()
  const times = new Map<string, Map<number, number>>()
  for (const e of events.results as Source[]) {
    const rows = instances(e, exceptions.get(e.id) ?? [], from, to)
    const starts = new Set<number>()
    const duplicates = new Set<number>()
    for (const row of rows) {
      if (starts.has(row.startAt)) duplicates.add(row.startAt)
      starts.add(row.startAt)
    }
    const distinct = new Map<number, number>()
    for (const row of rows)
      if (!duplicates.has(row.startAt)) distinct.set(row.occurrenceKey, row.startAt)
    if (distinct.size) tokens.set(e.id, await shoppingToken(c.env.SESSION_PEPPER, e.id, e.version))
    times.set(e.id, distinct)
  }
  const links = (items.results as Item[]).flatMap(
    ({ eventId, occurrenceKey, itemId, name, checked, quantity, unit }) => {
      const startAt = times.get(eventId)?.get(occurrenceKey)
      return startAt === undefined
        ? []
        : [
            {
              eventId,
              startAt,
              itemId,
              name,
              quantity,
              unit,
              checked: Boolean(checked),
              token: tokens.get(eventId),
            },
          ]
    },
  )
  return c.json({
    viewer: { userId: c.get('user').id, memberId, familyId },
    links,
    choices: choices.results,
  })
})

const key = z.string().min(1).max(200)
const request = z
  .object({
    familyId: key,
    memberId: key,
    eventId: key,
    token: key,
    startAt: z.number().int(),
    action: z.enum(['add', 'link', 'unlink']),
    itemId: key,
    name: z.string().min(1).max(60),
  })
  .strict()

eventShopping.post('/event-shopping', async (c) => {
  const { memberId, familyId, role } = c.get('me')
  if (role === 'child') return denied(c)
  const result = request.safeParse(await c.req.json().catch(() => null))
  if (!result.success) return invalid(c)
  const { eventId, startAt, action, itemId } = result.data
  // 新規入力だけ空白を取り除く。取込済みの品は表示した名前のまま照合する。
  const name = action === 'add' ? result.data.name.trim() : result.data.name
  if (!name) return invalid(c)
  if (memberId !== result.data.memberId || familyId !== result.data.familyId) return denied(c)
  if (!minuteAt(startAt)) return invalid(c)
  const db = c.env.DB
  const [member, events, changes] = await db.batch(queries(c, startAt, startAt + 1, eventId))
  if (!member.results.length) return denied(c)
  const source = events.results[0] as Source | undefined
  if (!source) return missing(c)
  if (result.data.token !== (await shoppingToken(c.env.SESSION_PEPPER, eventId, source.version)))
    return stale(c)
  const matches = instances(source, changes.results as Exception[], startAt, startAt + 1).filter(
    (e) => e.startAt === startAt,
  )
  if (matches.length !== 1) return stale(c)
  const ids = [familyId, eventId, matches[0].occurrenceKey, itemId]
  // 回の移動・中止でも予定の版は進む。書き込み直前に同じ版と所属を再確認する。
  const access = `${active} AND EXISTS(SELECT 1 FROM events e WHERE ${shared} AND e.id=? AND e.version=?)`
  const accessArgs = [...scope(c), familyId, eventId, source.version]
  let guard = access
  const args = [...accessArgs]
  const pair = 'family_id=? AND event_id=? AND occurrence_key=? AND item_id=?'
  const currentItem = `SELECT 1 FROM kondate_shopping_items
 WHERE family_id=? AND id=? AND name=? AND list='buy' AND deleted_at_ms IS NULL`
  if (action === 'unlink') {
    // 購入済みの品も外せるが、別の端末で改名・削除された品は外さない。
    const removed = await db
      .prepare(`DELETE FROM event_shopping WHERE ${pair} AND ${guard} AND EXISTS(${currentItem})`)
      .bind(...ids, ...args, familyId, itemId, name)
      .run()
    return removed.meta.changes ? c.json({ ok: true }) : stale(c)
  }
  // 2台から同名を追加しても未購入品は1つ。候補のIDと異なる品には勝手に結び付けない。
  // 同一IDの再送は主キーで止め、既にある関連を下で確認する。
  if (action === 'add') {
    if (!/^s-[a-zA-Z0-9-]+$/.test(itemId)) return invalid(c)
    guard += ` AND NOT EXISTS(SELECT 1 FROM kondate_shopping_items
       WHERE family_id=? AND id<>? AND list='buy' AND checked=0 AND deleted_at_ms IS NULL AND name=?)`
    args.push(familyId, itemId, name)
  }
  const link = db
    .prepare(`INSERT INTO event_shopping(family_id,event_id,occurrence_key,item_id)
 SELECT ?,?,?,? WHERE ${guard} AND EXISTS(${currentItem} AND checked=0)
 ON CONFLICT DO NOTHING`)
    .bind(...ids, ...args, familyId, itemId, name)
  if (action === 'link') {
    const added = await link.run()
    return added.meta.changes ? c.json({ ok: true }) : stale(c)
  }
  const now = Date.now()
  // 端末の送信待ちと同じ通し番号を使い、追加と関連をまとめて確定する。
  // 再送やIDの衝突で、既存品の購入状態や他の予定との関係を上書きしない。
  const same = db
    .prepare(`SELECT 1 FROM event_shopping l JOIN kondate_shopping_items i
 ON i.family_id=l.family_id AND i.id=l.item_id WHERE l.family_id=? AND l.event_id=?
 AND l.occurrence_key=? AND l.item_id=? AND i.list='buy' AND i.deleted_at_ms IS NULL
 AND i.name=? AND ${access}`)
    .bind(...ids, name, ...accessArgs)
  try {
    const [, inserted, associated] = await db.batch([
      db
        .prepare(`INSERT INTO kondate_counters(family_id,k,v) SELECT ?,'shop',1 WHERE ${guard}
 ON CONFLICT (family_id,k) DO UPDATE SET v=v+1`)
        .bind(familyId, ...args),
      db
        .prepare(`INSERT INTO kondate_shopping_items
 (family_id,id,list,name,unit,section,manual,checked,created_at_ms,check_clock_ms,fields_clock_ms,seq)
 SELECT ?,?,'buy',?,'',?,1,0,?,?,?,(SELECT v FROM kondate_counters WHERE family_id=? AND k='shop')
 WHERE ${guard}`)
        .bind(familyId, itemId, name, guessSection(name), now, now, now, familyId, ...args),
      link,
    ])
    if ((!inserted.meta.changes || !associated.meta.changes) && !(await same.first()))
      return stale(c)
  } catch (e) {
    // D1の一括処理は衝突時に通し番号ごと元に戻る。成功済みの同じ要求だけ成功扱い。
    if (!/UNIQUE constraint failed: kondate_shopping_items/.test(String(e))) throw e
    if (!(await same.first())) return stale(c)
  }
  return c.json({ ok: true })
})
