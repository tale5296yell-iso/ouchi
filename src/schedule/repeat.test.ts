import { buildRule, readRule, repeatOptions } from './repeat'

/* 繰り返しの選び方と規則の文字列（src/schedule/repeat.ts） */

describe('繰り返しの選び方', () => {
  it('第2土曜の日なら「第2土曜日」、月の最終週なら「最終」も出す', () => {
    const labels = repeatOptions({ y: 2027, m: 1, d: 9 }).map((o) => o.label)
    expect(labels).toContain('毎月（第2土曜日）')
    expect(labels).not.toContain('毎月（最終土曜日）')
    const last = repeatOptions({ y: 2027, m: 1, d: 29 }).map((o) => o.label)
    expect(last).toContain('毎月（最終金曜日）')
    expect(last).not.toContain('毎月（第5金曜日）')
  })

  it('規則を作り、読み戻せる', () => {
    const day = { y: 2027, m: 1, d: 9 }
    expect(buildRule('monthlyNth', day, '')).toBe('FREQ=MONTHLY;BYDAY=2SA')
    expect(buildRule('biweekly', day, '2027-03-31')).toBe('FREQ=WEEKLY;INTERVAL=2;UNTIL=20270331')
    expect(buildRule('none', day, '')).toBeNull()
    expect(readRule('FREQ=WEEKLY;INTERVAL=2;UNTIL=20270331')).toEqual({
      kind: 'biweekly',
      until: '2027-03-31',
    })
    expect(readRule('FREQ=MONTHLY;BYDAY=-1FR')).toEqual({ kind: 'monthlyLast', until: '' })
    expect(readRule('FREQ=WEEKLY;BYDAY=MO,WE')).toEqual({ kind: 'custom', until: '' })
    expect(buildRule('custom', day, '', 'FREQ=WEEKLY;BYDAY=MO,WE')).toBe('FREQ=WEEKLY;BYDAY=MO,WE')
  })
})
