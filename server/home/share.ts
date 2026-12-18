import { type CarRecord, projectCarFor } from '../car/share'
import type { MemberRef } from '../env'
import { type EventRecord, projectEventFor } from '../events/share'

export type HomeCar = CarRecord & { occurrenceKey: number | null; carOff: number }

/** 一覧では家族にも返る予定 ID を除き、ホームで表示・編集に使う値だけを返す。 */
function homeEvent(userId: string, record: EventRecord) {
  const e = projectEventFor(userId, record)
  if (!e) return null
  const times = { startAt: e.startAt, endAt: e.endAt, allDay: e.allDay }
  if (!e.mine && e.visibility === 'busy') {
    return { ...times, mine: e.mine, visibility: e.visibility }
  }
  return {
    ...times,
    mine: e.mine,
    visibility: e.visibility,
    title: e.title,
    location: e.location,
    memo: e.memo,
    category: e.category,
    ownerMemberId: e.ownerMemberId,
    memberIds: e.memberIds,
    ...(e.mine ? { id: e.id, recurring: e.rrule !== null } : {}),
  }
}

/** 家族の照合と確定枠の抽出は同じ読み取りバッチで済ませ、ここで権限と元の回を確認する。 */
export function carMatcher(userId: string, role: MemberRef['role'], reservations: HomeCar[]) {
  const byOccurrence = new Map<string, number | null>()
  reservations.forEach((row, index) => {
    if (row.eventId !== null && row.occurrenceKey !== null && !row.carOff) {
      const key = `${row.eventId}:${row.occurrenceKey}`
      // 同じ回に複数の予約がある場合は、どの予約とも組にしない。
      byOccurrence.set(key, byOccurrence.has(key) ? null : index)
    }
  })

  const adult = role === 'admin' || role === 'adult'
  return (record: EventRecord) => {
    if (record.ownerUserId !== userId && !(adult && record.visibility === 'full')) return
    // 単発は 0。移動した回は変更前のキーを内部だけで使う。
    const index = byOccurrence.get(`${record.id}:${record.occurrenceKey ?? 0}`)
    if (index != null && reservations[index].userId === record.ownerUserId) return index
  }
}

/** 予約は時刻・ID 順。予定は表示を許された値だけで並べ、応答内の位置で組を伝える。 */
export function homeSchedule(
  userId: string,
  role: MemberRef['role'],
  records: EventRecord[],
  reservations: HomeCar[],
) {
  const match = carMatcher(userId, role, reservations)
  const cars = reservations.map((row) => {
    const { id, mine, label, reservedBy, startAt, endAt } = projectCarFor(userId, row)
    return { id, mine, label, reservedBy, startAt, endAt }
  })
  const entries = records.flatMap((record) => {
    const event = homeEvent(userId, record)
    if (!event) return []
    return [{ event, carIndex: match(record) }]
  })
  entries.sort(
    (a, b) =>
      a.event.startAt - b.event.startAt ||
      a.event.endAt - b.event.endAt ||
      JSON.stringify(a.event).localeCompare(JSON.stringify(b.event)) ||
      (a.carIndex ?? -1) - (b.carIndex ?? -1),
  )
  const pairs = entries.flatMap(({ carIndex }, eventIndex) =>
    carIndex === undefined ? [] : [{ eventIndex, carIndex }],
  )
  return { events: entries.map(({ event }) => event), cars, pairs }
}
