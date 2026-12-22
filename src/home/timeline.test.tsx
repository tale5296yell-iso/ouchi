import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { DAY, startOfDay } from '@/schedule/date'
import type { CarView, DetailedEvent, EventView } from '@/schedule/types'
import { HomeTimeline } from './HomeTimeline'

const day = startOfDay({ y: 2026, m: 12, d: 19 })
const at = (hour: number, minute = 0) => day + hour * 3600 + minute * 60
const event: DetailedEvent = {
  id: 'e',
  mine: false,
  visibility: 'full',
  title: 'スイミング',
  ownerMemberId: 'm1',
  startAt: at(14),
  endAt: at(15),
  allDay: false,
  location: null,
  memo: null,
  category: null,
  memberIds: [],
}
const car: CarView = {
  id: 'c',
  mine: false,
  reservedBy: 'm1',
  label: '車の予約あり',
  startAt: at(13, 30),
  endAt: at(15, 30),
}
const members = [{ id: 'm1', displayName: 'ママ', color: '#345', shortLabel: 'マ' }]
const now = at(14, 10)
const props = { pairs: [{ event, car }], cars: [car], members, now }

describe('今日の時間軸', () => {
  it('時刻やIDが合っても、組がなければ表示せず、共有の縮小でも直ちに消す', () => {
    const { rerender, container } = render(
      <HomeTimeline {...props} pairs={[]} cars={[{ ...car, eventId: event.id }]} />,
    )
    expect(container).toBeEmptyDOMElement()
    rerender(<HomeTimeline {...props} />)
    expect(screen.getByText('スイミング')).toBeInTheDocument()
    const busy: EventView = {
      id: 'b',
      mine: false,
      visibility: 'busy',
      startAt: at(14),
      endAt: at(15),
      allDay: false,
    }
    for (const e of [busy, { ...event, visibility: 'private' as const }]) {
      rerender(<HomeTimeline {...props} pairs={[{ event: e, car }]} />)
      expect(container).toBeEmptyDOMElement()
    }
  })
  it('本人だけの予定は許可された組なら開け、文字1.3倍のときは時刻を文字で残す', () => {
    const root = document.documentElement
    const before = root.style.fontSize
    try {
      root.style.fontSize = '20.8px'
      const mine = { ...event, mine: true, visibility: 'private' as const }
      render(<HomeTimeline {...props} pairs={[{ event: mine, car: { ...car, mine: true } }]} />)
      expect(screen.getByRole('region', { name: '今日の時間軸' })).toHaveAttribute('data-text-only')
      expect(screen.getByRole('button', { name: /スイミング/ })).toHaveAccessibleName(
        /14:00 – 15:00/,
      )
    } finally {
      root.style.fontSize = before
    }
  })
  it('同じIDでも進行中、次の順に選び、終了した回には戻らない', () => {
    const make = (h: number, title: string) => ({
      event: { ...event, title, startAt: at(h), endAt: at(h + 1) },
      car: { ...car, startAt: at(h), endAt: at(h + 1) },
    })
    const pairs = [make(17, '夕方'), make(8, '朝'), make(14, '午後')]
    const view = (hour: number) => (
      <HomeTimeline {...props} pairs={pairs} cars={pairs.map((p) => p.car)} now={at(hour)} />
    )
    const { rerender } = render(view(8))
    expect(screen.getByText('朝')).toBeInTheDocument()
    rerender(view(9))
    expect(screen.getByText('午後')).toBeInTheDocument()
    rerender(view(15))
    expect(screen.getByText('夕方')).toBeInTheDocument()
    rerender(view(18))
    expect(screen.queryByRole('region', { name: '今日の時間軸' })).not.toBeInTheDocument()
  })
  it('予定終了後も車の利用中は残し、延長・早期返却の終了時刻で表示を切り替える', () => {
    const view = (endAt: number, time: number) => {
      const updated = { ...car, endAt }
      return (
        <HomeTimeline {...props} pairs={[{ event, car: updated }]} cars={[updated]} now={time} />
      )
    }
    const { rerender, container } = render(view(at(15, 30), at(15, 15)))
    expect(screen.getByText('スイミング')).toBeVisible()
    rerender(view(at(16), at(15, 45)))
    expect(screen.getByText('スイミング')).toBeVisible()
    rerender(view(at(15, 45), at(15, 45)))
    expect(container).toBeEmptyDOMElement()
    rerender(view(at(14, 30), at(14, 45)))
    expect(screen.getByText('スイミング')).toBeVisible()
    rerender(view(at(14, 30), at(15)))
    expect(container).toBeEmptyDOMElement()
  })
  it('直後の車は枠だけ。各ボタンが選んだ応答の値をそのまま渡す', () => {
    const next = { ...car, id: 'n', reservedBy: 'm2', startAt: car.endAt, endAt: at(17) }
    const cars = [car, next]
    const open = vi.fn()
    render(<HomeTimeline {...props} cars={cars} onOpenSheet={open} />)
    expect(screen.getByText('予定の30分前から・予定の30分後まで')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /スイミング/ }))
    expect(open).toHaveBeenLastCalledWith({ kind: 'event', event, members, now })
    fireEvent.click(screen.getByRole('button', { name: /ママ/ }))
    expect(open).toHaveBeenLastCalledWith({ kind: 'car', car, cars, members, now, events: [] })
    fireEvent.click(screen.getByRole('button', { name: /次の予約/ }))
    expect(open.mock.lastCall?.[0].car).toBe(next)
  })
  it('今日の車と翌日だけの予定は独立した枠にし、翌日まで続く部分だけを翌日も見せる', () => {
    const pairs = [
      {
        event: { ...event, startAt: at(24, 10), endAt: at(25) },
        car: { ...car, startAt: at(23, 40), endAt: at(25) },
      },
    ]
    const { rerender } = render(<HomeTimeline {...props} pairs={pairs} />)
    expect(screen.queryByText('スイミング')).not.toBeInTheDocument()
    expect(screen.getByText('翌日へ続く')).toBeInTheDocument()
    expect(screen.getByRole('button')).toHaveAccessibleName(/23:40.*24:00/)
    expect(screen.queryByText(/予定の/)).not.toBeInTheDocument()
    rerender(<HomeTimeline {...props} pairs={pairs} now={day + DAY} />)
    expect(screen.getByText('前日から続く')).toBeInTheDocument()
    expect(screen.getByText('予定の30分前から')).toBeInTheDocument()
  })
  it('前日の予定から続く車を、今日のこれからの組より先に表示する', () => {
    const overnight = {
      event: { ...event, id: 'last', startAt: at(-1), endAt: at(0) },
      car: { ...car, id: 'ride', startAt: at(-1), endAt: at(1) },
    }
    const pairs = [overnight, ...props.pairs]
    const view = (time: number) => (
      <HomeTimeline {...props} pairs={pairs} cars={[overnight.car, car]} now={time} />
    )
    const { rerender } = render(view(at(0, 30)))
    expect(screen.getByText('前日から続く')).toBeVisible()
    expect(screen.queryByText('スイミング')).toBeNull()
    rerender(view(at(1)))
    expect(screen.getByText('スイミング')).toBeVisible()
  })
  it('0時ちょうどに終わった車を翌日には出さず、同日の短い予定の時刻は上下に分ける', () => {
    const pairs = [
      {
        event: { ...event, startAt: at(23, 50), endAt: at(24) },
        car: { ...car, startAt: at(23), endAt: at(24) },
      },
    ]
    const { rerender, container } = render(<HomeTimeline {...props} pairs={pairs} />)
    expect(screen.queryByText('翌日へ続く')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /スイミング/ }).querySelector('br')).toBeTruthy()
    rerender(<HomeTimeline {...props} pairs={pairs} now={at(24)} />)
    expect(container).toBeEmptyDOMElement()
  })
})
