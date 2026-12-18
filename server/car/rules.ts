import { type Exception, occurrences } from '../events/occurrences'
import type { EventRecord } from '../events/share'

/*
 * 繰り返しの予定の車（PR 2-5c、architecture.md の 3.4 の「繰り返しの予定の車」）。
 * - 先の 6か月（決定 2-B）の回だけ car_reservations の行を作る。先は Cron が毎日足す
 * - 回の行は (event_id, occurrence_key) で1つだけ。足すのは「規則の版が読んだときのまま」
 *   「この回だけ車なし（car_exceptions）でない」「取り消した回でない」ときだけ（1文の条件）
 * - 足すときにほかの確定の予約と重なった回は conflict にする（自動で消したり動かしたりしない）。
 *   家族の一覧・409 の判定・ホームには active だけを使う
 */

const DAY = 24 * 60 * 60
/** 行を作る先の期間（決定 2-B：6か月） */
export const HORIZON = 183 * DAY

export type CarRule = {
  eventId: string
  beforeMin: number
  afterMin: number
  ruleVersion: number
  materializedUntil: number
}

export type Booking = { key: number; startAt: number; endAt: number }

type Margins = Pick<CarRule, 'beforeMin' | 'afterMin'>

export function isAllDayCar(series: Pick<EventRecord, 'allDay'>, rule: Margins | null) {
  return !!series.allDay && rule?.beforeMin === 0 && rule.afterMin === 0
}

/** 終日ちょうどの予約は進行中の回も含める。時間指定の予約は従来どおり期間内に始まる回だけ。 */
export function bookings(
  series: EventRecord,
  xs: Exception[],
  rule: Margins,
  from: number,
  to: number,
): Booking[] {
  return occurrences(series, xs, from, to)
    .filter((o) => o.startAt >= from || isAllDayCar(series, rule))
    .map((o) => ({
      key: o.occurrenceKey as number,
      startAt: o.startAt - rule.beforeMin * 60,
      endAt: o.endAt + rule.afterMin * 60,
    }))
    .filter((b) => b.startAt < b.endAt)
}

/**
 * 回の予約の行を足す文。規則の版が ruleVersion のままで、この回だけ車なし・取消でないときだけ足す。
 * 既に行がある回は何もしない（取り消した回が復活しない）。重なれば conflict
 */
type BookingInsert = {
  familyId: string
  userId: string
  eventId: string
  ruleVersion: number
  items: Booking[]
  allDay?: boolean
  now: number
  /** 追加の条件（予定の版など） */
  guard?: { sql: string; args: unknown[] }
}

/**
 * 同じ INSERT の中の行同士は重複判定で見えない。終日の繰り返しで回同士が重なるときだけ、
 * 同じ batch の中で文を分け、先に確定した行を後の文から判定できるようにする。
 */
export function insertBookings(db: D1Database, a: BookingInsert): D1PreparedStatement[] {
  if (!a.items.length) return []
  if (!a.allDay) return [insertGroup(db, a)]
  const groups: Booking[][] = []
  for (const item of a.items.toSorted((a, b) => a.startAt - b.startAt)) {
    const free = groups.find((g) => g[g.length - 1].endAt <= item.startAt)
    if (free) free.push(item)
    else groups.push([item])
  }
  return groups.map((items) => insertGroup(db, { ...a, items }))
}

function insertGroup(db: D1Database, a: BookingInsert): D1PreparedStatement {
  const json = JSON.stringify(
    a.items.map((b) => ({ id: crypto.randomUUID(), k: b.key, s: b.startAt, e: b.endAt })),
  )
  const v = (f: string) => `json_extract(j.value, '$.${f}')`
  return db
    .prepare(
      `INSERT INTO car_reservations (id, family_id, user_id, event_id, occurrence_key, start_at, end_at,
                                     status, created_at, updated_at)
       SELECT ${v('id')}, ?, ?, ?, ${v('k')}, ${v('s')}, ${v('e')},
              CASE WHEN EXISTS (
                SELECT 1 FROM car_reservations o
                 WHERE o.family_id = ? AND o.status = 'active'
                   AND o.start_at < ${v('e')} AND ${v('s')} < o.end_at)
                THEN 'conflict' ELSE 'active' END,
              ?, ?
         FROM json_each(?) j
        WHERE EXISTS (SELECT 1 FROM car_rules r WHERE r.event_id = ? AND r.rule_version = ?)
          AND NOT EXISTS (SELECT 1 FROM car_exceptions x
                           WHERE x.event_id = ? AND x.occurrence_key = ${v('k')})
          AND NOT EXISTS (SELECT 1 FROM event_exceptions x
                           WHERE x.event_id = ? AND x.occurrence_key = ${v('k')} AND x.kind = 'cancelled')
          AND ${a.guard?.sql ?? '1'}
       ON CONFLICT (event_id, occurrence_key) WHERE event_id IS NOT NULL DO NOTHING`,
    )
    .bind(
      a.familyId,
      a.userId,
      a.eventId,
      a.familyId,
      a.now,
      a.now,
      json,
      a.eventId,
      a.ruleVersion,
      a.eventId,
      a.eventId,
      ...(a.guard?.args ?? []),
    )
}

/** 例外（この回だけの変更・取消）を読む */
export async function readExceptions(db: D1Database, eventId: string): Promise<Exception[]> {
  const r = await db
    .prepare(
      `SELECT event_id AS eventId, occurrence_key AS occurrenceKey, kind, start_at AS startAt,
              end_at AS endAt, title, location, memo
         FROM event_exceptions WHERE event_id = ?`,
    )
    .bind(eventId)
    .all<Exception>()
  return r.results
}

/**
 * まだ行を作っていない先の回（materialized_until より先）で、[startAt, endAt) と重なる
 * 繰り返しの車があるか（決定 9-A：繰り返しの規則と重なる単発の予約は確定させない）
 */
export async function blockedByRules(
  db: D1Database,
  familyId: string,
  startAt: number,
  endAt: number,
  excludeEventId = '',
): Promise<boolean> {
  const rules = await db
    .prepare(
      `SELECT r.event_id AS eventId, r.before_min AS beforeMin, r.after_min AS afterMin,
              r.materialized_until AS materializedUntil,
              e.start_at AS startAt, e.end_at AS endAt, e.all_day AS allDay, e.rrule
         FROM car_rules r JOIN events e ON e.id = r.event_id
        WHERE e.family_id = ? AND e.deleted_at IS NULL AND e.rrule IS NOT NULL
          AND r.materialized_until < ? AND r.event_id != ?`,
    )
    .bind(familyId, endAt, excludeEventId)
    .all<{
      eventId: string
      beforeMin: number
      afterMin: number
      materializedUntil: number
      startAt: number
      endAt: number
      allDay: number
      rrule: string
    }>()
  for (const r of rules.results) {
    const series = { ...r, id: r.eventId, occurrenceKey: null } as unknown as EventRecord
    const xs = await readExceptions(db, r.eventId)
    const offs = await db
      .prepare('SELECT occurrence_key AS k FROM car_exceptions WHERE event_id = ?')
      .bind(r.eventId)
      .all<{ k: number }>()
    const off = new Set(offs.results.map((x) => x.k))
    const margin = Math.max(r.beforeMin, r.afterMin, 0) * 60 + 2 * DAY
    const hit = bookings(series, xs, r, startAt - margin, endAt + margin).some(
      (b) =>
        b.startAt >= r.materializedUntil &&
        !off.has(b.key) &&
        b.startAt < endAt &&
        startAt < b.endAt,
    )
    if (hit) return true
  }
  return false
}
