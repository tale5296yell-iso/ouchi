import { type Context, Hono } from 'hono'

import { requireUser } from '../auth/require'
import type { AppEnv, Bindings } from '../env'
import { garbageJobStillDue } from '../garbage/notify'
import { nowSec, randomToken } from '../lib/crypto'
import { text } from '../lib/validate'
import { CAR_NOTICE_SEC, carJobStillDue, carMessage } from '../notify/car'
import { eventJobStillDue } from '../notify/events'
import { prepJobStillDue, prepMessage } from '../prep/notify'
import { parseVapidKey, sendPush } from './webpush'

/*
 * Web Push の試し（PR 1-1）。暮らしのタブの「試す」から使う。
 * - 端末の登録・一覧・削除は本人の物だけ
 * - 試しの通知は本人宛てだけ。送信箱（notification_jobs）に入れ、Cron（毎分）か「今すぐ」で送る
 * - 同じ dedupe_key は2回入らない。送る前なら取り消せる（cancelled）
 * - 通知の文は決まった文だけ（件名・場所・名前を入れない。architecture.md の 3.10）
 */
export const push = new Hono<AppEnv>()
push.use('*', requireUser)

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)

function vapid(env: Pick<Bindings, 'VAPID_KEY'>) {
  return env.VAPID_KEY ? parseVapidKey(env.VAPID_KEY) : null
}

push.get('/public-key', (c) => {
  const key = vapid(c.env)
  if (!key)
    return c.json({ error: { code: 'not_configured', message: '通知の準備ができていません' } }, 503)
  return c.json({ key: key.publicKey })
})

/** この端末を登録する（同じ宛先なら、持ち主と鍵を書き換える） */
push.post('/devices', async (c) => {
  const user = c.get('user')
  const body = await c.req.json().catch(() => ({}))
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint : ''
  const p256dh = typeof body.keys?.p256dh === 'string' ? body.keys.p256dh : ''
  const auth = typeof body.keys?.auth === 'string' ? body.keys.auth : ''
  const label = text(body.label, 30) ?? 'この端末'
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth) {
    return bad(c, '端末の情報が足りません')
  }
  const now = nowSec()
  await c.env.DB.prepare(
    `INSERT INTO devices (id, user_id, endpoint, p256dh, auth, label, last_seen_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
       auth = excluded.auth, label = excluded.label, last_seen_at = excluded.last_seen_at,
       disabled_at = NULL, updated_at = excluded.updated_at`,
  )
    .bind(crypto.randomUUID(), user.id, endpoint, p256dh, auth, label, now, now, now)
    .run()
  return c.json({ ok: true }, 201)
})

push.get('/devices', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, label, disabled_at AS disabledAt, created_at AS createdAt
       FROM devices WHERE user_id = ? ORDER BY created_at`,
  )
    .bind(c.get('user').id)
    .all()
  return c.json({ devices: rows.results })
})

push.delete('/devices/:id', async (c) => {
  const r = await c.env.DB.prepare('DELETE FROM devices WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('user').id)
    .run()
  if (!r.meta.changes) return notFound(c)
  return c.json({ ok: true })
})

/** 試しの通知を送信箱に入れる。delay 秒後に送る（0 なら今すぐ） */
push.post('/test', async (c) => {
  const user = c.get('user')
  const body = await c.req.json().catch(() => ({}))
  const delay = Number(body.delay ?? 0)
  if (!Number.isInteger(delay) || delay < 0 || delay > 600) return bad(c, '時間を確かめてください')
  const key =
    typeof body.dedupeKey === 'string' && /^[\w-]{1,40}$/.test(body.dedupeKey)
      ? body.dedupeKey
      : randomToken(9)
  const now = nowSec()
  const id = crypto.randomUUID()
  const r = await c.env.DB.prepare(
    `INSERT INTO notification_jobs (id, user_id, kind, fire_at, dedupe_key, status, created_at, updated_at)
     VALUES (?, ?, 'test', ?, ?, 'pending', ?, ?)
     ON CONFLICT(dedupe_key) DO NOTHING`,
  )
    .bind(id, user.id, now + delay, `test:${user.id}:${key}`, now, now)
    .run()
  if (!r.meta.changes) return c.json({ duplicate: true, dedupeKey: key })
  // 今すぐのときは、届けられたかも返す（届け先が無いときに「送りました」と出さないため）
  const delivered = delay === 0 ? (await dispatchDue(c.env, now, id)) > 0 : null
  return c.json({ duplicate: false, id, dedupeKey: key, delivered }, 201)
})

/** 送る前の通知を取り消す（本人の物だけ） */
push.post('/test/:id/cancel', async (c) => {
  const r = await c.env.DB.prepare(
    `UPDATE notification_jobs SET status = 'cancelled', updated_at = ?
      WHERE id = ? AND user_id = ? AND status = 'pending'`,
  )
    .bind(nowSec(), c.req.param('id'), c.get('user').id)
    .run()
  if (!r.meta.changes)
    return c.json({ error: { code: 'conflict', message: 'もう送ったか、取り消し済みです' } }, 409)
  return c.json({ ok: true })
})

push.get('/jobs', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, status, fire_at AS fireAt, sent_at AS sentAt, dedupe_key AS dedupeKey
       FROM notification_jobs WHERE user_id = ? AND kind = 'test' ORDER BY created_at DESC LIMIT 10`,
  )
    .bind(c.get('user').id)
    .all<{ dedupeKey: string }>()
  return c.json({
    jobs: rows.results.map((j) => ({ ...j, dedupeKey: j.dedupeKey.split(':').pop() })),
  })
})

/** 通知の文。決まった文だけを使う */
const MESSAGES: Record<string, { title: string; body: string; url: string }> = {
  test: { title: 'おうち', body: 'テストの通知です', url: '/life' },
  event: { title: 'おうち', body: '予定の通知があります', url: '/schedule' },
  garbage_evening: { title: 'おうち', body: '明日はゴミの日です', url: '/' },
  garbage_morning: { title: 'おうち', body: '今日はゴミの日です', url: '/' },
  prep_evening: { title: 'おうち', body: '明日の準備を確認してください', url: '/prep' },
}

/** 送り損ねてから、これより経った物は送らない（Cron が止まっていたときに、古い通知をまとめて送らない） */
const STALE_SEC = 15 * 60

/** 送る直前の読み直し。元の物が消えた・動いた・見られなくなった・通知を切ったなら送らない */
async function stillDue(
  db: D1Database,
  job: { kind: string; user_id: string; ref_id: string | null; fire_at: number },
  now: number,
): Promise<boolean> {
  if (job.kind === 'test') return true
  if (now - job.fire_at > STALE_SEC) return false
  if (job.kind === 'car_end') return carJobStillDue(db, job, now)
  if (job.kind === 'event') return eventJobStillDue(db, job)
  if (job.kind === 'garbage_evening' || job.kind === 'garbage_morning')
    return garbageJobStillDue(db, job)
  if (job.kind === 'prep_evening') return prepJobStillDue(db, job)
  return false
}

/**
 * 送る時刻を過ぎた通知を送る（Cron から毎分。onlyId を渡すと、その1件だけ）。
 * 先に status を pending → sent に変えた1件だけを送るので、Cron と「今すぐ」が重なっても2回送らない。
 */
export async function dispatchDue(
  env: Pick<Bindings, 'DB' | 'VAPID_KEY'>,
  now: number,
  onlyId?: string,
): Promise<number> {
  const key = vapid(env)
  if (!key) return 0
  const due = await env.DB.prepare(
    `SELECT id, user_id, kind, ref_id, fire_at FROM notification_jobs
      WHERE status = 'pending' AND fire_at <= ? ${onlyId ? 'AND id = ?' : ''}
      ORDER BY fire_at LIMIT 20`,
  )
    .bind(...(onlyId ? [now, onlyId] : [now]))
    .all<{ id: string; user_id: string; kind: string; ref_id: string | null; fire_at: number }>()

  let sent = 0
  for (const job of due.results) {
    if (!(await stillDue(env.DB, job, now))) {
      await env.DB.prepare(
        `UPDATE notification_jobs SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending'`,
      )
        .bind(now, job.id)
        .run()
      continue
    }
    const claim = await env.DB.prepare(
      `UPDATE notification_jobs SET status = 'sent', sent_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'`,
    )
      .bind(now, now, job.id)
      .run()
    if (!claim.meta.changes) continue

    const base = job.kind === 'car_end' ? carMessage(job) : MESSAGES[job.kind]
    // 通信が戻るまで配信先に保留されても、終了後まで通知を残さない。
    const ttl = job.kind === 'car_end' ? job.fire_at + CAR_NOTICE_SEC - now : undefined
    const message =
      base && job.kind === 'prep_evening'
        ? { ...base, body: await prepMessage(env.DB, job.user_id, job.ref_id) }
        : base
    const devices = await env.DB.prepare(
      'SELECT id, endpoint, p256dh, auth FROM devices WHERE user_id = ? AND disabled_at IS NULL',
    )
      .bind(job.user_id)
      .all<{ id: string; endpoint: string; p256dh: string; auth: string }>()
    let delivered = 0
    for (const d of message ? devices.results : []) {
      try {
        const status = await sendPush(d, message, key, now, ttl)
        if (status === 404 || status === 410) {
          await env.DB.prepare('UPDATE devices SET disabled_at = ?, updated_at = ? WHERE id = ?')
            .bind(now, now, d.id)
            .run()
        } else if (status < 300) {
          delivered++
        } else {
          console.warn('通知の配信が失敗', status)
        }
      } catch (e) {
        console.warn('通知の配信が失敗', e)
      }
    }
    if (delivered === 0) {
      await env.DB.prepare(
        `UPDATE notification_jobs SET status = 'failed', updated_at = ? WHERE id = ?`,
      )
        .bind(now, job.id)
        .run()
    } else {
      sent++
    }
  }
  return sent
}
