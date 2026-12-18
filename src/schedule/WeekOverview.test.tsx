import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { DAY, startOfDay, ymdOf } from './date'
import type { CarView, EventView } from './types'
import { WeekOverview } from './WeekOverview'

const today = { y: 2026, m: 12, d: 19 }
const start = startOfDay(today)
const props = {
  today,
  selected: today,
  offline: false,
  events: [],
  cars: [],
  from: start - 6 * DAY,
  members: new Map([
    ['a', { id: 'a', displayName: '青', shortLabel: '青', color: '#3a7bd5' }],
    ['b', { id: 'b', displayName: '桃', shortLabel: '桃', color: '#e0607e' }],
  ]),
  onSelect: vi.fn(),
}
function car(a: number, b: number): CarView {
  return {
    id: String(a),
    mine: false,
    label: '車の予約あり',
    reservedBy: 'a',
    startAt: start + a * 3600,
    endAt: start + b * 3600,
  }
}

describe('週の早見表', () => {
  it('日付を選ぶ。車の予約だけの日も見分けられる', async () => {
    render(<WeekOverview {...props} cars={[car(-10, -8)]} />)
    expect(screen.getByRole('button', { pressed: true })).toHaveAttribute('aria-current', 'date')
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: '12月18日（金）、予定0件、車の予約あり' }))
    expect(props.onSelect).toHaveBeenCalledWith({ y: 2026, m: 12, d: 18 })
    expect(screen.getByText('終日')).toBeInTheDocument()
  })

  it('日をまたぐ予約と連続する予約を除いて、空いている時間だけを示す', () => {
    const { rerender } = render(
      <WeekOverview {...props} cars={[car(22, 25), car(-1, 8), car(8, 13.5), car(14, 16)]} />,
    )
    expect(screen.getByText('13:30〜14:00')).toBeVisible()
    expect(screen.getByText('16:00〜22:00')).toBeVisible()
    expect(screen.queryByText('8:00〜8:00')).toBeNull()
    rerender(<WeekOverview {...props} cars={[car(-2, 24), car(24, 25)]} />)
    expect(screen.getByText('空きなし')).toBeVisible()
    rerender(<WeekOverview {...props} cars={[car(-1, 0), car(24, 25), car(13.5, 15.5)]} />)
    expect(screen.getByText('0:00〜13:30')).toBeVisible()
    expect(screen.getByText('15:30〜24:00')).toBeVisible()
  })

  it('時間帯だけの予定を、同時刻に車を取った人と結び付けない', () => {
    const busy: EventView = {
      id: 'event',
      mine: false,
      visibility: 'busy',
      allDay: false,
      startAt: start + 3600,
      endAt: start + 7200,
    }
    render(<WeekOverview {...props} events={[busy]} cars={[car(1, 2)]} />)
    expect(screen.getByText('予定あり')).toBeVisible()
    expect(screen.queryByText('青')).toBeNull()
    expect(screen.queryByText('桃')).toBeNull()
  })

  it('終日の予定を対象者全員に載せる。日付を越えた分は翌日の表に回す', () => {
    const full: EventView = {
      id: 'event',
      mine: false,
      visibility: 'full',
      title: '旅行',
      memberIds: ['b', 'a'],
      ownerMemberId: 'a',
      location: null,
      memo: null,
      category: null,
      allDay: true,
      startAt: start,
      endAt: start + 2 * DAY,
    }
    render(<WeekOverview {...props} events={[full]} />)
    expect(screen.getByText('青', { selector: 'span' })).toBeVisible()
    expect(screen.getByText('桃', { selector: 'span' })).toBeVisible()
    expect(screen.getAllByText('0:00〜24:00')).toHaveLength(2)
  })

  it('予定の開始順にかかわらず家族の登録順。時間帯のみの行は最後に独立させる', () => {
    const early = {
      id: 'e1',
      mine: false,
      visibility: 'full',
      title: '外出',
      ownerMemberId: 'a',
      memberIds: ['b'],
      location: null,
      memo: null,
      category: null,
      allDay: false,
      startAt: start + 3600,
      endAt: start + 7200,
    } as const
    const events: EventView[] = [
      {
        id: 'e0',
        mine: false,
        visibility: 'busy',
        allDay: false,
        startAt: start,
        endAt: start + 3600,
      },
      { ...early, memberIds: ['b'] },
      { ...early, id: 'e2', memberIds: ['a'], startAt: start + 10800, endAt: start + 14400 },
    ]
    const { container } = render(<WeekOverview {...props} events={events} />)
    expect(
      Array.from(container.querySelectorAll('.week-person > span'), (s) => s.textContent),
    ).toEqual(['青', '桃', '予定あり'])
  })

  it('控えや、繰り返しの予約がまだ作られない先の日に車の空きを示さない', () => {
    const { rerender } = render(<WeekOverview {...props} offline />)
    expect(screen.getByText(/確認できません/)).toBeVisible()
    expect(screen.queryByText('終日')).toBeNull()
    rerender(
      <WeekOverview {...props} from={props.from + 189 * DAY} selected={ymdOf(start + 189 * DAY)} />,
    )
    expect(screen.getByText(/未確定/)).toBeVisible()
    expect(screen.queryByText('終日')).toBeNull()
  })
})
