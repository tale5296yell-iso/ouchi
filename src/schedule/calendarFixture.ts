import type { CarView } from './types'

/** 予定タブは同じ応答内の添字でだけ予定と車を結びつける。 */
export function calendarResponse(
  events: unknown[],
  reservations: CarView[] = [],
  pairs: { eventIndex: number; carIndex: number }[] = [],
) {
  return Response.json({
    viewer: { userId: 'u1', memberId: 'm1', familyId: 'f1' },
    events,
    reservations,
    pairs,
  })
}
