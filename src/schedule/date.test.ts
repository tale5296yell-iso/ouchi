import {
  addMonths,
  carTimeLabel,
  DAY,
  monthGrid,
  overlapsDay,
  startOfDay,
  timeLabel,
  ymdOf,
} from './date'

/* 日本時間の日付の計算（src/schedule/date.ts） */

describe('日本時間の日付', () => {
  it('日本時間の0時は、UTC の前日 15 時', () => {
    expect(startOfDay({ y: 2027, m: 1, d: 10 })).toBe(Date.UTC(2027, 0, 9, 15) / 1000)
    // 日本時間の 0:30 は、その日（UTC ではまだ前日）
    expect(ymdOf(Date.UTC(2027, 0, 9, 15, 30) / 1000)).toEqual({ y: 2027, m: 1, d: 10 })
  })

  it('月の表：日曜始まりで、前後を空で埋め、期間は1日〜翌月1日', () => {
    const g = monthGrid(2026, 12)
    // 2026-12-01 は火曜
    expect(g.cells.slice(0, 3)).toEqual([null, null, { y: 2026, m: 12, d: 1 }])
    expect(g.cells.length % 7).toBe(0)
    expect(g.cells.filter(Boolean)).toHaveLength(31)
    expect(g.from).toBe(startOfDay({ y: 2026, m: 12, d: 1 }))
    expect(g.to).toBe(startOfDay({ y: 2027, m: 1, d: 1 }))
  })

  it('月の足し引きは年をまたぐ', () => {
    expect(addMonths(2026, 12, 1)).toEqual({ y: 2027, m: 1 })
    expect(addMonths(2027, 1, -1)).toEqual({ y: 2026, m: 12 })
  })

  it('その日にかかるか：終わりちょうどの日は含まない', () => {
    const s = startOfDay({ y: 2027, m: 1, d: 10 })
    const allDay = { startAt: s, endAt: s + 86400 }
    expect(overlapsDay(allDay, { y: 2027, m: 1, d: 10 })).toBe(true)
    expect(overlapsDay(allDay, { y: 2027, m: 1, d: 11 })).toBe(false)
    expect(overlapsDay(allDay, { y: 2027, m: 1, d: 9 })).toBe(false)
  })

  it('車の利用時間は終了日の24時を使い、年越しなら両方の日付を明記する', () => {
    const s = startOfDay({ y: 2026, m: 12, d: 31 })
    expect(carTimeLabel(s + 9 * 3600, s + 17 * 3600)).toBe('9:00 – 17:00')
    expect(carTimeLabel(s, s + DAY)).toBe('0:00 – 24:00')
    expect(carTimeLabel(s + 23 * 3600, s + DAY)).toBe('23:00 – 24:00')
    expect(carTimeLabel(s + 23 * 3600, s + DAY + 60)).toBe('12/31 23:00 – 1/1 0:01')
    expect(carTimeLabel(s, s + 2 * DAY)).toBe('12/31 0:00 – 1/1 24:00')
  })

  it('時間の文：日をまたぐ予定は、その日の外の側を日付つきで書く', () => {
    const s = startOfDay({ y: 2027, m: 1, d: 10 })
    const e = { startAt: s + 22 * 3600, endAt: s + 26 * 3600, allDay: false }
    expect(timeLabel(e, { y: 2027, m: 1, d: 10 })).toBe('22:00 – 1/11 2:00')
    expect(timeLabel(e, { y: 2027, m: 1, d: 11 })).toBe('1/10 22:00 – 2:00')
    expect(timeLabel({ ...e, allDay: true }, { y: 2027, m: 1, d: 10 })).toBe('終日')
  })
})
