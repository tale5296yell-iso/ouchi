/*
 * 車の予約を、見る人に合わせて削る（architecture.md の 4.1、決定 6-B）。
 * 家族には、時間と「車の予約あり」と予約者だけ。紐づく予定の ID・回・中身は出さない
 * （occurrence_key は予定の始まりの時刻なので、予約の枠とは別の時刻を漏らす）。
 * ふだんの一覧と、重複のとき（409）の応答で同じ形にする。
 */

export type CarRecord = {
  id: string
  userId: string
  memberId: string | null
  eventId: string | null
  startAt: number
  endAt: number
  version: number
}

export type CarView = {
  id: string
  mine: boolean
  label: '車の予約あり'
  /** 予約した人のプロフィール（決定 6-B：家族にも名前を出す） */
  reservedBy: string | null
  startAt: number
  endAt: number
  /** 本人だけ */
  eventId?: string | null
  version?: number
}

export function projectCarFor(viewerUserId: string, r: CarRecord): CarView {
  const base: CarView = {
    id: r.id,
    mine: r.userId === viewerUserId,
    label: '車の予約あり',
    reservedBy: r.memberId,
    startAt: r.startAt,
    endAt: r.endAt,
  }
  return base.mine ? { ...base, eventId: r.eventId, version: r.version } : base
}
