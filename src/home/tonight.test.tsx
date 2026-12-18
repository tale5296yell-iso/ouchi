import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

import { route } from '@/test/route'
import { HomeHero } from './HomeHero'

const prep = 'GET /api/prep/items?date=2026-12-20'
const startAt = Date.parse('2026-12-20T09:00:00+09:00') / 1000
const first = {
  id: 'e1',
  startAt,
  endAt: startAt + 3600,
  mine: false,
  allDay: false,
  visibility: 'busy',
}
const later = {
  ...first,
  id: 'e2',
  startAt: startAt + 7200,
  endAt: startAt + 10800,
  visibility: 'full',
  title: 'お買い物',
}

function serve() {
  const item = { id: 'p1', title: '帽子', memberId: null, kind: 'item', checked: false }
  const calls = route({
    'GET /api/family': () => Response.json({ members: [] }),
    'GET /api/weather': () => Response.json({ current: null }),
    'GET /api/car': () => Response.json({ reservations: [] }),
    'GET /api/car/conflicts': () => Response.json({ conflicts: [] }),
    'GET /api/kondate/home': () => Response.json({ meals: [] }),
    'GET /api/events': () => Response.json({ events: [later, first] }),
    [prep]: () => Response.json({ items: [item] }),
  })
  return { item, calls }
}

function clock(time: string) {
  vi.useFakeTimers({
    toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  })
  vi.setSystemTime(new Date(`2026-12-19T${time}:00+09:00`))
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ホームの上部と明日の準備（日本時間）', () => {
  it('20時に持ち物を取得し、明日最初の予定が時間帯のみなら「予定あり」と補足する', async () => {
    clock('19:59')
    const { calls } = serve()
    await act(async () => {
      render(<HomeHero />)
    })
    expect(calls.some((c) => c.key.includes('/prep/items'))).toBe(false)
    expect(screen.queryByText('明日の持ち物')).not.toBeInTheDocument()

    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(calls.some((c) => c.key === prep)).toBe(true)
    const hero = screen.getByRole('region', { name: /ホーム/ })
    expect(hero).toHaveTextContent(/明日の持ち物\s*あと\s*1\s*つ/)
    expect(hero).toHaveTextContent(/明日.*?9:00\s*予定あり/)
    expect(hero).not.toHaveTextContent('お買い物')
  })

  it('最後のチェックの保存中は残り1つ。成功後に達成を表示し、深夜0時に消す', async () => {
    clock('23:59')
    const { item } = serve()
    await act(async () => {
      render(<HomeHero />)
    })
    const box = screen.getByRole('checkbox', { name: '帽子' })
    const hero = screen.getByRole('region', { name: /ホーム/ })
    let finish!: (response: Response) => void
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
    )
    fireEvent.click(box)
    expect(box).toBeChecked()
    expect(hero).toHaveTextContent(/あと\s*1\s*つ/)
    expect(hero).not.toHaveTextContent('準備できた！')

    item.checked = true
    await act(async () => finish(Response.json({ ok: true })))
    expect(hero).toHaveTextContent('準備できた！')
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(screen.getByRole('region', { name: /ホーム/ })).not.toHaveTextContent('準備できた！')
    expect(screen.queryByRole('checkbox', { name: '帽子' })).not.toBeInTheDocument()
  })
})
