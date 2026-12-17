import { type Context, Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { REMINDER_RANGE } from './events'

/*
 * 通知の設定（4-1）と予定の通知（4-6）の API（/api/notify）。
 * - 設定は本人の物だけ。行が無い種類は「オン」
 * - 予定の通知は、その予定を見られる人（登録した本人か、内容まで共有の家族）が自分の分だけ決める
 */
export const notify = new Hono<AppEnv>()
notify.use('*', requireUser, requireMember)
notify.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)

/** 種類と、時刻で送るときの決まった時刻 */
export const KINDS: Record<string, { time: string | null }> = {
  event: { time: null },
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export type NotifySetting = { kind: string; enabled: boolean; time: string | null }

export async function readSettings(db: D1Database, userId: string): Promise<NotifySetting[]> {
  const rows = await db
    .prepare('SELECT kind, enabled, time FROM notification_settings WHERE user_id = ?')
    .bind(userId)
    .all<{ kind: string; enabled: number; time: string | null }>()
  return Object.entries(KINDS).map(([kind, d]) => {
    const r = rows.results.find((x) => x.kind === kind)
    return { kind, enabled: r ? r.enabled === 1 : true, time: r?.time ?? d.time }
  })
}

notify.get('/settings', async (c) => {
  const devices = await c.env.DB.prepare(
    'SELECT count(*) AS n FROM devices WHERE user_id = ? AND disabled_at IS NULL',
  )
    .bind(c.get('user').id)
    .first<{ n: number }>()
  return c.json({
    settings: await readSettings(c.env.DB, c.get('user').id),
    devices: devices?.n ?? 0,
  })
})

notify.put('/settings/:kind', async (c) => {
  const kind = c.req.param('kind')
  const def = KINDS[kind]
  if (!def) return notFound(c)
  const body = await c.req.json().catch(() => ({}))
  if (typeof body.enabled !== 'boolean') return bad(c, 'オンかオフかを選んでください')
  let time: string | null = null
  if (def.time !== null) {
    time = body.time === undefined ? def.time : body.time
    if (typeof time !== 'string' || !TIME.test(time)) return bad(c, '時刻を確かめてください')
  }
  await c.env.DB.prepare(
    `INSERT INTO notification_settings (user_id, kind, enabled, time, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, kind) DO UPDATE SET enabled = excluded.enabled, time = excluded.time,
       updated_at = excluded.updated_at`,
  )
    .bind(c.get('user').id, kind, body.enabled ? 1 : 0, time, nowSec())
    .run()
  return c.json({ settings: await readSettings(c.env.DB, c.get('user').id) })
})

/** 見られる予定か（同じ家族で、登録した本人か内容まで共有） */
async function visibleEvent(c: C, id: string) {
  return c.env.DB.prepare(
    `SELECT id FROM events WHERE id = ? AND family_id = ? AND deleted_at IS NULL
        AND (owner_user_id = ? OR visibility = 'full')`,
  )
    .bind(id, c.get('me').familyId, c.get('user').id)
    .first<{ id: string }>()
}

notify.get('/reminders/:eventId', async (c) => {
  const id = c.req.param('eventId')
  if (!(await visibleEvent(c, id))) return notFound(c)
  const r = await c.env.DB.prepare(
    'SELECT minutes_before AS m FROM event_reminders WHERE event_id = ? AND user_id = ?',
  )
    .bind(id, c.get('user').id)
    .first<{ m: number }>()
  return c.json({ minutesBefore: r?.m ?? null })
})

notify.put('/reminders/:eventId', async (c) => {
  const id = c.req.param('eventId')
  const body = await c.req.json().catch(() => ({}))
  const m = body.minutesBefore
  if (m !== null && (!Number.isInteger(m) || m < REMINDER_RANGE.min || m > REMINDER_RANGE.max)) {
    return bad(c, '通知の時間を確かめてください')
  }
  if (!(await visibleEvent(c, id))) return notFound(c)
  const userId = c.get('user').id
  const now = nowSec()
  if (m === null) {
    await c.env.DB.prepare('DELETE FROM event_reminders WHERE event_id = ? AND user_id = ?')
      .bind(id, userId)
      .run()
  } else {
    await c.env.DB.prepare(
      `INSERT INTO event_reminders (event_id, user_id, minutes_before, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(event_id, user_id) DO UPDATE SET minutes_before = excluded.minutes_before,
         updated_at = excluded.updated_at`,
    )
      .bind(id, userId, m, now, now)
      .run()
  }
  return c.json({ minutesBefore: m })
})
