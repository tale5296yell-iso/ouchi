/*
 * 日本時間の日付の計算。時刻は UNIX 時刻の秒（サーバーと同じ）。
 * 日本には夏時間が無いので、9時間ずらして UTC の関数で日付を扱う。
 */
const JST = 9 * 60 * 60
export const DAY = 24 * 60 * 60

/** 日本時間の日付（月は 1〜12） */
export type Ymd = { y: number; m: number; d: number }

/** 日本時間のその日の0時の時刻 */
export function startOfDay({ y, m, d }: Ymd): number {
  return Date.UTC(y, m - 1, d) / 1000 - JST
}

export function ymdOf(t: number): Ymd {
  const dt = new Date((t + JST) * 1000)
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }
}

export function sameYmd(a: Ymd, b: Ymd): boolean {
  return a.y === b.y && a.m === b.m && a.d === b.d
}

/** 0 が日曜 */
export function weekdayOf(day: Ymd): number {
  return new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay()
}

export const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const

export function addMonths(y: number, m: number, n: number): { y: number; m: number } {
  const i = y * 12 + (m - 1) + n
  return { y: Math.floor(i / 12), m: (i % 12) + 1 }
}

/**
 * 月の表に並べる日（日曜始まり、前後の月の日は null で埋める）と、
 * その表の期間 [from, to)（API で読む期間。その月の1日〜翌月1日）
 */
export function monthGrid(y: number, m: number) {
  const first = { y, m, d: 1 }
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells: (Ymd | null)[] = Array.from({ length: weekdayOf(first) }, () => null)
  for (let d = 1; d <= days; d++) cells.push({ y, m, d })
  while (cells.length % 7 !== 0) cells.push(null)
  const next = addMonths(y, m, 1)
  return { cells, from: startOfDay(first), to: startOfDay({ ...next, d: 1 }) }
}

/** 区間 [startAt, endAt) が、その日にかかるか */
export function overlapsDay(e: { startAt: number; endAt: number }, day: Ymd): boolean {
  const s = startOfDay(day)
  return e.startAt < s + DAY && e.endAt > s
}

export function hhmm(t: number): string {
  const dt = new Date((t + JST) * 1000)
  return `${dt.getUTCHours()}:${String(dt.getUTCMinutes()).padStart(2, '0')}`
}

/** その日の一覧に出す時間の文。日をまたぐ予定は、その日の中の部分だけを書く */
export function timeLabel(e: { startAt: number; endAt: number; allDay: boolean }, day: Ymd) {
  if (e.allDay) return '終日'
  const s = startOfDay(day)
  const md = (t: number) => `${ymdOf(t).m}/${ymdOf(t).d} `
  const from = e.startAt < s ? md(e.startAt) + hhmm(e.startAt) : hhmm(e.startAt)
  const to = e.endAt > s + DAY ? md(e.endAt) + hhmm(e.endAt) : hhmm(e.endAt)
  return `${from} – ${to}`
}

export function dayLabel(day: Ymd): string {
  return `${day.m}月${day.d}日（${WEEKDAYS[weekdayOf(day)]}）`
}
