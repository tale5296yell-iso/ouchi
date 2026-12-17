/* 予定の通知の選び方（server/notify/events.ts の REMINDER_RANGE の中）。終日の予定は始まり＝その日の0時 */

export type ReminderOption = { value: number | null; label: string }

const TIMED: ReminderOption[] = [
  { value: null, label: '通知しない' },
  { value: 0, label: '始まる時刻' },
  { value: 5, label: '5分前' },
  { value: 10, label: '10分前' },
  { value: 15, label: '15分前' },
  { value: 30, label: '30分前' },
  { value: 60, label: '1時間前' },
  { value: 120, label: '2時間前' },
  { value: 1440, label: '前の日の同じ時刻' },
]

const ALL_DAY: ReminderOption[] = [
  { value: null, label: '通知しない' },
  { value: 180, label: '前の日の21時' },
  { value: -420, label: '当日の7時' },
]

export function reminderOptions(allDay: boolean, current: number | null): ReminderOption[] {
  const base = allDay ? ALL_DAY : TIMED
  if (current === null || base.some((o) => o.value === current)) return base
  // 終日を切り替えたなどで、今の値が選び方に無いときも、消さずに見せる
  return [...base, { value: current, label: labelOf(current) }]
}

function labelOf(m: number): string {
  if (m < 0) return `始まりの${-m}分後`
  if (m % 60 === 0) return `${m / 60}時間前`
  return `${m}分前`
}
