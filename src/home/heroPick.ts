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

/**
 * 主役の文。lines を1行ずつ出し（行の途中で改行させない）、big があれば次の行に lead big after を大きな数字で、
 * 最後に by（予約者）を出す。見本の「車の予約まで／あと 20 分／予約者 ママ」の3段
 */
export type Hero = {
  kind: '1a' | '1b' | '2' | '3' | '6' | 'checking' | 'error'
  lines: string[]
  /** 大きな数字の上に小さく出す日（日付をまたぐ予約の「明日」）。数字の行を短く保ち、家の絵と重ねない */
  day?: string
  /** 大きな数字の前の短い言葉（「あと」など） */
  lead?: string
  big?: string
  after?: string
  /** 予約者（「予約者 ママ」「予約者 自分」） */
  by?: string
  /** 主役の下の小さな1行 */
  /** 文節のかたまり。狭い幅ではかたまりの間でだけ折る */
  note?: string[]
  /** 補足カード（事実があるときだけ） */
  support?: { label: string; value: string }
  /** 背景の家の絵：予約中なら away */
  away: boolean
  /** 主役の文の言い方を変えるための印（警告は目立たせる） */
  tone: 'normal' | 'warn'
}

export const SOON_SEC = 60 * 60

/** 日本時間の日付の番号（日付が変わったかを見る） */
const jstDay = (sec: number) => Math.floor((sec + 9 * 3600) / 86400)

export function pickHero(input: HeroInput): Hero {
  const { now, car, nameOf } = input
  const list = car.kind === 'ok' ? car.list : []
  const current =
    car.kind === 'ok' ? list.find((r) => r.startAt <= now && now < r.endAt) : car.current
  const future = list.filter((r) => r.startAt > now).sort((a, b) => a.startAt - b.startAt)
  const next = future[0]
  const away = Boolean(current)
  const who = (r: HeroCar) => (r.mine ? '自分' : nameOf(r.reservedBy) || '家族')
  /** 今日でない時刻には「明日」を添える（深夜0時をまたぐ予約） */
  const at = (sec: number) =>
    jstDay(sec) === jstDay(now)
      ? hhmm(sec)
      : jstDay(sec) === jstDay(now) + 1
        ? `明日 ${hhmm(sec)}`
        : hhmm(sec)
  const range = (r: HeroCar) => `${at(r.startAt)}–${hhmm(r.endAt)}`
  const nextFact = (r: HeroCar | undefined) =>
    r ? { label: '次の車の予約', value: `${range(r)}　${who(r)}` } : undefined

  // 1a 車の重なり（本人の物）
  if (input.conflicts && input.conflicts > 0) {
    return {
      kind: '1a',
      lines: ['車の予約が', '重なって', 'います'],
      big: String(input.conflicts),
      after: '件',
      note: ['予定のタブで、', '回ごとに', '決めてください'],
      away,
      tone: 'warn',
    }
  }
  // 1b アレルギー
  if (input.allergy) {
    return {
      kind: '1b',
      lines: ['アレルギーに', '注意の料理が', 'あります'],
      note: ['今日のこんだてを', '確かめてください'],
      away,
      tone: 'warn',
    }
  }
  // 2 予約中（取得中・失敗でも、10分以内の控えの「今の予約」は出してよい）
  if (current) {
    // 続けて始まる予約（深夜0時をまたいでも、終わりの時刻と始まりが同じなら続き）
    const following = future.find((r) => r.startAt === current.endAt)
    const support =
      car.kind !== 'ok'
        ? undefined
        : following
          ? { label: '次の予約', value: `${at(following.startAt)}から　${who(following)}` }
          : next
            ? nextFact(next)
            : {
                label: 'この予約のあと',
                value:
                  jstDay(current.endAt) === jstDay(now) ? '今日は次の予約なし' : '次の予約なし',
              }
    return {
      kind: '2',
      lines: ['車の予約は'],
      ...(jstDay(current.endAt) === jstDay(now) + 1 ? { day: '明日' } : {}),
      big: hhmm(current.endAt),
      after: 'まで',
      by: `予約者 ${who(current)}`,
      support,
      note: car.kind === 'ok' ? undefined : ['最新の予約を', '確かめています'],
      away,
      tone: 'normal',
    }
  }
  if (car.kind === 'checking') {
    return { kind: 'checking', lines: ['車の状況を', '確かめて', 'います'], away, tone: 'normal' }
  }
  if (car.kind === 'error') {
    return {
      kind: 'error',
      lines: ['車の状況を', '確かめ', 'られません'],
      note: car.lastAt ? [`最後の確認 ${hhmm(Math.floor(car.lastAt / 1000))}`] : undefined,
      away,
      tone: 'normal',
    }
  }
  // 3 次の予約まで60分以内
  if (next && next.startAt - now <= SOON_SEC) {
    const min = Math.max(1, Math.ceil((next.startAt - now) / 60))
    return {
      kind: '3',
      lines: ['車の予約まで'],
      lead: 'あと',
      big: String(min),
      after: '分',
      by: `予約者 ${who(next)}`,
      support: nextFact(next),
      away,
      tone: 'normal',
    }
  }
  // 6 通常時
  if (next) {
    return {
      kind: '6',
      lines: ['車は', '空いています'],
      support: nextFact(next),
      away,
      tone: 'normal',
    }
  }
  return {
    kind: '6',
    lines: list.some((r) => jstDay(r.startAt) === jstDay(now))
      ? ['このあと', '車の予約は', 'ありません']
      : ['今日は', '車の予約は', 'ありません'],
    away,
    tone: 'normal',
  }
}
