import { addDays, formatJapaneseDate, startOfWeek, toLocalDate } from './date'

describe('date', () => {
  it('ローカル日付で文字列にする', () => {
    expect(toLocalDate(new Date(2026, 10, 26))).toBe('2026-11-26')
  })

  it('月またぎ・年またぎで日を足す', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('週の始まりは月曜日', () => {
    expect(startOfWeek('2026-11-26')).toBe('2026-11-23') // 木曜 → 月曜
    expect(startOfWeek('2026-11-29')).toBe('2026-11-23') // 日曜 → 前の月曜
    expect(startOfWeek('2026-11-23')).toBe('2026-11-23')
  })

  it('日本語の日付表記', () => {
    expect(formatJapaneseDate('2026-11-26')).toBe('11月26日（木）')
  })
})

describe('週の表示', () => {
  it('月をまたぐときは終わりの月も書く', async () => {
    const { formatWeekRange, dayParts } = await import('./date')
    expect(formatWeekRange('2026-11-23')).toBe('11月23日〜29日')
    expect(formatWeekRange('2026-11-30')).toBe('11月30日〜12月6日')
    expect(dayParts('2026-11-26')).toEqual({ weekday: '木', day: 26, month: 11 })
  })
})
