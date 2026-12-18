import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DayTimeline } from './DayTimeline'
import { DAY, startOfDay, ymdOf } from './date'
import { dayTimeline } from './timeline'
import type { CarView, DetailedEvent, EventView, Member } from './types'

const day = { y: 2026, m: 12, d: 31 }
const start = startOfDay(day)
const members = new Map<string, Member>([
  ['a', { id: 'a', displayName: 'あお', shortLabel: 'あ', color: '#3a7bd5' }],
  ['b', { id: 'b', displayName: 'もも', shortLabel: 'も', color: '#e0607e' }],
])
const event: DetailedEvent = {
  id: 'lesson',
  mine: false,
  visibility: 'full',
  title: '習い事',
  ownerMemberId: 'a',
  memberIds: ['b'],
  allDay: false,
  startAt: start + 14 * 3600,
  endAt: start + 15 * 3600,
  location: 'プール',
  memo: null,
  category: null,
}
const car: CarView = {
  id: 'pickup',
  mine: false,
  reservedBy: 'a',
  label: '車の予約あり',
  startAt: start + 13.5 * 3600,
  endAt: start + 15.5 * 3600,
}

describe('予定と車の補足', () => {
  it('明示された組は1行。予約者が違えば名前を添え、車の時刻を押しても同じ予定を開く', async () => {
    const open = vi.fn()
    const entries = dayTimeline(day, [event], [car], new Map([[event, car]]))
    render(<DayTimeline entries={entries} day={day} members={members} openEvent={() => open} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    const button = screen.getByRole('button')
    expect(button).toHaveTextContent('習い事車の予約13:30 – 15:30予約者 あおプール')
    expect(button).toHaveTextContent('もも')
    await userEvent.setup().click(screen.getByText('13:30'))
    expect(open).toHaveBeenCalledOnce()
  })

  it('対象者が1人で予約者本人のとき名前は一度。複数のときは予約者を明示', () => {
    function row(memberIds: string[]) {
      const item = { ...event, memberIds }
      const entries = dayTimeline(day, [item], [car], new Map([[item, car]]))
      return (
        <DayTimeline entries={entries} day={day} members={members} openEvent={() => undefined} />
      )
    }
    const { rerender } = render(row(['a']))
    expect(screen.getAllByText('あお')).toHaveLength(1)
    expect(screen.queryByText(/予約者/)).toBeNull()
    rerender(row(['a', 'b']))
    expect(screen.getByText('予約者 あお')).toBeVisible()
  })

  it('同じIDと時刻でも別の応答、または時間帯のみの予定から関係を推測しない', () => {
    const links = new Map<EventView, CarView>([[event, car]])
    const busy: EventView = {
      id: event.id,
      mine: false,
      visibility: 'busy',
      allDay: false,
      startAt: event.startAt,
      endAt: event.endAt,
    }
    links.set(busy, car)
    expect(dayTimeline(day, [{ ...event }], [car], links)).toHaveLength(2)
    expect(dayTimeline(day, [event], [{ ...car }], links)).toHaveLength(2)
    const entries = dayTimeline(day, [busy], [car], links)
    render(
      <DayTimeline entries={entries} day={day} members={members} openEvent={() => undefined} />,
    )
    const rows = screen.getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('車の予約13:30 – 15:30あお')
    expect(rows[1]).toHaveTextContent('予定あり')
    expect(rows[1]).not.toHaveTextContent('あお')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('翌日の予約部分は単独行に戻り、年越しの時刻も日付で区別。24時終了なら翌日に残らない', () => {
    const next = ymdOf(start + DAY)
    const late = { ...car, startAt: start + 23 * 3600, endAt: start + DAY + 1800 }
    const links = new Map([[event, late]])
    function row(selected: typeof day) {
      const entries = dayTimeline(selected, [event], [late], links)
      return (
        <DayTimeline
          entries={entries}
          day={selected}
          members={members}
          openEvent={() => undefined}
        />
      )
    }
    const { rerender } = render(row(day))
    expect(screen.getByRole('button')).toHaveTextContent('23:00 – 1/1 0:30')
    rerender(row(next))
    expect(screen.getByRole('listitem')).toHaveTextContent('12/31 23:00 – 0:30')
    expect(screen.queryByText('習い事')).toBeNull()
    late.endAt = start + DAY
    rerender(row(day))
    expect(screen.getByRole('button')).toHaveTextContent('23:00 – 24:00')
    expect(dayTimeline(next, [event], [late], links)).toHaveLength(0)
  })
})
