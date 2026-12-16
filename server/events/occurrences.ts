import { expand, isOccurrence, parseRule } from './rrule'
import type { EventRecord } from './share'

/* 繰り返しの予定の回の展開（一覧と、繰り返しの車の両方で使う） */

export type Exception = {
  eventId: string
  occurrenceKey: number
  kind: 'cancelled' | 'modified'
  startAt: number | null
  endAt: number | null
  title: string | null
  location: string | null
  memo: string | null
}

/**
 * 繰り返しの予定を、期間 [from, to) の回に展開する（日本時間。server/events/rrule.ts）。
 * 取り消した回は出さず、変えた回は上書きする。期間の外から期間の中へ動かした回も拾う。
 */
export function occurrences(
  rec: EventRecord,
  xs: Exception[],
  from: number,
  to: number,
): EventRecord[] {
  const rule = parseRule(rec.rrule)
  if (!rule) return []
  const duration = rec.endAt - rec.startAt
  const byKey = new Map(xs.map((x) => [x.occurrenceKey, x]))
  // 期間の外の元の回でも、動かした先が期間にかかれば出す（元の回が本当にあるかは確かめる）
  const moved = xs
    .filter((x) => x.kind === 'modified' && x.startAt !== null && x.endAt !== null)
    .filter((x) => (x.startAt as number) < to && (x.endAt as number) > from)
    .map((x) => x.occurrenceKey)
  const keys = new Set(expand(rule, rec.startAt, duration, from, to))
  for (const k of moved) {
    if (!keys.has(k) && isOccurrence(rule, rec.startAt, k)) keys.add(k)
  }
  const out: EventRecord[] = []
  for (const key of keys) {
    const x = byKey.get(key)
    if (x?.kind === 'cancelled') continue
    const startAt = x?.startAt ?? key
    const endAt = x?.endAt ?? key + duration
    if (!(startAt < to && endAt > from)) continue
    out.push({
      ...rec,
      startAt,
      endAt,
      title: x?.title ?? rec.title,
      // 回の値：NULL＝親のまま、''＝この回だけ空にした
      location: x?.location === '' ? null : (x?.location ?? rec.location),
      memo: x?.memo === '' ? null : (x?.memo ?? rec.memo),
      occurrenceKey: key,
    })
  }
  return out
}
