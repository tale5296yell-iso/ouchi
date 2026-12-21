import { hashToken } from '../lib/crypto'

/** 版や元の回の情報を家族に返さず、表示後の予定変更を検知する。認可には使わない。 */
export function shoppingToken(pepper: string, eventId: string, version: number) {
  return hashToken(pepper, JSON.stringify(['event-shopping-v1', eventId, version]))
}
