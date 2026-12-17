import { hhmm } from '@/schedule/date'

/*
 * ホームの主役と補足カードを選ぶ（段階U2 の U2-1。docs/plans/home-u2.md の 4章）。純粋な関数。
 * 優先順：1a 車の重なり → 1b アレルギー → 2 予約中 → 3 次の予約まで60分以内 → 6 通常時。
 * （4 夜の持ち物は U2-2、5 次の予定は U2-3 で足す）
 * 車の文は予約の話にとどめ、出発・送迎・返却・車の所在は推測しない（「送迎」「出発」「返却」は使わない）。
 * 取得中・失敗のときは「空いています」と言わない（7章）。
 */

export type HeroCar = {
  id: string
  mine: boolean
  reservedBy: string | null
  startAt: number
  endAt: number
}

export type HeroCarState =
  | { kind: 'ok'; list: HeroCar[] }
  | { kind: 'checking'; current: HeroCar | undefined }
  | { kind: 'error'; current: HeroCar | undefined; lastAt: number | null }

export type HeroInput = {
  now: number
  car: HeroCarState
  /** 本人に、確定していない車の重なりがある件数（取れなかったら null） */
  conflicts: number | null
  /** 今日のこんだてにアレルギーの料理がある */
  allergy: boolean
  /** 家族の人の名前（予約者の表示用） */
  nameOf: (memberId: string | null) => string
}

/** 主役の文。1行目に before、2行目に lead big after（大きな数字の行。折り返さない） */
export type Hero = {
  kind: '1a' | '1b' | '2' | '3' | '6' | 'checking' | 'error'
  before: string
  /** 大きな数字の前の短い言葉（「あと」など） */
  lead?: string
  big?: string
  after?: string
  /** 主役の下の小さな1行 */
  note?: string
  /** 補足カード（事実があるときだけ） */
  support?: { label: string; value: string }
  /** 背景の家の絵：予約中なら away */
  away: boolean
  /** 主役の文の言い方を変えるための印（警告は目立たせる） */
  tone: 'normal' | 'warn'
}

export const SOON_SEC = 60 * 60

const range = (r: HeroCar) => `${hhmm(r.startAt)}–${hhmm(r.endAt)}`

export function pickHero(input: HeroInput): Hero {
  const { now, car, nameOf } = input
  const list = car.kind === 'ok' ? car.list : []
  const current =
    car.kind === 'ok' ? list.find((r) => r.startAt <= now && now < r.endAt) : car.current
  const future = list.filter((r) => r.startAt > now).sort((a, b) => a.startAt - b.startAt)
  const next = future[0]
  const away = Boolean(current)
  const who = (r: HeroCar) => (r.mine ? '自分' : nameOf(r.reservedBy) || '家族')
  const nextFact = (r: HeroCar | undefined) =>
    r ? { label: '次の車の予約', value: `${range(r)}　${who(r)}` } : undefined

  // 1a 車の重なり（本人の物）
  if (input.conflicts && input.conflicts > 0) {
    return {
      kind: '1a',
      before: '車の予約の重なり',
      big: String(input.conflicts),
      after: '件',
      note: '予定のタブで、回ごとに決めてください',
      away,
      tone: 'warn',
    }
  }
  // 1b アレルギー
  if (input.allergy) {
    return {
      kind: '1b',
      before: 'アレルギーに注意の料理があります',
      note: '今日のこんだてを確かめてください',
      away,
      tone: 'warn',
    }
  }
  // 2 予約中（取得中・失敗でも、10分以内の控えの「今の予約」は出してよい）
  if (current) {
    const following = future.find((r) => r.startAt === current.endAt)
    const support =
      car.kind !== 'ok'
        ? undefined
        : following
          ? { label: `${hhmm(following.startAt)} から次の予約`, value: who(following) }
          : next
            ? nextFact(next)
            : { label: 'このあと', value: '今日の予約はありません' }
    return {
      kind: '2',
      before: current.mine ? '予約は' : `${who(current)}の車の予約は`,
      big: hhmm(current.endAt),
      after: 'まで',
      support,
      note: car.kind === 'ok' ? undefined : '最新の予約を確かめています',
      away,
      tone: 'normal',
    }
  }
  if (car.kind === 'checking') {
    return { kind: 'checking', before: '車の状況を確かめています', away, tone: 'normal' }
  }
  if (car.kind === 'error') {
    return {
      kind: 'error',
      before: '車の状況を確かめられません',
      note: car.lastAt ? `最後の確認 ${hhmm(Math.floor(car.lastAt / 1000))}` : undefined,
      away,
      tone: 'normal',
    }
  }
  // 3 次の予約まで60分以内
  if (next && next.startAt - now <= SOON_SEC) {
    const min = Math.max(1, Math.ceil((next.startAt - now) / 60))
    return {
      kind: '3',
      before: `${next.mine ? '自分' : who(next)}の車の予約まで`,
      lead: 'あと',
      big: String(min),
      after: '分',
      support: nextFact(next),
      away,
      tone: 'normal',
    }
  }
  // 6 通常時
  if (next) {
    return { kind: '6', before: '車は空いています', support: nextFact(next), away, tone: 'normal' }
  }
  return {
    kind: '6',
    before: list.length > 0 ? 'このあと車の予約はありません' : '今日は車の予約はありません',
    away,
    tone: 'normal',
  }
}
