import '@testing-library/jest-dom/vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Todo } from '@/todo/types'
import { DAY, startOfDay, ymdOf } from './date'
import type { CarView, DetailedEvent, EventView } from './types'
import { WeekDashboard, WeekNotices } from './WeekDashboard'
import { WeekOverview } from './WeekOverview'

const today = { y: 2026, m: 12, d: 27 }
const from = startOfDay(today)
const members = new Map([
  ['a', { id: 'a', displayName: '青', shortLabel: '青', color: '#3a7bd5' }],
  ['b', { id: 'b', displayName: '桃', shortLabel: '桃', color: '#e0607e' }],
])
const event: DetailedEvent = {
  id: 'e',
  mine: false,
  visibility: 'full',
  title: '動物園',
  startAt: from + DAY,
  endAt: from + DAY * 3,
  allDay: true,
  memberIds: ['b', 'a'],
  ownerMemberId: 'a',
  memo: null,
  location: null,
  category: null,
}
const busy: EventView = {
  id: 'busy',
  mine: false,
  visibility: 'busy',
  startAt: from + 3600,
  endAt: from + 7200,
  allDay: false,
}
function car(s: number, e: number): CarView {
  return {
    id: String(s),
    reservedBy: 'a',
    mine: false,
    label: '車の予約あり',
    startAt: from + s * 3600,
    endAt: from + e * 3600,
  }
}
const todo: Todo = {
  id: 't',
  mine: true,
  title: '返却',
  kind: 'personal',
  ownerMemberId: 'a',
  assigneeMemberId: null,
  memo: null,
  priority: 0,
  dueAt: from + DAY * 2,
  repeat: null,
  showOnCalendar: true,
  version: 1,
  items: [],
  done: null,
  occurrenceKey: '',
  eventId: null,
  eventTitle: null,
}
const props = {
  today,
  selected: today,
  from,
  events: [busy, event],
  cars: [car(1, 2), car(2, 3), car(23, 24), car(24, 25)],
  members,
  todos: [todo],
  offline: false,
  onDay: vi.fn(),
  onMove: vi.fn(),
  onSelect: vi.fn(),
  shopping: new Map<EventView, string[]>([
    [event, ['卵', '牛乳']],
    [busy, ['非表示の品']],
  ]),
}

describe('週の一覧と要確認の案内', () => {
  it('日曜から年越しの7日を並べ、匿名予定に予約者を出さず、複数日の予定は件数を重ねない', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<WeekDashboard {...props} />)
    expect(screen.getByRole('heading', { name: '12月27日〜1月2日' })).toBeVisible()
    expect(screen.getByText('予定 2件')).toBeVisible()
    const first = screen.getByRole('region', { name: '12月27日（日）' })
    expect(first).toHaveTextContent('予定あり')
    expect(first).not.toHaveTextContent('青')
    expect(first).not.toHaveTextContent('未購入')
    const second = screen.getByRole('region', { name: '12月28日（月）' })
    expect(second).toHaveTextContent('青、桃')
    expect(second).toHaveTextContent('未購入 2品')
    expect(screen.getByRole('region', { name: '12月29日（火）' })).not.toHaveTextContent('未購入')
    await user.click(within(second).getByRole('button'))
    expect(props.onDay).toHaveBeenCalledWith(ymdOf(from + DAY))
    await user.click(screen.getByRole('button', { name: '次の週' }))
    expect(props.onMove).toHaveBeenCalledWith(1)
    rerender(<WeekDashboard {...props} from={from + 7 * DAY} />)
    expect(screen.getAllByText('予定なし')).toHaveLength(7)
    await user.click(screen.getByRole('button', { name: '今週に戻る' }))
    expect(props.onSelect).toHaveBeenCalledWith(today)
  })
  it('直近の確認を3件に絞り、残りも各日に残す。オフラインは新しい案内を出さない', async () => {
    const { rerender } = render(<WeekDashboard {...props} />)
    const summary = within(screen.getByRole('region', { name: 'この週の確認事項' }))
    expect(summary.getAllByRole('button')).toHaveLength(3)
    expect(summary.getByText('直近3件 / 全4件')).toBeVisible()
    await userEvent
      .setup()
      .click(summary.getByRole('button', { name: '12月28日（月）、未購入 2品' }))
    expect(props.onDay).toHaveBeenCalledWith(ymdOf(from + DAY))
    expect(screen.getByRole('region', { name: '12月29日（火）' })).toHaveTextContent('期限 1件')
    rerender(<WeekDashboard {...props} offline />)
    expect(screen.queryByRole('region', { name: 'この週の確認事項' })).toBeNull()
    expect(screen.queryByText(/未購入|受け渡し|期限/)).toBeNull()
  })
  it('詳細は0時の受け渡しを出発側の日に表示し、未購入は同じ応答の共有予定だけ。日付の重複表示なし', () => {
    const day = ymdOf(from + DAY)
    const { rerender } = render(
      <>
        <WeekNotices {...props} day={day} />
        <WeekOverview {...props} selected={day} hideDays />
      </>,
    )
    expect(screen.getByText(/0:00の返却/)).toBeVisible()
    expect(screen.getByText(/卵、牛乳/)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('1:00〜24:00')).toBeVisible()
    rerender(<WeekNotices {...props} day={today} />)
    expect(screen.queryByText(/非表示の品|0:00の返却/)).toBeNull()
    rerender(<WeekNotices {...props} day={day} events={[{ ...event }]} />)
    expect(screen.queryByText(/卵/)).toBeNull()
  })
  it('カレンダー対象外と完了済みのやることは含めず、車だけの日は予約が分かる', () => {
    const todos = [
      { ...todo, done: { by: 'a', at: from } },
      { ...todo, showOnCalendar: false },
    ]
    render(
      <>
        <WeekDashboard {...props} todos={todos} events={[]} cars={[car(1, 2)]} />
        <WeekNotices {...props} day={ymdOf(from + 2 * DAY)} todos={todos} />
      </>,
    )
    expect(screen.queryByText(/期限|返却/)).toBeNull()
    expect(screen.queryByRole('region', { name: 'この週の確認事項' })).toBeNull()
    expect(screen.getByRole('region', { name: '12月27日（日）' })).toHaveTextContent('車の予約')
  })
})
