import { expand, isOccurrence, lastEnd, parseRule } from './events/rrule'

/* 繰り返しの展開（server/events/rrule.ts）。すべて日本時間で考える */

/** 日本時間の日時 → UNIX 秒 */
const jst = (y: number, m: number, d: number, h = 0, min = 0) =>
  Date.UTC(y, m - 1, d, h - 9, min) / 1000
const H = 3600
const day = (t: number) => {
  const dt = new Date((t + 9 * H) * 1000)
  return `${dt.getUTCMonth() + 1}/${dt.getUTCDate()} ${dt.getUTCHours()}:${String(dt.getUTCMinutes()).padStart(2, '0')}`
}
function run(rule: string, start: number, from: number, to: number, dur = H) {
  const r = parseRule(rule)
  if (!r) throw new Error(`読めない規則：${rule}`)
  return expand(r, start, dur, from, to).map(day)
}

describe('規則の読み取り', () => {
  it('扱う形を読み、扱わない形・壊れた形は断る', () => {
    expect(parseRule('FREQ=MONTHLY;BYDAY=2SA')).toEqual({
      freq: 'MONTHLY',
      interval: 1,
      nthWeekday: { n: 2, weekday: 6 },
    })
    expect(parseRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270331')).toMatchObject({
      interval: 2,
      weekdays: [1, 3],
      until: '20270331',
    })
    for (const bad of [
      '',
      'FREQ=HOURLY',
      'FREQ=WEEKLY;BYDAY=XX',
      'FREQ=DAILY;BYDAY=MO',
      'FREQ=MONTHLY;BYDAY=6SA',
      'FREQ=DAILY;COUNT=3;UNTIL=20270101',
      'FREQ=DAILY;INTERVAL=0',
      'FREQ=DAILY;UNTIL=2027-01-01',
      'FREQ=DAILY;FREQ=WEEKLY',
      'FREQ=DAILY;BYSETPOS=1',
      42,
    ]) {
      expect([bad, parseRule(bad)]).toEqual([bad, null])
    }
  })
})

describe('日本時間での展開', () => {
  it('第2土曜の朝8時（UTC では金曜23時）がずれない', () => {
    expect(
      run('FREQ=MONTHLY;BYDAY=2SA', jst(2027, 1, 9, 8), jst(2027, 1, 1), jst(2027, 4, 1)),
    ).toEqual(['1/9 8:00', '2/13 8:00', '3/13 8:00'])
  })

  it('最終金曜', () => {
    expect(
      run('FREQ=MONTHLY;BYDAY=-1FR', jst(2027, 1, 29, 19), jst(2027, 1, 1), jst(2027, 4, 1)),
    ).toEqual(['1/29 19:00', '2/26 19:00', '3/26 19:00'])
  })

  it('毎月31日は、31日の無い月を飛ばす', () => {
    expect(run('FREQ=MONTHLY', jst(2027, 1, 31, 10), jst(2027, 1, 1), jst(2027, 6, 1))).toEqual([
      '1/31 10:00',
      '3/31 10:00',
      '5/31 10:00',
    ])
  })

  it('隔週の月・水。最初の週の、始まりより前の曜日は出さない', () => {
    // 2027-01-06 は水曜
    expect(
      run(
        'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE',
        jst(2027, 1, 6, 9),
        jst(2027, 1, 1),
        jst(2027, 2, 1),
      ),
    ).toEqual(['1/6 9:00', '1/18 9:00', '1/20 9:00'])
  })

  it('毎日の回数と、終わりの日（その日に始まる回まで）', () => {
    expect(run('FREQ=DAILY;COUNT=3', jst(2027, 1, 30, 7), 0, jst(2028, 1, 1))).toEqual([
      '1/30 7:00',
      '1/31 7:00',
      '2/1 7:00',
    ])
    expect(run('FREQ=DAILY;UNTIL=20270201', jst(2027, 1, 30, 23, 30), 0, jst(2028, 1, 1))).toEqual([
      '1/30 23:30',
      '1/31 23:30',
      '2/1 23:30',
    ])
  })

  it('2月29日の毎年は、うるう年だけ', () => {
    expect(run('FREQ=YEARLY', jst(2028, 2, 29, 12), 0, jst(2036, 1, 1))).toEqual([
      '2/29 12:00',
      '2/29 12:00',
    ])
  })

  it('期間にかかる回だけ。前日から続く回も拾い、終わりちょうどは含まない', () => {
    // 毎日 22:00〜翌 2:00
    const r = run('FREQ=DAILY', jst(2027, 1, 1, 22), jst(2027, 1, 5), jst(2027, 1, 6), 4 * H)
    expect(r).toEqual(['1/4 22:00', '1/5 22:00'])
    expect(
      run('FREQ=DAILY', jst(2027, 1, 1, 22), jst(2027, 1, 5, 2), jst(2027, 1, 5, 3), 4 * H),
    ).toEqual([])
  })

  it('回の判定と、最後の回の終わり', () => {
    const r = parseRule('FREQ=WEEKLY;COUNT=3') as NonNullable<ReturnType<typeof parseRule>>
    const s = jst(2027, 1, 6, 9)
    expect(isOccurrence(r, s, s + 7 * 24 * H)).toBe(true)
    expect(isOccurrence(r, s, s + 24 * H)).toBe(false)
    expect(isOccurrence(r, s, s + 21 * 24 * H)).toBe(false)
    expect(lastEnd(r, s, H)).toBe(s + 14 * 24 * H + H)
    expect(lastEnd(parseRule('FREQ=DAILY') as never, s, H)).toBeNull()
  })
})
