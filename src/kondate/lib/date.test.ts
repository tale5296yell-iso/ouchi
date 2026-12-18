import {
  addDays,
  dayParts,
  formatJapaneseDate,
  formatWeekRange,
  fromLocalDate,
  startOfWeek,
  toLocalDate,
} from './date'

describe('date', () => {
  it('ローカル日付で文字列にする', () => {
    expect(toLocalDate(new Date(2026, 10, 26))).toBe('2026-11-26')
  })

  it('月またぎ・年またぎで日を足す', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('うるう年と平年で2月末の翌日と前日を区別する', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01')
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29')
    expect(addDays('2025-03-01', -1)).toBe('2025-02-28')
  })

  it('元日から前日・前週に戻れる', () => {
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDays('2027-01-01', -7)).toBe('2026-12-25')
  })

  it('日付を現地の午前0時として読み、同じ日付に戻せる', () => {
    const leapDay = fromLocalDate('2024-02-29')
    expect(leapDay).toEqual(new Date(2024, 1, 29))
    expect(toLocalDate(leapDay)).toBe('2024-02-29')
    expect(toLocalDate(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12-31')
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
  it('年をまたぐ週は日曜まで前年の月曜にまとめ、翌月曜から新しい週にする', () => {
    const monday = startOfWeek('2027-01-01')
    expect(monday).toBe('2026-12-28')
    expect(startOfWeek('2027-01-03')).toBe(monday)
    expect(startOfWeek('2027-01-04')).toBe('2027-01-04')
    expect(formatWeekRange(monday)).toBe('12月28日〜1月3日')
    expect(dayParts('2027-01-01')).toEqual({ weekday: '金', day: 1, month: 1 })
  })

  it('月をまたぐときは終わりの月も書く', () => {
    expect(formatWeekRange('2026-11-23')).toBe('11月23日〜29日')
    expect(formatWeekRange('2026-11-30')).toBe('11月30日〜12月6日')
    expect(dayParts('2026-11-26')).toEqual({ weekday: '木', day: 26, month: 11 })
  })
})
