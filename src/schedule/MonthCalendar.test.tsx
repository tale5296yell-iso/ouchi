import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { DAY, monthGrid, startOfDay } from './date'
import { MonthCalendar } from './MonthCalendar'
import type { CarView, DetailedEvent, EventView } from './types'

const day = { y: 2026, m: 12, d: 19 }
const startAt = startOfDay(day)
const endAt = startAt + DAY
const event: DetailedEvent = {
  id: 'e',
  startAt,
  endAt,
  allDay: true,
  mine: false,
  visibility: 'full',
  title: '家族でピクニック',
  location: null,
  category: null,
  memo: null,
  ownerMemberId: 'p',
  memberIds: ['c'],
}
const members = new Map([
  ['p', { id: 'p', displayName: 'パパ', shortLabel: 'パ', color: '#3a7bd5' }],
  ['c', { id: 'c', displayName: 'さら', shortLabel: 'さ', color: '#e9a03b' }],
])

function show(events: EventView[] = [], cars: CarView[] = []) {
  const props = {
    month: day,
    cells: monthGrid(day.y, day.m).cells,
    today: day,
    selected: { ...day, d: 1 },
    events,
    cars,
    members,
    onMove: vi.fn(),
    onToday: vi.fn(),
    onSelect: vi.fn(),
  }
  render(<MonthCalendar {...props} />)
  return props
}

describe('月の予定', () => {
  it('件名の先頭と残り件数を表示し、家族色は登録者より対象者を優先する', () => {
    show([event, { ...event, id: 'e2', title: 'もう1件' }])
    const button = screen.getByRole('button', { name: '12月19日（土）、今日、予定2件' })
    expect(button).toHaveTextContent('家族+1')
    expect(button).toHaveAttribute('aria-current', 'date')
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(button.querySelector('.month-tag')).toHaveStyle('--member: #e9a03b')
  })

  it('時間帯だけの予定に家族色を出さない。日をまたぐ車は予約だけの日にも示し、0時終了日は含めない', () => {
    show(
      [{ id: 'hidden', startAt, endAt, allDay: false, mine: false, visibility: 'busy' }],
      [
        {
          id: 'car',
          mine: false,
          reservedBy: 'p',
          label: '車の予約あり',
          startAt: startAt + 23 * 3600,
          endAt: endAt + DAY,
        },
      ],
    )
    const button = screen.getByRole('button', {
      name: '12月19日（土）、今日、予定1件、車の予約あり',
    })
    expect(button).toHaveTextContent('予定')
    expect(button.querySelector('.month-tag')).not.toHaveAttribute('style')
    expect(screen.getByRole('button', { name: '12月20日（日）、車の予約あり' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '12月21日（月）' })).toBeInTheDocument()
  })

  it('十分長い横スワイプだけで月を移す。離した位置の日付を選ばない', async () => {
    const { onMove, onToday, onSelect } = show()
    const button = screen.getByRole('button', { name: '12月19日（土）、今日' })
    function swipe(dx: number, dy: number) {
      fireEvent.touchStart(button, { touches: [{ identifier: 1, clientX: 130, clientY: 100 }] })
      fireEvent.touchEnd(button, {
        changedTouches: [{ identifier: 1, clientX: 130 + dx, clientY: 100 + dy }],
      })
      fireEvent.click(button, { detail: 1 })
    }
    swipe(30, 0)
    swipe(80, 100)
    expect(onMove).not.toHaveBeenCalled()
    swipe(-90, 5)
    swipe(90, -5)
    expect(onMove.mock.calls).toEqual([[1], [-1]])
    expect(onSelect).not.toHaveBeenCalled()
    const user = userEvent.setup()
    await user.click(button)
    expect(onSelect).toHaveBeenCalledWith(day)
    await user.click(screen.getByRole('button', { name: '今日' }))
    expect(onToday).toHaveBeenCalledOnce()
  })
})
