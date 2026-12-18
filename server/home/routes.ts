import { Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { type Exception, occurrences } from '../events/occurrences'
import { indexExceptions, scheduleQueries } from '../events/schedule'
import type { EventRecord } from '../events/share'
import { jstDate, jstMidnight } from '../garbage/days'
import { nowSec } from '../lib/crypto'
import { DAY } from '../lib/time'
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
   WHERE e.family_id = ? AND e.deleted_at IS NULL
     AND (e.owner_user_id = ? OR e.visibility IN ('full', 'busy'))`

home.get('/schedule', async (c) => {
  const userId = c.get('user').id
  const { familyId, memberId, role } = c.get('me')
  const date = jstDate(nowSec())
  const from = jstMidnight(date)
  const to = from + 2 * DAY
  const [member, events, exceptions, cars] = await c.env.DB.batch(
    scheduleQueries(c, from, to, eventsSql),
  )
  if (!member.results.length) {
    return c.json({ error: { code: 'no_family', message: '家族の情報を確認してください' } }, 403)
  }
  const byEvent = indexExceptions(exceptions.results as Exception[])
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
