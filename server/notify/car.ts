/** 車の予約終了15分前。予定の時刻や公開範囲には依存せず、車を予約した本人だけに知らせる。 */
export const CAR_NOTICE_SEC = 15 * 60

type Job = { user_id: string; ref_id: string | null; fire_at: number }

// 開始前の通知はしない。15分未満の予約、未確定の回、退会・通知オフも対象外。
const eligible = `
  JOIN members m ON m.user_id = r.user_id AND m.family_id = r.family_id
  LEFT JOIN notification_settings s ON s.user_id = r.user_id AND s.kind = 'car_end'
  WHERE r.status = 'active' AND r.end_at - r.start_at >= ${CAR_NOTICE_SEC}
    AND m.deleted_at IS NULL AND m.role != 'child' AND COALESCE(s.enabled, 1) = 1`

export async function planCarReminders(db: D1Database, now: number): Promise<number> {
  // 予定通知と同じく5分前〜2分先の分を拾う。該当する車は必ず2分先を含み、家族内で重ならない。
  // car_active の索引で各家族のその時点の1件だけを探し、毎分の全件走査を避ける。
  const to = now + 120
  const due = await db
    .prepare(
      `SELECT r.id, r.user_id AS userId, r.end_at AS endAt
         FROM families f CROSS JOIN car_reservations r ON r.id = (
           SELECT id FROM car_reservations
            WHERE family_id = f.id AND status = 'active' AND start_at < ?
            ORDER BY start_at DESC LIMIT 1
         )
         ${eligible} AND r.end_at >= ? AND r.end_at < ?`,
    )
    .bind(to, now - 300 + CAR_NOTICE_SEC, to + CAR_NOTICE_SEC)
    .all<{ id: string; userId: string; endAt: number }>()
  if (!due.results.length) return 0
  // 取消判定の直後に返却を元に戻した場合、未送信の分だけ復元する。
  const stmt = db.prepare(
    `INSERT INTO notification_jobs (id, user_id, kind, ref_type, ref_id, fire_at, dedupe_key, status, created_at, updated_at)
     VALUES (?, ?, 'car_end', 'car', ?, ?, ?, 'pending', ?, ?)
     ON CONFLICT(dedupe_key) DO UPDATE SET status = 'pending', updated_at = excluded.updated_at
     WHERE notification_jobs.status = 'cancelled' AND notification_jobs.sent_at IS NULL`,
  )
  const results = await db.batch(
    due.results.map((r) =>
      stmt.bind(
        crypto.randomUUID(),
        r.userId,
        r.id,
        r.endAt - CAR_NOTICE_SEC,
        `car_end:${r.userId}:${r.id}:${r.endAt}`,
        now,
        now,
      ),
    ),
  )
  return results.reduce((n, x) => n + (x.meta.changes ?? 0), 0)
}

/** 送信直前にも本人・設定・終了時刻を確認。返却、延長、取消後の古い通知は送らない。 */
export async function carJobStillDue(db: D1Database, job: Job, now: number): Promise<boolean> {
  const endAt = job.fire_at + CAR_NOTICE_SEC
  if (!job.ref_id || now >= endAt) return false
  const due = await db
    .prepare(
      `SELECT 1 FROM car_reservations r ${eligible}
        AND r.id = ? AND r.user_id = ? AND r.end_at = ?`,
    )
    .bind(job.ref_id, job.user_id, endAt)
    .first()
  return !!due
}

/** URL のフラグメントでアプリに渡す。件名、氏名、予定IDは含めない。 */
export function carMessage(job: Job) {
  return {
    title: 'おうち',
    body: '車の予約がまもなく終了します',
    url: `/#car-end=${encodeURIComponent(job.ref_id ?? '')}&until=${job.fire_at + CAR_NOTICE_SEC}`,
  }
}
