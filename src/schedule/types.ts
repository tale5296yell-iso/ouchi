/* 予定の画面の型（サーバーの server/events/share.ts の応答と同じ形） */

export type Visibility = 'private' | 'busy' | 'full'

/** 本人の予定と、家族の「内容まで共有」の予定 */
export type DetailedEvent = {
  id: string
  mine: boolean
  visibility: Visibility
  title: string
  location: string | null
  memo: string | null
  category: string | null
  allDay: boolean
  startAt: number
  endAt: number
  ownerMemberId: string | null
  memberIds: string[]
  /** 本人の予定だけ */
  version?: number
  /** 本人の予定だけ：紐づく確定の車の予約 */
  car?: { id: string; startAt: number; endAt: number; version: number } | null
  /** 本人の予定だけ：繰り返しの規則と、この回の識別子（元の回の始まりの時刻） */
  rrule?: string | null
  occurrenceKey?: number | null
  /** 本人の予定だけ：繰り返しの車の前後（分）と、この回だけ車なしか */
  carRule?: { beforeMin: number; afterMin: number } | null
  carOff?: boolean
}

/** 本人の繰り返しの車で、ほかの予約と重なって確定していない回 */
export type CarConflict = {
  id: string
  startAt: number
  endAt: number
  version: number
  eventId: string
  occurrenceKey: number
  title: string
}

/** 車の予約（家族には時間・定型文・予約者だけ。server/car/share.ts） */
export type CarView = {
  id: string
  mine: boolean
  label: string
  reservedBy: string | null
  startAt: number
  endAt: number
  eventId?: string | null
  version?: number
}

/** 家族の「時間帯のみ共有」の予定：時間と「予定あり」だけ */
export type BusyEvent = {
  id: string
  mine: false
  visibility: 'busy'
  allDay: boolean
  startAt: number
  endAt: number
}

export type EventView = DetailedEvent | BusyEvent

export type Member = {
  id: string
  displayName: string
  color: string
  shortLabel: string
  avatarKey?: string | null
}

export function isDetailed(e: EventView): e is DetailedEvent {
  return 'title' in e
}

export const VISIBILITY_LABELS: Record<Visibility, { label: string; note: string }> = {
  full: { label: '内容まで共有', note: '家族に件名・場所・メモまで見えます' },
  busy: { label: '時間帯のみ共有', note: '家族には時間と「予定あり」だけが見えます' },
  private: { label: '完全非公開', note: '家族には予定があることも見えません' },
}
