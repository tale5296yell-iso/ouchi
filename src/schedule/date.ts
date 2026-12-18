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

/** 日付の入力欄の値（YYYY-MM-DD、日本時間） */
export function dateInput(t: number): string {
  const { y, m, d } = ymdOf(t)
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** 時刻の入力欄の値（HH:MM、日本時間） */
export function timeInput(t: number): string {
  return hhmm(t).padStart(5, '0')
}

export function parseDate(v: string): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (!m) return null
  const day = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
  return sameYmd(ymdOf(startOfDay(day)), day) ? day : null
}

/** 日付と時刻の入力欄から、日本時間の時刻を作る。読めなければ null */
export function fromInputs(date: string, time: string): number | null {
  const day = parseDate(date)
  const m = /^(\d{2}):(\d{2})$/.exec(time)
  if (!day || !m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return startOfDay(day) + h * 3600 + min * 60
}

/** 予定・予約の両端は別日なら月日も書く。当日末だけは 24:00 とする。 */
export function agendaClock(t: number, start: number) {
  if (t === start + DAY) return '24:00'
  if (t >= start && t < start + DAY) return hhmm(t)
  const { m, d } = ymdOf(t)
  return `${m}/${d} ${hhmm(t)}`
}

/** 車の予約は終了時刻を含まない。深夜0時に終わる場合は最終利用日の24時と書く。 */
export function carTimeLabel(startAt: number, endAt: number): string {
  const first = ymdOf(startAt)
  const last = ymdOf(endAt - 1)
  const from = hhmm(startAt)
  const to = agendaClock(endAt, startOfDay(last))
  return sameYmd(first, last)
    ? `${from} – ${to}`
    : `${first.m}/${first.d} ${from} – ${last.m}/${last.d} ${to}`
}
