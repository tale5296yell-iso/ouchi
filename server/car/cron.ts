import type { Bindings } from '../env'
import type { EventRecord } from '../events/share'
import { bookings, HORIZON, insertBookings, isAllDayCar, readExceptions } from './rules'

/*
 * 繰り返しの車の、先の回の行を足す（Cron。毎日1回。architecture.md の 3.4）。
 * - 規則ごとに、作った所（materialized_until）から「今 + 6か月」までの回を足す
 * - 追加と進捗の更新は1つの batch で、どちらも「読んだときの規則の版のまま」が条件。
 *   途中で規則が変わったら両方とも通らない（次の日にやり直す）。同じ日に何度動いても結果は同じ
 */
export async function extendCarRules(env: Pick<Bindings, 'DB'>, now: number) {
  const db = env.DB
  const until = now + HORIZON
  const rules = await db
    .prepare(
      `SELECT r.event_id AS eventId, r.before_min AS beforeMin, r.after_min AS afterMin,
              r.rule_version AS ruleVersion, r.materialized_until AS materializedUntil,
              e.family_id AS familyId, e.owner_user_id AS ownerUserId,
              e.start_at AS startAt, e.end_at AS endAt, e.all_day AS allDay, e.rrule
         FROM car_rules r JOIN events e ON e.id = r.event_id
        WHERE e.deleted_at IS NULL AND e.rrule IS NOT NULL AND r.materialized_until < ?`,
    )
    .bind(until)
    .all<{
      eventId: string
      beforeMin: number
      afterMin: number
      ruleVersion: number
      materializedUntil: number
      familyId: string
      ownerUserId: string
      startAt: number
      endAt: number
      allDay: number
      rrule: string
    }>()
  for (const r of rules.results) {
    const series = { ...r, id: r.eventId, occurrenceKey: null } as unknown as EventRecord
    const xs = await readExceptions(db, r.eventId)
    const from = Math.max(r.materializedUntil, now)
    const ins = insertBookings(db, {
      allDay: isAllDayCar(series, r),
      familyId: r.familyId,
      userId: r.ownerUserId,
      eventId: r.eventId,
      ruleVersion: r.ruleVersion,
      items: bookings(series, xs, r, from, until),
      now,
    })
    await db.batch([
      ...ins,
      db
        .prepare(
          `UPDATE car_rules SET materialized_until = ?, updated_at = ?
            WHERE event_id = ? AND rule_version = ?`,
        )
        .bind(until, now, r.eventId, r.ruleVersion),
    ])
  }
}
