export type GarbageRule = { id: string; name: string; weekdays: number[]; weeks: number[] | null }
export type GarbageException = {
  id: string
  ruleId: string
  date: string
  action: 'skip' | 'move'
  movedTo: string | null
}
export type GarbageDay = { date: string; names: string[] }
export type GarbageData = {
  rules: GarbageRule[]
  exceptions: GarbageException[]
  days: GarbageDay[]
  canEdit: boolean
}

export const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const

/** 「毎週 月・木」「第2・第4 水」 */
export function ruleLabel(r: Pick<GarbageRule, 'weekdays' | 'weeks'>): string {
  const days = r.weekdays.map((d) => WEEKDAYS[d]).join('・')
  return r.weeks === null ? `毎週 ${days}` : `${r.weeks.map((w) => `第${w}`).join('・')} ${days}`
}

/** 「1月11日（月）」 */
export function dateLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number]
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return `${m}月${d}日（${WEEKDAYS[w]}）`
}

/** 日本時間の今日（YYYY-MM-DD） */
export function todayYmd(now = Date.now()): string {
  return new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10)
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
