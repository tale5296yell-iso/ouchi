import { type Context, Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { text } from '../lib/validate'
import { addDays, garbageOn, isYmd, jstDate, ruleMatches } from './days'
import { readFamilyGarbage, toRule } from './notify'

/*
 * ゴミ出しの API（/api/garbage。4-2）。家族で1つ。
 * - 読むのは家族の全員、変えるのは家族の大人（子どもは読むだけ）
 * - 収集日は「曜日」と「第何週（無ければ毎週）」。休み・振り替えは日ごとの例外
 */
export const garbage = new Hono<AppEnv>()
garbage.use('*', requireUser, requireMember)
garbage.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)
const forbidden = (c: C) =>
  c.json(
    { error: { code: 'forbidden', message: 'ゴミ出しの設定を変えられるのは大人だけです' } },
    403,
  )

const MAX_RULES = 20
/** 一度に返す日の上限 */
const MAX_DAYS = 62

async function familyGarbage(c: C) {
  const g = (await readFamilyGarbage(c.env.DB, [c.get('me').familyId])).get(c.get('me').familyId)
  return g ?? { rules: [], xs: [] }
}

/** 決まりと例外と、今日から days 日の収集日 */
garbage.get('/', async (c) => {
  const days = Math.min(Number(c.req.query('days') ?? 14) || 14, MAX_DAYS)
  const today = jstDate(nowSec())
  const g = await familyGarbage(c)
  const list = []
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i)
    const names = garbageOn(g.rules, g.xs, date).map((r) => r.name)
    if (names.length > 0) list.push({ date, names })
  }
  return c.json({
    rules: g.rules,
    // 過ぎた例外は返さない（一覧が長くならないように）
    exceptions: g.xs
      .filter((x) => x.date >= today || (x.movedTo !== null && x.movedTo >= today))
      .sort((a, b) => a.date.localeCompare(b.date)),
    days: list,
    canEdit: c.get('me').role !== 'child',
  })
})

function readRule(body: Record<string, unknown>) {
  const name = text(body.name, 30)
  const weekdays = body.weekdays
  const weeks = body.weeks
  if (!name) return '名前を入れてください'
  if (
    !Array.isArray(weekdays) ||
    weekdays.length === 0 ||
    weekdays.length > 7 ||
    !weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ||
    new Set(weekdays).size !== weekdays.length
  ) {
    return '曜日を選んでください'
  }
  if (
    weeks !== null &&
    (!Array.isArray(weeks) ||
      weeks.length === 0 ||
      weeks.length > 5 ||
      !weeks.every((w) => Number.isInteger(w) && w >= 1 && w <= 5) ||
      new Set(weeks).size !== weeks.length)
  ) {
    return '第何週かを選んでください'
  }
  return {
    name,
    weekdays: [...(weekdays as number[])].sort().join(','),
    weeks: weeks === null ? null : [...(weeks as number[])].sort().join(','),
  }
}

garbage.post('/rules', async (c) => {
  if (c.get('me').role === 'child') return forbidden(c)
  const r = readRule(await c.req.json().catch(() => ({})))
  if (typeof r === 'string') return bad(c, r)
  const familyId = c.get('me').familyId
  const n = await c.env.DB.prepare(
    'SELECT count(*) AS n FROM garbage_rules WHERE family_id = ? AND deleted_at IS NULL',
  )
    .bind(familyId)
    .first<{ n: number }>()
  if ((n?.n ?? 0) >= MAX_RULES) return bad(c, `ゴミの種類は${MAX_RULES}までです`)
  const id = crypto.randomUUID()
  const now = nowSec()
  await c.env.DB.prepare(
    `INSERT INTO garbage_rules (id, family_id, name, weekdays, weeks, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, familyId, r.name, r.weekdays, r.weeks, now, now)
    .run()
  return c.json({ id }, 201)
})

garbage.patch('/rules/:id', async (c) => {
  if (c.get('me').role === 'child') return forbidden(c)
  const r = readRule(await c.req.json().catch(() => ({})))
  if (typeof r === 'string') return bad(c, r)
  const res = await c.env.DB.prepare(
    `UPDATE garbage_rules SET name = ?, weekdays = ?, weeks = ?, updated_at = ?
      WHERE id = ? AND family_id = ? AND deleted_at IS NULL`,
  )
    .bind(r.name, r.weekdays, r.weeks, nowSec(), c.req.param('id'), c.get('me').familyId)
    .run()
  if (!res.meta.changes) return notFound(c)
  return c.json({ ok: true })
})

garbage.delete('/rules/:id', async (c) => {
  if (c.get('me').role === 'child') return forbidden(c)
  const now = nowSec()
  const res = await c.env.DB.prepare(
    `UPDATE garbage_rules SET deleted_at = ?, updated_at = ?
      WHERE id = ? AND family_id = ? AND deleted_at IS NULL`,
  )
    .bind(now, now, c.req.param('id'), c.get('me').familyId)
    .run()
  if (!res.meta.changes) return notFound(c)
  return c.json({ ok: true })
})

/** 休み・振り替え。同じ日の例外は置き換える */
garbage.post('/exceptions', async (c) => {
  if (c.get('me').role === 'child') return forbidden(c)
  const body = await c.req.json().catch(() => ({}))
  const { ruleId, date, action } = body as Record<string, unknown>
  const movedTo = action === 'move' ? body.movedTo : null
  if (typeof ruleId !== 'string' || !isYmd(date)) return bad(c, '日付を確かめてください')
  if (action !== 'skip' && action !== 'move') return bad(c, '休みか振り替えかを選んでください')
  if (action === 'move' && (!isYmd(movedTo) || movedTo === date))
    return bad(c, '振り替える日を確かめてください')
  const row = await c.env.DB.prepare(
    `SELECT id, family_id, name, weekdays, weeks FROM garbage_rules
      WHERE id = ? AND family_id = ? AND deleted_at IS NULL`,
  )
    .bind(ruleId, c.get('me').familyId)
    .first<Parameters<typeof toRule>[0]>()
  if (!row) return notFound(c)
  if (!ruleMatches(toRule(row), date)) return bad(c, 'その日は、このゴミの収集日ではありません')
  const id = crypto.randomUUID()
  await c.env.DB.prepare(
    `INSERT INTO garbage_exceptions (id, rule_id, date, action, moved_to, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(rule_id, date) DO UPDATE SET action = excluded.action, moved_to = excluded.moved_to`,
  )
    .bind(id, ruleId, date, action, movedTo, nowSec())
    .run()
  return c.json({ ok: true }, 201)
})

garbage.delete('/exceptions/:id', async (c) => {
  if (c.get('me').role === 'child') return forbidden(c)
  const res = await c.env.DB.prepare(
    `DELETE FROM garbage_exceptions WHERE id = ? AND rule_id IN
       (SELECT id FROM garbage_rules WHERE family_id = ?)`,
  )
    .bind(c.req.param('id'), c.get('me').familyId)
    .run()
  if (!res.meta.changes) return notFound(c)
  return c.json({ ok: true })
})
