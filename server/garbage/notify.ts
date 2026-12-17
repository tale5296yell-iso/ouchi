import { KINDS, secOfTime } from '../notify/kinds'
import {
  addDays,
  type GarbageException,
  type GarbageRule,
  garbageOn,
  jstDate,
  jstMidnight,
  parseList,
} from './days'

/*
 * ゴミ出しの通知（4-2）。前夜（garbage_evening：明日のゴミ）と朝（garbage_morning：今日のゴミ）。
 * 時刻は人ごとの設定（行が無ければ既定の時刻でオン）。その日に出すゴミが無ければ送らない。
 * 前の晩の通知は、明日の準備の夜の通知をオンにしている人には送らない（そちらにまとめる。決定 4-A）。
 */

export type GarbageDue = {
  userId: string
  kind: 'garbage_evening' | 'garbage_morning'
  /** 出す日 */
  target: string
  fireAt: number
}

export type RuleRow = {
  id: string
  family_id: string
  name: string
  weekdays: string
  weeks: string | null
}

export function toRule(r: RuleRow): GarbageRule {
  return {
    id: r.id,
    name: r.name,
    weekdays: parseList(r.weekdays, 0, 6) ?? [],
    weeks: parseList(r.weeks, 1, 5),
  }
}

/** 家族ごとの決まりと例外 */
export async function readFamilyGarbage(db: D1Database, familyIds?: string[]) {
  const where = familyIds ? `AND family_id IN (${familyIds.map(() => '?').join(',')})` : ''
  const rules = await db
    .prepare(
      `SELECT id, family_id, name, weekdays, weeks FROM garbage_rules
        WHERE deleted_at IS NULL ${where} ORDER BY created_at, id`,
    )
    .bind(...(familyIds ?? []))
    .all<RuleRow>()
  const ids = rules.results.map((r) => r.id)
  const xs =
    ids.length === 0
      ? []
      : (
          await db
            .prepare(
              `SELECT id, rule_id AS ruleId, date, action, moved_to AS movedTo
                 FROM garbage_exceptions WHERE rule_id IN (${ids.map(() => '?').join(',')})`,
            )
            .bind(...ids)
            .all<GarbageException>()
        ).results
  const byFamily = new Map<string, { rules: GarbageRule[]; xs: GarbageException[] }>()
  for (const r of rules.results) {
    const f = byFamily.get(r.family_id) ?? { rules: [], xs: [] }
    f.rules.push(toRule(r))
    f.xs.push(...xs.filter((x) => x.ruleId === r.id))
    byFamily.set(r.family_id, f)
  }
  return byFamily
}

/** 送る時刻が [from, to) に入るゴミの通知。userId で1人に絞れる（送る直前の読み直し） */
export async function garbageDue(
  db: D1Database,
  from: number,
  to: number,
  userId?: string,
): Promise<GarbageDue[]> {
  const members = await db
    .prepare(
      `SELECT m.user_id AS userId, m.family_id AS familyId FROM members m
        WHERE m.user_id IS NOT NULL AND m.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM garbage_rules g WHERE g.family_id = m.family_id AND g.deleted_at IS NULL)
          ${userId ? 'AND m.user_id = ?' : ''}`,
    )
    .bind(...(userId ? [userId] : []))
    .all<{ userId: string; familyId: string }>()
  if (members.results.length === 0) return []
  const garbage = await readFamilyGarbage(db, [...new Set(members.results.map((m) => m.familyId))])
  const settings = await db
    .prepare(
      `SELECT user_id AS userId, kind, enabled, time FROM notification_settings
        WHERE kind IN ('garbage_evening', 'garbage_morning', 'prep_evening') ${userId ? 'AND user_id = ?' : ''}`,
    )
    .bind(...(userId ? [userId] : []))
    .all<{ userId: string; kind: string; enabled: number; time: string | null }>()

  // 送る日の候補（範囲にかかる日本時間の日付）
  const days: string[] = []
  for (let d = jstDate(from); d <= jstDate(to - 1); d = addDays(d, 1)) days.push(d)

  const out: GarbageDue[] = []
  for (const m of members.results) {
    const g = garbage.get(m.familyId)
    if (!g) continue
    for (const kind of ['garbage_evening', 'garbage_morning'] as const) {
      const s = settings.results.find((x) => x.userId === m.userId && x.kind === kind)
      if (s && s.enabled !== 1) continue
      // 明日の準備の夜の通知をオンにしている人には、前の晩のゴミの通知をまとめて送らない（決定 4-A）
      const prepOn =
        settings.results.find((x) => x.userId === m.userId && x.kind === 'prep_evening')
          ?.enabled !== 0
      if (kind === 'garbage_evening' && prepOn) continue
      const time = s?.time ?? KINDS[kind]?.time ?? '00:00'
      for (const day of days) {
        const fireAt = jstMidnight(day) + secOfTime(time)
        if (fireAt < from || fireAt >= to) continue
        const target = kind === 'garbage_evening' ? addDays(day, 1) : day
        if (garbageOn(g.rules, g.xs, target).length === 0) continue
        out.push({ userId: m.userId, kind, target, fireAt })
      }
    }
  }
  return out
}

/** Cron（毎分）：これから2分のうちに送る物と、5分前までに送り損ねた物を送信箱に入れる */
export async function planGarbage(db: D1Database, now: number): Promise<number> {
  const due = await garbageDue(db, now - 300, now + 120)
  if (due.length === 0) return 0
  const stmt = db.prepare(
    `INSERT INTO notification_jobs (id, user_id, kind, ref_type, ref_id, fire_at, dedupe_key, status, created_at, updated_at)
     VALUES (?, ?, ?, 'garbage', ?, ?, ?, 'pending', ?, ?)
     ON CONFLICT(dedupe_key) DO NOTHING`,
  )
  const r = await db.batch(
    due.map((d) =>
      stmt.bind(
        crypto.randomUUID(),
        d.userId,
        d.kind,
        d.target,
        d.fireAt,
        `${d.kind}:${d.userId}:${d.target}:${d.fireAt}`,
        now,
        now,
      ),
    ),
  )
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0)
}

/** 送る直前の読み直し：同じ人・同じ種類・同じ日・同じ時刻の通知が、今もあるか */
export async function garbageJobStillDue(
  db: D1Database,
  job: { user_id: string; kind: string; ref_id: string | null; fire_at: number },
): Promise<boolean> {
  const due = await garbageDue(db, job.fire_at, job.fire_at + 1, job.user_id)
  return due.some((d) => d.kind === job.kind && d.target === job.ref_id)
}
