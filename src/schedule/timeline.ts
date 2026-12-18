import { inFamilyOrder } from '@/family/memberOrder'
import { overlapsDay, type Ymd } from './date'
import { type CarView, type EventView, isDetailed, type Member } from './types'

/** 月・週・明細の家族色を統一する。時間帯だけの予定は予約者などから推測しない。 */
export function eventMembers(event: EventView, members: Map<string, Member>): Member[] {
  if (!isDetailed(event)) return []
  const targets = inFamilyOrder(members.values(), event.memberIds)
  const owner = event.ownerMemberId && members.get(event.ownerMemberId)
  return targets.length || !owner ? targets : [owner]
}

type Entry = { kind: 'event'; item: EventView; car?: CarView } | { kind: 'car'; item: CarView }

/** 終日を先頭に、その後は開始順。同時刻でも予約と予定の関係は推定しない。 */
export function dayTimeline(
  day: Ymd,
  events: EventView[],
  cars: CarView[],
  links?: ReadonlyMap<EventView, CarView>,
): Entry[] {
  const entries: Entry[] = []
  const standalone = new Set(cars.filter((r) => overlapsDay(r, day)))
  for (const item of events) {
    if (!overlapsDay(item, day)) continue
    // 同じ応答の組だけをまとめる。日をまたいで予約だけになる日は単独行を残す。
    const car =
      isDetailed(item) && (item.mine || item.visibility === 'full') ? links?.get(item) : undefined
    if (car && standalone.delete(car)) entries.push({ kind: 'event', item, car })
    else entries.push({ kind: 'event', item })
  }
  for (const item of standalone) entries.push({ kind: 'car', item })
  const allDay = (e: Entry) => e.kind === 'event' && e.item.allDay
  return entries.sort(
    (a, b) => Number(allDay(b)) - Number(allDay(a)) || a.item.startAt - b.item.startAt,
  )
}
