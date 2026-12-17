/* ゴミの収集日の計算（日本時間の日付 YYYY-MM-DD で扱う） */

export type GarbageRule = { id: string; name: string; weekdays: number[]; weeks: number[] | null }
export type GarbageException = {
  id: string
  ruleId: string
  date: string
  action: 'skip' | 'move'
  movedTo: string | null
}

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/

/** 正しい日付か（2000〜2099 年） */
export function isYmd(s: unknown): s is string {
  if (typeof s !== 'string') return false
  const m = YMD.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(Date.UTC(y, mo - 1, d))
  return y >= 2000 && y < 2100 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** UNIX 時刻（秒）の日本時間の日付 */
export function jstDate(t: number): string {
  return new Date((t + 9 * 3600) * 1000).toISOString().slice(0, 10)
}

/** その日付の日本時間の0時（UNIX 秒） */
export function jstMidnight(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number]
  return Date.UTC(y, m - 1, d) / 1000 - 9 * 3600
}

/** 決まりだけで見た収集日か（例外は見ない） */
export function ruleMatches(rule: GarbageRule, ymd: string): boolean {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number]
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  if (!rule.weekdays.includes(weekday)) return false
  return rule.weeks === null || rule.weeks.includes(Math.ceil(d / 7))
}

/** その日に出すゴミ（休みを除き、振り替えて来た物を足す） */
export function garbageOn(
  rules: GarbageRule[],
  xs: GarbageException[],
  ymd: string,
): GarbageRule[] {
  return rules.filter((r) => {
    const own = ruleMatches(r, ymd) && !xs.some((x) => x.ruleId === r.id && x.date === ymd)
    const movedIn = xs.some(
      (x) =>
        x.ruleId === r.id && x.action === 'move' && x.movedTo === ymd && ruleMatches(r, x.date),
    )
    return own || movedIn
  })
}

/** 曜日・週の文字列を読む（壊れていれば null） */
export function parseList(s: string | null, min: number, max: number): number[] | null {
  if (s === null || s === '') return null
  const xs = s.split(',').map(Number)
  return xs.every((x) => Number.isInteger(x) && x >= min && x <= max) ? xs : null
}
