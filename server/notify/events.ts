import { type Exception, occurrences } from '../events/occurrences'
import type { EventRecord } from '../events/share'

/*
 * 予定の通知（4-6）。architecture.md の 3.10。
 * - だれに：event_reminders を決めた本人。予定を見られる人（登録した本人か、内容まで共有の家族）だけ
 * - いつ：回の始まりの minutes_before 分前。繰り返しは回ごと（取り消した回は送らない、動かした回は動かした時刻）
 * - Cron（毎分）が近い物を送信箱に入れ、送る直前に同じ計算で読み直す（予定が消えた・動いた・見られなくなった・
 *   通知を切った物は送らない）
 */

export type DueReminder = {
  userId: string
  eventId: string
  /** 回の識別子（1回だけの予定は 0） */
  occurrenceKey: number
  fireAt: number
}

/** 決められる時間（分）。終日の予定は「前日の21時」（180）と「当日の7時」（-420） */
export const REMINDER_RANGE = { min: -720, max: 2880 }

type Row = {
  userId: string
  minutesBefore: number
  id: string
  startAt: number
  endAt: number
  rrule: string | null
}

/**
 * 送る時刻が [from, to) に入る予定の通知。filter で人と予定を絞れる（送る直前の読み直し）。
 * 見られない予定・通知を切った人・家族から外れた人の物は出さない。
 */
export async function dueReminders(
  db: D1Database,
  from: number,
  to: number,
  filter?: { userId: string; eventId: string },
): Promise<DueReminder[]> {
  // 始まりの時刻の幅：送る時刻 + 分前。分前は REMINDER_RANGE の中
  const startFrom = from + REMINDER_RANGE.min * 60
  const startTo = to + REMINDER_RANGE.max * 60
  const rows = await db
    .prepare(
      `SELECT r.user_id AS userId, r.minutes_before AS minutesBefore, e.id, e.start_at AS startAt,
              e.end_at AS endAt, e.rrule
         FROM event_reminders r
         JOIN events e ON e.id = r.event_id AND e.deleted_at IS NULL
         JOIN members m ON m.user_id = r.user_id AND m.family_id = e.family_id AND m.deleted_at IS NULL
         LEFT JOIN notification_settings s ON s.user_id = r.user_id AND s.kind = 'event'
        WHERE COALESCE(s.enabled, 1) = 1
          AND (e.owner_user_id = r.user_id OR e.visibility = 'full')
          ${filter ? 'AND r.user_id = ? AND r.event_id = ?' : ''}
          AND ((e.rrule IS NULL AND e.start_at >= ? AND e.start_at < ?)
            OR (e.rrule IS NOT NULL AND e.start_at < ? AND (e.rrule_until IS NULL OR e.rrule_until > ?))
            OR (e.rrule IS NOT NULL AND EXISTS (SELECT 1 FROM event_exceptions x WHERE x.event_id = e.id
                  AND x.start_at >= ? AND x.start_at < ?)))`,
    )
    .bind(
      ...(filter ? [filter.userId, filter.eventId] : []),
      startFrom,
      startTo,
      startTo,
      startFrom,
      startFrom,
      startTo,
    )
    .all<Row>()

  const out: DueReminder[] = []
  const series = rows.results.filter((r) => r.rrule)
  const xs = new Map<string, Exception[]>()
  if (series.length > 0) {
    const ids = [...new Set(series.map((r) => r.id))]
    const found = await db
      .prepare(
        `SELECT event_id AS eventId, occurrence_key AS occurrenceKey, kind, start_at AS startAt,
                end_at AS endAt, title, location, memo
           FROM event_exceptions WHERE event_id IN (${ids.map(() => '?').join(',')})`,
      )
      .bind(...ids)
      .all<Exception>()
    for (const x of found.results) xs.set(x.eventId, [...(xs.get(x.eventId) ?? []), x])
  }
  for (const r of rows.results) {
    const off = r.minutesBefore * 60
    if (!r.rrule) {
      const fireAt = r.startAt - off
      if (fireAt >= from && fireAt < to)
        out.push({ userId: r.userId, eventId: r.id, occurrenceKey: 0, fireAt })
      continue
    }
    // 回の始まりが [from + off, to + off) に入る物（回の展開は「重なる」なので、始まりで絞り直す）
    for (const o of occurrences(asRecord(r), xs.get(r.id) ?? [], from + off, to + off)) {
      const fireAt = o.startAt - off
      if (fireAt >= from && fireAt < to)
        out.push({ userId: r.userId, eventId: r.id, occurrenceKey: o.occurrenceKey ?? 0, fireAt })
    }
  }
  return out
}

/** 回の展開に要る項目だけの予定（中身は使わない） */
function asRecord(r: Row): EventRecord {
  return {
    id: r.id,
    ownerUserId: '',
    ownerMemberId: null,
    visibility: 'private',
    title: '',
    location: null,
    memo: null,
    category: null,
    allDay: false,
    startAt: r.startAt,
    endAt: r.endAt,
    version: 0,
    memberIds: [],
    car: null,
    rrule: r.rrule,
    occurrenceKey: null,
    carRule: null,
    carOff: false,
  }
}

export const refOf = (d: Pick<DueReminder, 'eventId' | 'occurrenceKey'>) =>
  `${d.eventId}:${d.occurrenceKey}`

/** Cron（毎分）：これから2分のうちに送る物と、5分前までに送り損ねた物を送信箱に入れる */
export async function planEventReminders(db: D1Database, now: number): Promise<number> {
  const due = await dueReminders(db, now - 300, now + 120)
  if (due.length === 0) return 0
  const stmt = db.prepare(
    `INSERT INTO notification_jobs (id, user_id, kind, ref_type, ref_id, fire_at, dedupe_key, status, created_at, updated_at)
     VALUES (?, ?, 'event', 'event', ?, ?, ?, 'pending', ?, ?)
     ON CONFLICT(dedupe_key) DO NOTHING`,
  )
  const r = await db.batch(
    due.map((d) =>
      stmt.bind(
        crypto.randomUUID(),
        d.userId,
        refOf(d),
        d.fireAt,
        `event:${d.userId}:${refOf(d)}:${d.fireAt}`,
        now,
        now,
      ),
    ),
  )
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0)
}

/** 送る直前の読み直し：同じ人・同じ回・同じ時刻の通知が、今もあるか */
export async function eventJobStillDue(
  db: D1Database,
  job: { user_id: string; ref_id: string | null; fire_at: number },
): Promise<boolean> {
  const [eventId, key] = (job.ref_id ?? '').split(':')
  if (!eventId) return false
  const due = await dueReminders(db, job.fire_at, job.fire_at + 1, {
    userId: job.user_id,
    eventId,
  })
  return due.some((d) => String(d.occurrenceKey) === key)
}
