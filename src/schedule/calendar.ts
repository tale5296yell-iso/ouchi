import { api } from '@/lib/api'
import { type CarView, type EventView, isDetailed } from './types'

type CalendarResponse = {
  viewer: { userId: string; memberId: string; familyId: string }
  events: EventView[]
  reservations: CarView[]
  shoppingTokens?: { eventId: string; token: string }[]
  pairs: { eventIndex: number; carIndex: number }[]
}

/** 予定と車は同じ応答の中でだけ組にする。別の回や別の要求の番号を使わない。 */
export async function readCalendar(from: number, to: number, preparation = false) {
  const {
    viewer,
    events,
    reservations: cars,
    pairs,
    shoppingTokens = [],
  } = await api<CalendarResponse>(
    `/events?from=${from}&to=${to}&calendar=1${preparation ? '&preparation=1' : ''}`,
  )
  const links = new Map<EventView, CarView>()
  const used = new Set<CarView>()
  for (const { eventIndex, carIndex } of pairs) {
    const event = events[eventIndex]
    const car = cars[carIndex]
    if (
      !event ||
      !isDetailed(event) ||
      !car ||
      links.has(event) ||
      used.has(car) ||
      (!event.mine && event.visibility !== 'full') ||
      event.mine !== car.mine
    ) {
      throw new Error('車の予約を照合できませんでした')
    }
    links.set(event, car)
    used.add(car)
  }
  return {
    viewer,
    events,
    cars,
    links,
    tokens: new Map(shoppingTokens.map((t) => [t.eventId, t.token])),
  }
}
