/** 日付はすべて YYYY-MM-DD のローカル日付で扱う（タイムゾーンのずれを避ける） */

export function toLocalDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function fromLocalDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(s: string, days: number): string {
  const d = fromLocalDate(s)
  d.setDate(d.getDate() + days)
  return toLocalDate(d)
}

/** その日を含む週の月曜日 */
export function startOfWeek(s: string): string {
  const d = fromLocalDate(s)
  const offset = (d.getDay() + 6) % 7 // 月曜=0
  return addDays(s, -offset)
}

const weekdays = ['日', '月', '火', '水', '木', '金', '土']

/** 例: 11月26日（木） */
export function formatJapaneseDate(s: string): string {
  const d = fromLocalDate(s)
  return `${d.getMonth() + 1}月${d.getDate()}日（${weekdays[d.getDay()]}）`
}

export function today(): string {
  return toLocalDate(new Date())
}

/** 例: { weekday: '木', day: 26 } */
export function dayParts(s: string): { weekday: string; day: number; month: number } {
  const d = fromLocalDate(s)
  return { weekday: weekdays[d.getDay()], day: d.getDate(), month: d.getMonth() + 1 }
}

/** 例: 11月23日〜29日 */
export function formatWeekRange(weekStart: string): string {
  const a = fromLocalDate(weekStart)
  const b = fromLocalDate(addDays(weekStart, 6))
  const end =
    a.getMonth() === b.getMonth() ? `${b.getDate()}日` : `${b.getMonth() + 1}月${b.getDate()}日`
  return `${a.getMonth() + 1}月${a.getDate()}日〜${end}`
}
