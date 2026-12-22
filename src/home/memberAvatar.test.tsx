import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'

import { avatarNames } from '@/family/avatarCatalog'
import { startOfDay, ymdOf } from '@/schedule/date'
import type { DetailedEvent, Member } from '@/schedule/types'
import { route } from '@/test/route'
import { HomeTimeline } from './HomeTimeline'
import { HomeToday, homeResponse } from './homeFixture'
import { MemberAvatar } from './MemberAvatar'

const member: Member = {
  id: 'm1',
  displayName: 'ユウ',
  shortLabel: 'ゆ',
  avatarKey: 'rabbit',
  color: '#83d7d9',
}
const now = Math.floor(Date.now() / 1000)
const startAt = startOfDay(ymdOf(now)) + 36000
const time = { startAt, endAt: startAt + 3600 }
const event: DetailedEvent = {
  ...time,
  id: 'e1',
  mine: true,
  title: '習い事',
  allDay: false,
  visibility: 'full',
  ownerMemberId: member.id,
  memberIds: [member.id],
  memo: null,
  category: null,
  location: null,
}

afterEach(() => vi.unstubAllGlobals())

describe('ホームの家族アバター', () => {
  it('一覧の28種類すべてで、保存キーに対応する画像を表示する', () => {
    const keys = Object.keys(avatarNames)
    expect(keys).toHaveLength(28)
    const { container, rerender } = render(<MemberAvatar member={member} />)
    for (const avatarKey of keys) {
      rerender(<MemberAvatar member={{ ...member, avatarKey }} />)
      const href = container.querySelector('image')?.getAttribute('href')
      expect(href).toContain(`/avatar-${avatarKey}.webp`)
    }
  })
  it('画像を読めなければ1文字に戻し、別の絵を選ぶと表示できる', () => {
    const { container, rerender } = render(<MemberAvatar member={member} />)
    const portrait = container.querySelector('image')
    if (!portrait) throw new Error('うさぎの絵がない')
    fireEvent.error(portrait)
    expect(container).toHaveTextContent('ゆ')
    rerender(<MemberAvatar member={{ ...member, avatarKey: 'cute-4' }} />)
    expect(container.querySelector('image')).toHaveAttribute(
      'href',
      expect.stringContaining('cute-4'),
    )
    expect(container).not.toHaveTextContent('ゆ')
  })
  it('略字を変えても選んだ絵を保つ。読み上げに名前を二重に載せない', () => {
    const { container, rerender } = render(<MemberAvatar member={member} />)
    const icon = container.querySelector('svg')
    expect(icon).toHaveAttribute('aria-hidden', 'true')
    expect(icon).toHaveStyle({ color: member.color })
    const face = icon?.innerHTML
    rerender(<MemberAvatar member={{ ...member, shortLabel: 'よ' }} />)
    expect(icon?.innerHTML).toBe(face)
    rerender(<MemberAvatar member={{ ...member, avatarKey: null }} />)
    expect(icon).toHaveTextContent('ゆ')
  })
  it('時間軸の本人の車はプロフィールが取れても「自分」と読める', () => {
    const car = { ...time, id: 'c', mine: true, label: '車の予約あり', reservedBy: member.id }
    render(<HomeTimeline members={[member]} cars={[car]} pairs={[{ event, car }]} now={startAt} />)
    expect(screen.getByRole('button', { name: /車.*自分/ })).not.toHaveTextContent(
      member.displayName,
    )
  })
  it('時間帯のみの予定には人物の名前もアバターも出さない', async () => {
    route({
      'GET /api/family': () => Response.json({ members: [member] }),
      'GET /api/home/schedule': () =>
        homeResponse([event, { ...time, mine: false, visibility: 'busy', allDay: false }]),
      'GET /api/todos': () => Response.json({ todos: [] }),
    })
    render(<HomeToday onOpenSheet={vi.fn()} />)
    const named = await screen.findByRole('button', { name: /習い事.*ユウ/ })
    const busy = screen.getByRole('button', { name: /予定あり/ })
    expect(named.querySelector('svg[viewBox="0 0 64 64"]')).not.toBeNull()
    expect(busy.querySelector('svg[viewBox="0 0 64 64"]')).toBeNull()
    expect(busy).not.toHaveTextContent(member.displayName)
  })
})
