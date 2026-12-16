/* 時刻の確かめ（UNIX 時刻の秒。architecture.md の 3.0） */

export const DAY = 24 * 60 * 60
const JST = 9 * 60 * 60
/** 2000-01-01〜2100-01-01 の外の時刻は断る */
const MIN_AT = 946_684_800
const MAX_AT = 4_102_444_800
/** 1つの予定の長さと、一覧で読む期間の上限 */
export const MAX_LENGTH = 366 * DAY
export const MAX_RANGE = 100 * DAY

/** 分の単位にそろった時刻（秒は0）。それ以外は null */
export function minuteAt(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v % 60 === 0 && v >= MIN_AT && v <= MAX_AT
    ? v
    : null
}

/** 日本時間の0時か */
export function isJstMidnight(t: number): boolean {
  return (t + JST) % DAY === 0
}
