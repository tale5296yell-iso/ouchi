/*
 * 予定を、見る人に合わせて削る（architecture.md の 4.1・4.2）。
 * 家族向けの応答は、必ずこの関数の結果だけから作る。events の行をそのまま JSON にしない。
 *
 * | 共有範囲         | 本人   | ほかの家族                                   |
 * | private（非公開）| すべて | 出さない（存在も）                           |
 * | busy（時間帯のみ）| すべて | 時間と「予定あり」だけ。登録者・対象の家族も出さない（決定 12-A） |
 * | full（内容まで） | すべて | 件名・日時・登録者・対象の家族・カテゴリ・場所・メモ |
 */

export type Visibility = 'private' | 'busy' | 'full'

/** DB から読んだ予定（対象の家族と、登録者のプロフィールを付けた物） */
export type EventRecord = {
  id: string
  ownerUserId: string
  ownerMemberId: string | null
  visibility: Visibility
  title: string
  location: string | null
  memo: string | null
  category: string | null
  allDay: boolean
  startAt: number
  endAt: number
  version: number
  memberIds: string[]
  /** 紐づく確定の車の予約（本人の応答にだけ出す） */
  car: EventCar | null
  /** 繰り返しの規則（本人の応答にだけ出す） */
  rrule: string | null
  /** 繰り返しの回の識別子（元の回の始まりの時刻）。本人の応答にだけ出す（動かした回の元の時刻を漏らさない） */
  occurrenceKey: number | null
  /** 繰り返しの車の前後（分）。本人の応答にだけ出す */
  carRule: { beforeMin: number; afterMin: number } | null
  /** この回だけ車なし。本人の応答にだけ出す */
  carOff: boolean
}

export type EventCar = { id: string; startAt: number; endAt: number; version: number }

/** 本人が見る形：すべての項目と、編集に使う版 */
export type OwnEventView = {
  id: string
  mine: true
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
  version: number
  car: EventCar | null
  rrule: string | null
  occurrenceKey: number | null
  carRule: { beforeMin: number; afterMin: number } | null
  carOff: boolean
}

/**
 * 家族が見る「内容まで共有」の形（版は持たない。編集できるのは本人だけ）。
 * 車の予約との対応も出さない（車の予約は、車の一覧で時間と予約者だけを見せる。4.1）
 */
export type SharedEventView = Omit<
  OwnEventView,
  'mine' | 'version' | 'visibility' | 'car' | 'rrule' | 'occurrenceKey' | 'carRule' | 'carOff'
> & {
  mine: false
  visibility: 'full'
}

/** 家族が見る「時間帯のみ共有」の形：時間と「予定あり」だけ */
export type BusyEventView = {
  id: string
  mine: false
  visibility: 'busy'
  allDay: boolean
  startAt: number
  endAt: number
}

export type EventView = OwnEventView | SharedEventView | BusyEventView

export function projectEventFor(viewerUserId: string, e: EventRecord): EventView | null {
  const common = {
    id: e.id,
    allDay: e.allDay,
    startAt: e.startAt,
    endAt: e.endAt,
  }
  if (e.ownerUserId === viewerUserId) {
    return {
      ...common,
      mine: true,
      visibility: e.visibility,
      title: e.title,
      location: e.location,
      memo: e.memo,
      category: e.category,
      ownerMemberId: e.ownerMemberId,
      memberIds: [...e.memberIds],
      version: e.version,
      car: e.car ? { ...e.car } : null,
      rrule: e.rrule,
      occurrenceKey: e.occurrenceKey,
      carRule: e.carRule ? { ...e.carRule } : null,
      carOff: e.carOff,
    }
  }
  switch (e.visibility) {
    case 'private':
      return null
    case 'busy':
      return { ...common, mine: false, visibility: 'busy' }
    case 'full':
      return {
        ...common,
        mine: false,
        visibility: 'full',
        title: e.title,
        location: e.location,
        memo: e.memo,
        category: e.category,
        ownerMemberId: e.ownerMemberId,
        memberIds: [...e.memberIds],
      }
    default:
      // 知らない値が来たら、出さない側に倒す
      return null
  }
}
