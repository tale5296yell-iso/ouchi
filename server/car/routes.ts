import { type Context, Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { MAX_RANGE } from '../lib/time'
import { projectCarFor } from './share'
import { carConflict, carTimes, findCar, listCars, NO_OVERLAP } from './sql'

/*
 * 車の予約の API（PR 2-4）。予定に紐づく予約の作成・変更は、予定の API（server/events/routes.ts）が
 * 予定と同じ batch で行う。ここで作れるのは、予定に紐づかない予約だけ。
 * - 家族の大人だけが予約できる。変更・取消は予約した本人だけ
 * - 重なりの判定と書き込みは1つの文（architecture.md の 3.4）。重なれば 409 と、重なった予約（一覧と同じ形）
 */
export const car = new Hono<AppEnv>()
car.use('*', requireUser, requireMember)
car.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)
const forbidden = (c: C, message: string) => c.json({ error: { code: 'forbidden', message } }, 403)

car.get('/', async (c) => {
  const from = Number(c.req.query('from'))
  const to = Number(c.req.query('to'))
  if (!Number.isInteger(from) || !Number.isInteger(to) || from >= to || to - from > MAX_RANGE) {
    return bad(c, '期間を確かめてください')
  }
  return c.json({ reservations: await listCars(c, from, to) })
})

car.post('/', async (c) => {
  if (c.get('me').role === 'child') return forbidden(c, '車の予約は大人だけができます')
  const t = carTimes(await c.req.json().catch(() => null))
  if (!t) return bad(c, '車を使う時間を確かめてください')
  const me = c.get('me')
  const id = crypto.randomUUID()
  const now = nowSec()
  const r = await c.env.DB.prepare(
    `INSERT INTO car_reservations (id, family_id, user_id, start_at, end_at, status, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, 'active', ?, ? WHERE ${NO_OVERLAP}`,
  )
    .bind(
      id,
      me.familyId,
      c.get('user').id,
      t.startAt,
      t.endAt,
      now,
      now,
      me.familyId,
      '',
      t.endAt,
      t.startAt,
    )
    .run()
  if (!r.meta.changes) return carConflict(c, t.startAt, t.endAt)
  const rec = await findCar(c, id)
  return c.json({ reservation: rec && projectCarFor(c.get('user').id, rec) }, 201)
})

/** 本人の、予定に紐づかない予約を読む。だめなら応答を返す */
async function ownStandalone(c: C, id: string, version: unknown) {
  const rec = await findCar(c, id)
  if (!rec) return { res: notFound(c) }
  if (rec.userId !== c.get('user').id) {
    return { res: forbidden(c, '予約した本人だけが変えられます') }
  }
  if (rec.eventId) return { res: bad(c, '予定に付けた車は、予定から変えてください') }
  if (!Number.isInteger(version)) return { res: bad(c, '版を付けてください') }
  if (version !== rec.version) return { res: versionConflict(c) }
  return { rec }
}

const versionConflict = (c: C) =>
  c.json(
    { error: { code: 'conflict', message: 'ほかの端末で変わりました。読み直してください' } },
    409,
  )

car.patch('/:id', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json().catch(() => null)
  const own = await ownStandalone(c, id, body?.version)
  if (own.res) return own.res
  const t = carTimes(body)
  if (!t) return bad(c, '車を使う時間を確かめてください')
  const me = c.get('me')
  // 自分の行を除いた重なり・本人・版を、同じ1文の条件に入れる（先に消してから取り直さない）
  const r = await c.env.DB.prepare(
    `UPDATE car_reservations SET start_at = ?, end_at = ?, version = version + 1, updated_at = ?
      WHERE id = ? AND user_id = ? AND version = ? AND status = 'active' AND ${NO_OVERLAP}`,
  )
    .bind(
      t.startAt,
      t.endAt,
      nowSec(),
      id,
      c.get('user').id,
      own.rec.version,
      me.familyId,
      id,
      t.endAt,
      t.startAt,
    )
    .run()
  if (!r.meta.changes) {
    const cur = await findCar(c, id)
    if (!cur) return notFound(c)
    return cur.version !== own.rec.version
      ? versionConflict(c)
      : carConflict(c, t.startAt, t.endAt, id)
  }
  const rec = await findCar(c, id)
  return c.json({ reservation: rec && projectCarFor(c.get('user').id, rec) })
})

car.delete('/:id', async (c) => {
  const id = c.req.param('id')
  const own = await ownStandalone(c, id, Number(c.req.query('version')))
  if (own.res) return own.res
  const r = await c.env.DB.prepare(
    `UPDATE car_reservations SET status = 'cancelled', version = version + 1, updated_at = ?
      WHERE id = ? AND user_id = ? AND version = ? AND status = 'active'`,
  )
    .bind(nowSec(), id, c.get('user').id, own.rec.version)
    .run()
  if (!r.meta.changes) return versionConflict(c)
  return c.json({ ok: true })
})
