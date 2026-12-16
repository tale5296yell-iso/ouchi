/*
 * 繰り返し（RFC 5545 の RRULE の一部）の読み取りと、日本時間での展開（PR 2-5a、architecture.md の 3.3）。
 *
 * 扱う範囲（requirements.md の 4.2：毎日・毎週・毎月・隔週・第2土曜日など）：
 *   FREQ=DAILY|WEEKLY|MONTHLY|YEARLY、INTERVAL=1〜99、
 *   BYDAY=MO,WE（毎週の曜日）／BYDAY=2SA・-1FR（毎月の第n曜日・最終曜日）、BYMONTHDAY=1〜31（毎月の日）、
 *   UNTIL=YYYYMMDD（日本時間のその日に始まる回まで）か COUNT=1〜999
 * 外部（Google など）との連携は作らないので、UNTIL は日付だけの独自の形にした。
 *
 * ライブラリを使わず自前で書いた理由：使う範囲が小さく、日本時間（夏時間なし）で曜日・第何週・月の境を
 * 決めることを、テストで1つずつ確かめやすいため（UTC のまま展開すると、第2土曜の朝8時がずれる）。
 */

const JST = 9 * 60 * 60
const DAY = 24 * 60 * 60
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const
/** 1回の展開で見る候補の数の上限（壊れた規則で止まらなくならないように） */
const MAX_STEPS = 50_000

export type Rule = {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'
  interval: number
  /** 毎週の曜日（0 が日曜） */
  weekdays?: number[]
  /** 毎月の第n曜日（n は 1〜5 か -1） */
  nthWeekday?: { n: number; weekday: number }
  /** 毎月の日 */
  monthDay?: number
  /** 日本時間のこの日（YYYYMMDD）に始まる回まで */
  until?: string
  count?: number
}

/** 規則の文字列を読む。扱わない形・壊れた形は null */
export function parseRule(s: unknown): Rule | null {
  if (typeof s !== 'string' || s.length > 200) return null
  const parts = new Map<string, string>()
  for (const p of s.split(';')) {
    const [k, v, ...rest] = p.split('=')
    if (!k || v === undefined || rest.length || parts.has(k)) return null
    parts.set(k, v)
  }
  const freq = parts.get('FREQ')
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null
  const rule: Rule = { freq, interval: 1 }
  for (const [k, v] of parts) {
    switch (k) {
      case 'FREQ':
        break
      case 'INTERVAL': {
        const n = Number(v)
        if (!/^\d{1,2}$/.test(v) || n < 1) return null
        rule.interval = n
        break
      }
      case 'BYDAY': {
        if (freq === 'WEEKLY') {
          const days = v.split(',').map((d) => DAYS.indexOf(d as (typeof DAYS)[number]))
          if (days.some((d) => d < 0) || new Set(days).size !== days.length) return null
          rule.weekdays = days.sort()
        } else if (freq === 'MONTHLY') {
          const m = /^(-1|[1-5])(SU|MO|TU|WE|TH|FR|SA)$/.exec(v)
          if (!m) return null
          rule.nthWeekday = {
            n: Number(m[1]),
            weekday: DAYS.indexOf(m[2] as (typeof DAYS)[number]),
          }
        } else return null
        break
      }
      case 'BYMONTHDAY': {
        const n = Number(v)
        if (freq !== 'MONTHLY' || !/^\d{1,2}$/.test(v) || n < 1 || n > 31) return null
        rule.monthDay = n
        break
      }
      case 'UNTIL':
        if (!/^\d{8}$/.test(v)) return null
        rule.until = v
        break
      case 'COUNT': {
        const n = Number(v)
        if (!/^\d{1,3}$/.test(v) || n < 1) return null
        rule.count = n
        break
      }
      default:
        return null
    }
  }
  if (rule.until && rule.count) return null
  if (rule.nthWeekday && rule.monthDay) return null
  return rule
}

/** 日本時間の暦の日（月は 0 始まり。Date.UTC と同じ） */
type Local = { y: number; m: number; d: number }

function localOf(t: number): Local & { sec: number } {
  const dt = new Date((t + JST) * 1000)
  return {
    y: dt.getUTCFullYear(),
    m: dt.getUTCMonth(),
    d: dt.getUTCDate(),
    sec: dt.getUTCHours() * 3600 + dt.getUTCMinutes() * 60 + dt.getUTCSeconds(),
  }
}

/** 日本時間のその日の0時（範囲の外の日は Date.UTC が繰り上げる） */
function dayStart(l: Local): number {
  return Date.UTC(l.y, l.m, l.d) / 1000 - JST
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
}

function weekdayOf(l: Local): number {
  return new Date(Date.UTC(l.y, l.m, l.d)).getUTCDay()
}

/** その月の第n曜日（-1 は最終）。無ければ null */
function nthWeekdayOf(y: number, m: number, n: number, weekday: number): number | null {
  if (n > 0) {
    const first = weekdayOf({ y, m, d: 1 })
    const d = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7
    return d <= daysInMonth(y, m) ? d : null
  }
  const last = daysInMonth(y, m)
  return last - ((weekdayOf({ y, m, d: last }) - weekday + 7) % 7)
}

function untilLimit(rule: Rule): number | null {
  if (!rule.until) return null
  const y = Number(rule.until.slice(0, 4))
  const m = Number(rule.until.slice(4, 6)) - 1
  const d = Number(rule.until.slice(6, 8))
  // その日の終わり（次の日の0時）より前に始まる回まで
  return dayStart({ y, m, d }) + DAY
}

/**
 * 回の始まりの時刻を、日本時間で順に作る。dtstart が最初の回。
 * yield した値が increasing であることを保証する。
 */
function* starts(rule: Rule, dtstart: number): Generator<number> {
  const base = localOf(dtstart)
  const at = (l: Local) => dayStart(l) + base.sec
  let steps = 0
  if (rule.freq === 'DAILY') {
    for (let i = 0; steps++ < MAX_STEPS; i += rule.interval) {
      yield at({ y: base.y, m: base.m, d: base.d + i })
    }
  } else if (rule.freq === 'WEEKLY') {
    const days = rule.weekdays ?? [weekdayOf(base)]
    // 週は月曜始まり（RFC 5545 の WKST の既定）。dtstart の週から interval 週ごと
    const mondayOffset = (weekdayOf(base) + 6) % 7
    for (let w = 0; steps++ < MAX_STEPS; w += rule.interval) {
      const monday = base.d - mondayOffset + w * 7
      for (const wd of [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))) {
        const t = at({ y: base.y, m: base.m, d: monday + ((wd + 6) % 7) })
        if (t >= dtstart) yield t
      }
    }
  } else if (rule.freq === 'MONTHLY') {
    for (let i = 0; steps++ < MAX_STEPS; i += rule.interval) {
      const y = base.y + Math.floor((base.m + i) / 12)
      const m = (base.m + i) % 12
      const d = rule.nthWeekday
        ? nthWeekdayOf(y, m, rule.nthWeekday.n, rule.nthWeekday.weekday)
        : (rule.monthDay ?? base.d)
      // その月に無い日（31日・第5曜日）は飛ばす（RFC 5545 と同じ）
      if (d === null || d > daysInMonth(y, m)) continue
      const t = at({ y, m, d })
      if (t >= dtstart) yield t
    }
  } else {
    for (let i = 0; steps++ < MAX_STEPS; i += rule.interval) {
      const y = base.y + i
      if (base.d > daysInMonth(y, base.m)) continue // 2月29日は、うるう年だけ
      yield at({ y, m: base.m, d: base.d })
    }
  }
}

/**
 * 期間 [from, to) に重なる回の始まりの時刻（＝回の識別子 occurrence_key）。
 * duration は1回の長さ（秒）。
 */
export function expand(
  rule: Rule,
  dtstart: number,
  duration: number,
  from: number,
  to: number,
): number[] {
  const limit = untilLimit(rule)
  const out: number[] = []
  let n = 0
  for (const s of starts(rule, dtstart)) {
    n++
    if (rule.count !== undefined && n > rule.count) break
    if (limit !== null && s >= limit) break
    if (s >= to) break
    if (s + duration > from) out.push(s)
  }
  return out
}

/** この時刻が、規則の回の始まりか（例外を書くときに確かめる） */
export function isOccurrence(rule: Rule, dtstart: number, key: number): boolean {
  return expand(rule, dtstart, 1, key, key + 1).includes(key)
}

/** 最後の回の終わり（終わりの無い規則は null）。SQL で範囲を絞るための写し（rrule_until） */
export function lastEnd(rule: Rule, dtstart: number, duration: number): number | null {
  const limit = untilLimit(rule)
  if (limit !== null) return limit + duration
  if (rule.count === undefined) return null
  let last = dtstart
  let n = 0
  for (const s of starts(rule, dtstart)) {
    if (++n > rule.count) break
    last = s
  }
  return last + duration
}

/** 規則の文字列の終わり（UNTIL・COUNT）を取り替える。until は YYYYMMDD、count は回数（どちらも無ければ終わり無し） */
export function withEnd(rule: string, end: { until?: string; count?: number }): string {
  const body = rule
    .split(';')
    .filter((p) => !p.startsWith('UNTIL=') && !p.startsWith('COUNT='))
    .join(';')
  if (end.until) return `${body};UNTIL=${end.until}`
  if (end.count) return `${body};COUNT=${end.count}`
  return body
}

/** 日本時間の日付（YYYYMMDD） */
export function jstYmd(t: number): string {
  const dt = new Date((t + JST) * 1000)
  return `${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(2, '0')}`
}

/** key より前に始まる回の数 */
export function countBefore(rule: Rule, dtstart: number, key: number): number {
  let n = 0
  for (const s of starts(rule, dtstart)) {
    if (s >= key) break
    if (rule.count !== undefined && n >= rule.count) break
    n++
  }
  return n
}
