import type { Context } from 'hono'

import type { AppEnv } from '../env'
import { minuteAt } from '../lib/time'
import { type CarRecord, projectCarFor } from './share'

/*
 * 車の予約の SQL の部品。重なりの判定は「始まりを含み、終わりを含まない」区間で
 * [a1, a2) と [b1, b2) が a1 < b2 AND b1 < a2 のとき重なる。
 * D1 は1つの DB の問い合わせを1つずつ処理し、batch は1つの取引（公式。PR 2-4 の記録）。
 * そのため、判定と書き込みを1つの文（または1つの batch）の条件に入れれば、二重予約は起きない。
 */

type C = Context<AppEnv>

/** 予約の長さの上限 */
export const MAX_CAR_LENGTH = 7 * 24 * 60 * 60

/**
 * 「ほかの確定の予約と重ならない」条件。引数の順は family_id・除く予約の ID・終わり・始まり
 * （除く物が無ければ '' を渡す）
 */
export const NO_OVERLAP = `NOT EXISTS (
  SELECT 1 FROM car_reservations o
   WHERE o.family_id = ? AND o.status = 'active' AND o.id != ?
     AND o.start_at < ? AND ? < o.end_at)`

const SELECT = `
  SELECT r.id, r.user_id AS userId, m.id AS memberId, r.event_id AS eventId,
         r.start_at AS startAt, r.end_at AS endAt, r.version, r.updated_at AS updatedAt
    FROM car_reservations r
    LEFT JOIN members m ON m.user_id = r.user_id AND m.family_id = r.family_id AND m.deleted_at IS NULL
   WHERE r.family_id = ? AND r.status = 'active'`

/** 期間 [from, to) に重なる確定の予約（見る人に合わせて削った物） */
export async function listCars(c: C, from: number, to: number) {
  const rows = await c.env.DB.prepare(
    `${SELECT} AND r.start_at < ? AND r.end_at > ? AND r.start_at > ? ORDER BY r.start_at, r.id`,
  )
    .bind(c.get('me').familyId, to, from, from - MAX_CAR_LENGTH)
    .all<CarRecord>()
  return rows.results.map((r) => projectCarFor(c.get('user').id, r))
}

export async function findCar(c: C, id: string) {
  return c.env.DB.prepare(`${SELECT} AND r.id = ?`)
    .bind(c.get('me').familyId, id)
    .first<CarRecord & { updatedAt: number }>()
}

/** 重なった予約の応答（409）。ふだんの一覧と同じ形 */
export async function carConflict(c: C, startAt: number, endAt: number, excludeId = '') {
  const conflicts = (await listCars(c, startAt, endAt)).filter((r) => r.id !== excludeId)
  return c.json(
    {
      error: { code: 'car_conflict', message: '車の予約が重なっています' },
      conflicts,
    },
    409,
  )
}

/** 予約の時刻の組を確かめる。だめなら null */
export function carTimes(v: unknown): { startAt: number; endAt: number } | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const startAt = minuteAt(o.startAt)
  const endAt = minuteAt(o.endAt)
  if (startAt === null || endAt === null) return null
  if (startAt >= endAt || endAt - startAt > MAX_CAR_LENGTH) return null
  return { startAt, endAt }
}
