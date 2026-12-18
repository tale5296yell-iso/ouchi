import type { Context } from 'hono'
import type { AppEnv } from '../env'
import { DAY, MAX_LENGTH } from '../lib/time'
import type { Exception } from './occurrences'

const visible = `e.family_id = ? AND e.deleted_at IS NULL
  AND (e.owner_user_id = ? OR e.visibility IN ('full', 'busy'))`

const exceptionsSql = `
  SELECT x.event_id AS eventId, x.occurrence_key AS occurrenceKey, x.kind,
         x.start_at AS startAt, x.end_at AS endAt, x.title, x.location, x.memo
    FROM events e JOIN event_exceptions x ON x.event_id = e.id
   WHERE ${visible} AND e.rrule IS NOT NULL
     AND ((x.occurrence_key < ? AND x.occurrence_key > ?) OR (x.start_at < ? AND x.end_at > ?))`

// 車なしの例外がある回は、確定枠が残っていても予定との対応を見せない。
const carsSql = `
  SELECT r.id, r.user_id AS userId, m.id AS memberId, r.event_id AS eventId,
         r.occurrence_key AS occurrenceKey, r.start_at AS startAt, r.end_at AS endAt, r.version,
         x.event_id IS NOT NULL AS carOff
    FROM car_reservations r
    LEFT JOIN members m ON m.user_id = r.user_id AND m.family_id = r.family_id AND m.deleted_at IS NULL
    LEFT JOIN car_exceptions x ON x.event_id = r.event_id AND x.occurrence_key = r.occurrence_key
   WHERE r.family_id = ? AND r.status = 'active'
     AND r.start_at < ? AND r.end_at > ? AND r.start_at > ?
   ORDER BY r.start_at, r.id`

/** ホームと予定タブで共通の読み取り。予定の列は各画面に必要なものに限る。 */
export function scheduleQueries(c: Context<AppEnv>, from: number, to: number, select: string) {
  const userId = c.get('user').id
  const { familyId, memberId, role } = c.get('me')
  const eventsSql = `${select}
     AND ((e.rrule IS NULL AND e.start_at < ? AND e.end_at > ? AND e.start_at > ?)
       OR (e.rrule IS NOT NULL AND (
          (e.start_at < ? AND (e.rrule_until IS NULL OR e.rrule_until > ?))
          OR EXISTS (SELECT 1 FROM event_exceptions x
                      WHERE x.event_id = e.id AND x.start_at < ? AND x.end_at > ?))))`

  const db = c.env.DB
  // 共有の縮小と前後しても、所属・役割・予定・車を同じ時点で判定する。
  return [
    db
      .prepare(`SELECT 1 FROM members WHERE id = ? AND user_id = ? AND family_id = ?
                  AND role = ? AND deleted_at IS NULL`)
      .bind(memberId, userId, familyId, role),
    db.prepare(eventsSql).bind(familyId, userId, to, from, from - MAX_LENGTH, to, from, to, from),
    db.prepare(exceptionsSql).bind(familyId, userId, to, from - MAX_LENGTH, to, from),
    // 繰り返しは回だけ延長できる。予定の最大長に車の前後各1日を含める。
    db.prepare(carsSql).bind(familyId, to, from, from - MAX_LENGTH - 2 * DAY),
  ]
}
export function indexExceptions(rows: Exception[]) {
  const byEvent = new Map<string, Exception[]>()
  for (const x of rows) {
    const list = byEvent.get(x.eventId) ?? []
    list.push(x)
    byEvent.set(x.eventId, list)
  }
  return byEvent
}
