import { addDays, garbageOn, jstDate, jstMidnight } from '../garbage/days'
import { readFamilyGarbage } from '../garbage/notify'
import { KINDS, secOfTime } from '../notify/kinds'

/*
 * 明日の準備の夜の通知（4-5）。家族の全員へ、毎晩、人ごとの時刻（既定 21:00）に送る。
 * ゴミの前の晩の通知は、これをオンにしている人にはまとめて送らない（決定 4-A。朝のゴミの通知は送る）。
 */

export type PrepDue = { userId: string; target: string; fireAt: number }

export async function prepDue(
  db: D1Database,
  from: number,
  to: number,
  userId?: string,
): Promise<PrepDue[]> {
  const rows = await db
    .prepare(
      `SELECT m.user_id AS userId, s.enabled, s.time FROM members m
         LEFT JOIN notification_settings s ON s.user_id = m.user_id AND s.kind = 'prep_evening'
        WHERE m.user_id IS NOT NULL AND m.deleted_at IS NULL ${userId ? 'AND m.user_id = ?' : ''}`,
    )
    .bind(...(userId ? [userId] : []))
    .all<{ userId: string; enabled: number | null; time: string | null }>()
  const days: string[] = []
  for (let d = jstDate(from); d <= jstDate(to - 1); d = addDays(d, 1)) days.push(d)
  const out: PrepDue[] = []
  for (const r of rows.results) {
    if (r.enabled === 0) continue
    const time = r.time ?? KINDS.prep_evening?.time ?? '21:00'
    for (const day of days) {
      const fireAt = jstMidnight(day) + secOfTime(time)
      if (fireAt >= from && fireAt < to)
        out.push({ userId: r.userId, target: addDays(day, 1), fireAt })
    }
  }
  return out
}

export async function planPrep(db: D1Database, now: number): Promise<number> {
  const due = await prepDue(db, now - 300, now + 120)
  if (due.length === 0) return 0
  const stmt = db.prepare(
    `INSERT INTO notification_jobs (id, user_id, kind, ref_type, ref_id, fire_at, dedupe_key, status, created_at, updated_at)
     VALUES (?, ?, 'prep_evening', 'prep', ?, ?, ?, 'pending', ?, ?)
     ON CONFLICT(dedupe_key) DO NOTHING`,
  )
  const r = await db.batch(
    due.map((d) =>
      stmt.bind(
        crypto.randomUUID(),
        d.userId,
        d.target,
        d.fireAt,
        `prep_evening:${d.userId}:${d.target}:${d.fireAt}`,
        now,
        now,
      ),
    ),
  )
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0)
}

export async function prepJobStillDue(
  db: D1Database,
  job: { user_id: string; ref_id: string | null; fire_at: number },
): Promise<boolean> {
  const due = await prepDue(db, job.fire_at, job.fire_at + 1, job.user_id)
  return due.some((d) => d.target === job.ref_id)
}

/** 明日の準備の通知の文。明日がゴミの日なら、そう書く（ゴミの前の晩の通知をまとめたため） */
export async function prepMessage(db: D1Database, userId: string, target: string | null) {
  const body = '明日の準備を確認してください'
  if (!target) return body
  const m = await db
    .prepare('SELECT family_id AS f FROM members WHERE user_id = ? AND deleted_at IS NULL')
    .bind(userId)
    .first<{ f: string }>()
  const g = m ? (await readFamilyGarbage(db, [m.f])).get(m.f) : undefined
  return g && garbageOn(g.rules, g.xs, target).length > 0 ? `${body}（明日はゴミの日です）` : body
}
