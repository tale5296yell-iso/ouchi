import { Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { type Exception, occurrences } from '../events/occurrences'
import type { EventRecord } from '../events/share'
import { jstDate, jstMidnight } from '../garbage/days'
import { nowSec } from '../lib/crypto'
import { DAY, MAX_LENGTH } from '../lib/time'
import { type HomeCar, homeSchedule } from './share'

export const home = new Hono<AppEnv>()
home.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})
home.use('*', requireUser, requireMember)

type EventRow = Omit<
  EventRecord,
  'allDay' | 'memberIds' | 'car' | 'occurrenceKey' | 'carRule' | 'carOff'
> & { allDay: number; memberIds: string | null }

const visible = `e.family_id = ? AND e.deleted_at IS NULL
  AND (e.owner_user_id = ? OR e.visibility IN ('full', 'busy'))`

/** 今日・明日だけ。単発、繰り返し、期間外から移動した回を拾う。 */
const eventsSql = `
  SELECT e.id, e.owner_user_id AS ownerUserId, om.id AS ownerMemberId, e.visibility,
         e.title, e.location, e.memo, e.category, e.all_day AS allDay,
         e.start_at AS startAt, e.end_at AS endAt, e.version, e.rrule,
         (SELECT group_concat(em.member_id) FROM event_members em
            JOIN members m ON m.id = em.member_id AND m.family_id = e.family_id AND m.deleted_at IS NULL
           WHERE em.event_id = e.id) AS memberIds
    FROM events e
    LEFT JOIN members om ON om.user_id = e.owner_user_id AND om.family_id = e.family_id
                        AND om.deleted_at IS NULL
   WHERE ${visible}
     AND ((e.rrule IS NULL AND e.start_at < ? AND e.end_at > ? AND e.start_at > ?)
       OR (e.rrule IS NOT NULL AND (
          (e.start_at < ? AND (e.rrule_until IS NULL OR e.rrule_until > ?))
          OR EXISTS (SELECT 1 FROM event_exceptions x
                      WHERE x.event_id = e.id AND x.start_at < ? AND x.end_at > ?))))`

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

home.get('/schedule', async (c) => {
  const userId = c.get('user').id
  const { familyId, memberId, role } = c.get('me')
  const date = jstDate(nowSec())
  const from = jstMidnight(date)
  const to = from + 2 * DAY
  const db = c.env.DB
  // 共有の縮小と前後しても、所属・役割・予定・車を同じ時点で判定する。
  const [member, events, exceptions, cars] = await db.batch([
    db
      .prepare(`SELECT 1 FROM members WHERE id = ? AND user_id = ? AND family_id = ?
                  AND role = ? AND deleted_at IS NULL`)
      .bind(memberId, userId, familyId, role),
    db.prepare(eventsSql).bind(familyId, userId, to, from, from - MAX_LENGTH, to, from, to, from),
    db.prepare(exceptionsSql).bind(familyId, userId, to, from - MAX_LENGTH, to, from),
    // 繰り返しは回だけ延長できる。予定の最大長に車の前後各1日を含める。
    db.prepare(carsSql).bind(familyId, to, from, from - MAX_LENGTH - 2 * DAY),
  ])
  if (!member.results.length) {
    return c.json({ error: { code: 'no_family', message: '家族の情報を確認してください' } }, 403)
  }
  const byEvent = new Map<string, Exception[]>()
  for (const x of exceptions.results as Exception[]) {
    const list = byEvent.get(x.eventId) ?? []
    list.push(x)
    byEvent.set(x.eventId, list)
  }
  const records = (events.results as EventRow[]).flatMap((row) => {
    const record: EventRecord = {
      ...row,
      allDay: Boolean(row.allDay),
      memberIds: row.memberIds ? row.memberIds.split(',').sort() : [],
      car: null,
      carRule: null,
      carOff: false,
      occurrenceKey: null,
    }
    return record.rrule === null
      ? [record]
      : occurrences(record, byEvent.get(record.id) ?? [], from, to)
  })
  return c.json({
    viewer: { userId, memberId, familyId },
    date,
    ...homeSchedule(userId, role, records, cars.results as HomeCar[]),
  })
})
