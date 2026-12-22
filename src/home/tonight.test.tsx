import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

import { route } from '@/test/route'
import { HomeHero as Hero } from './HomeHero'
import { type HeroInput, pickHero } from './heroPick'
import { HomeHero, homeMe, homeResponse } from './homeFixture'
import { useHomeFeed } from './useHomeFeed'

const prep = 'GET /api/prep/event-items?date=2026-12-20'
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

function serve(cars: unknown[] = []) {
  const item = {
    id: 'p1',
    title: '帽子',
    eventTitle: '遠足',
    startAt,
    token: 'version',
    allDay: false,
    memberId: null,
    kind: 'item',
    checked: false,
  }
  const calls = route({
    'GET /api/family': () => Response.json({ members: [] }),
    'GET /api/weather': () => Response.json({ current: null }),
    'GET /api/car/conflicts': () => Response.json({ conflicts: [] }),
    'GET /api/kondate/home': () => Response.json({ meals: [] }),
    'GET /api/home/schedule': () => homeResponse([later, first], cars),
    [prep]: () => Response.json({ items: [item] }),
  })
  return { item, calls }
}

function HeroWithProgress() {
  const feed = useHomeFeed(homeMe, () => {})
  return (
    <>
      <Hero feed={feed} />
      <output aria-label="準備件数">{feed.prep.items.filter((item) => item.checked).length}</output>
    </>
  )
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
  const car = {
    id: 'c1',
    mine: true,
    reservedBy: 'm1',
    startAt: Date.parse('2026-12-19T21:01:00+09:00') / 1000,
    endAt: Date.parse('2026-12-19T22:01:00+09:00') / 1000,
  }

  it.each(['20:00', '20:01'])('チェック開始が%sなら、保存中は元の主役を保つ', async (time) => {
    clock(time)
    const { item } = serve([car])
    await act(async () => {
      render(<HomeHero />)
    })
    const hero = screen.getByRole('region', { name: /ホーム/ })
    const title = time === '20:00' ? '明日の持ち物' : '車の予約まで'
    expect(hero).toHaveTextContent(title)
    let finish!: (response: Response) => void
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /9:00 遠足.*帽子/ }))
    expect(hero).toHaveTextContent(title)
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(screen.getByText('保存中')).toBeInTheDocument()
    expect(hero).toHaveTextContent(title)
    item.checked = true
    await act(async () => finish(Response.json({ ok: true })))
    expect(hero).toHaveTextContent('車の予約まで')
    expect(hero).toHaveTextContent(time === '20:00' ? /あと\s*60\s*分/ : /あと\s*59\s*分/)
  })

  it('保存中も警告・予約中・取得の失敗・日付変更を優先する', () => {
    const input: HeroInput = {
      car: { kind: 'ok', list: [car] },
      now: car.startAt - 60,
      nameOf: () => '',
      conflicts: 0,
      allergy: false,
      prepPending: true,
      prepRemaining: 1,
    }
    expect(pickHero({ ...input, conflicts: 1 }).kind).toBe('1a')
    expect(pickHero({ ...input, allergy: true }).kind).toBe('1b')
    expect(pickHero({ ...input, now: car.startAt }).kind).toBe('2')
    expect(pickHero({ ...input, car: { kind: 'checking', current: undefined } }).kind).toBe(
      'checking',
    )
    expect(
      pickHero({ ...input, car: { kind: 'error', current: undefined, lastAt: null } }).kind,
    ).toBe('error')
    expect(pickHero({ ...input, prepRemaining: undefined }).kind).toBe('3')
    const midnight = Date.parse('2026-12-20T00:00:00+09:00') / 1000
    expect(pickHero({ ...input, now: midnight }).kind).toBe('6')
  })

  it('昼間の持ち物は下部用に定期更新し、20時に取り直して上部にも出す', async () => {
    clock('19:55')
    const { calls, item } = serve()
    item.checked = true
    const reads = () => calls.filter((c) => c.key === prep).length
    await act(async () => {
      render(<HeroWithProgress />)
    })
    await act(async () => vi.advanceTimersByTimeAsync(4 * 60_000))
    expect(reads()).toBe(2)
    expect(screen.getByLabelText('準備件数')).toHaveTextContent('1')
    expect(screen.queryByText('準備できた！')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '明日の準備' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /9:00 遠足.*帽子/ })).not.toBeInTheDocument()

    item.checked = false
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(reads()).toBe(3)
    expect(screen.getByLabelText('準備件数')).toHaveTextContent('0')
    const hero = screen.getByRole('region', { name: /ホーム/ })
    expect(hero).toHaveTextContent(/明日の持ち物\s*あと\s*1\s*つ/)
    expect(hero).toHaveTextContent(/明日.*?9:00\s*予定あり/)
    expect(hero).not.toHaveTextContent('お買い物')
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(reads()).toBe(4)
  })

  it('最後のチェックの保存中は残り1つ。成功後に達成を表示し、深夜0時に消す', async () => {
    clock('23:59')
    const { item, calls } = serve()
    await act(async () => {
      render(<HeroWithProgress />)
    })
    expect(calls.filter((c) => c.key === prep)).toHaveLength(1)
    expect(screen.getByLabelText('準備件数')).toHaveTextContent('0')
    const box = screen.getByRole('checkbox', { name: /9:00 遠足.*帽子/ })
    const hero = screen.getByRole('region', { name: /ホーム/ })
    let finish!: (response: Response) => void
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
    )
    fireEvent.click(box)
    expect(box).toBeChecked()
    expect(screen.getByLabelText('準備件数')).toHaveTextContent('1')
    expect(hero).toHaveTextContent(/あと\s*1\s*つ/)
    expect(hero).not.toHaveTextContent('準備できた！')

    item.checked = true
    await act(async () => finish(Response.json({ ok: true })))
    expect(hero).toHaveTextContent('準備できた！')
    expect(screen.getByLabelText('準備件数')).toHaveTextContent('1')
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(screen.getByRole('region', { name: /ホーム/ })).not.toHaveTextContent('準備できた！')
    expect(screen.getByLabelText('準備件数')).toHaveTextContent('0')
    expect(calls.filter((c) => c.key === 'GET /api/prep/event-items?date=2026-12-21')).toHaveLength(
      1,
    )
    expect(screen.queryByRole('checkbox', { name: /9:00 遠足.*帽子/ })).not.toBeInTheDocument()
  })
})
