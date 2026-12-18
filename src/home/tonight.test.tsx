import '@testing-library/jest-dom/vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import { HomeTonight } from './HomeTonight'
import { type HeroInput, pickHero } from './heroPick'
import { useTonight } from './useTonight'

/* 夜の明日の持ち物（U2-2。home-u2.md の 6章） */

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('主役 4（pickHero）', () => {
  const T = 1_800_000_000
  const base = (o: Partial<HeroInput>): HeroInput => ({
    now: T,
    car: { kind: 'ok', list: [] },
    conflicts: 0,
    allergy: false,
    nameOf: () => 'はな',
    ...o,
  })

  it('残りがあれば「明日の持ち物 あと n つ」、0 なら「準備できた！」。押すと欄へ', () => {
    expect(pickHero(base({ prep: { total: 4, remaining: 2 } }))).toMatchObject({
      kind: '4',
      lines: ['明日の持ち物'],
      lead: 'あと',
      big: '2',
      after: 'つ',
      target: { kind: 'prep' },
    })
    expect(pickHero(base({ prep: { total: 4, remaining: 0 } }))).toMatchObject({
      kind: '4',
      lines: ['明日の準備', 'できた！'],
      tone: 'done',
    })
  })

  it('0件・取得中・失敗（null）では出さない。警告と直近の車の予約が優先', () => {
    expect(pickHero(base({ prep: { total: 0, remaining: 0 } })).kind).toBe('6')
    expect(pickHero(base({ prep: null })).kind).toBe('6')
    expect(pickHero(base({ prep: { total: 3, remaining: 1 }, conflicts: 1 })).kind).toBe('1a')
    expect(pickHero(base({ prep: { total: 3, remaining: 1 }, allergy: true })).kind).toBe('1b')
    const now = { id: 'c', mine: false, reservedBy: 'm2', startAt: T - 60, endAt: T + 600 }
    expect(
      pickHero(base({ prep: { total: 3, remaining: 1 }, car: { kind: 'ok', list: [now] } })).kind,
    ).toBe('2')
    const soon = { id: 'c', mine: false, reservedBy: 'm2', startAt: T + 600, endAt: T + 3600 }
    expect(
      pickHero(base({ prep: { total: 3, remaining: 1 }, car: { kind: 'ok', list: [soon] } })).kind,
    ).toBe('3')
  })

  it('補足は明日の最初の予定（時間帯のみは「予定あり」）', () => {
    const day0 = Math.floor((T + 9 * 3600) / 86400) * 86400 - 9 * 3600
    const h = pickHero(
      base({
        prep: { total: 3, remaining: 1 },
        events: [
          {
            id: 'b',
            startAt: day0 + 86400 + 9 * 3600,
            endAt: day0 + 86400 + 10 * 3600,
            allDay: false,
            title: null,
          },
          {
            id: 'p',
            startAt: day0 + 86400 + 11 * 3600,
            endAt: day0 + 86400 + 13 * 3600,
            allDay: false,
            title: '公園',
          },
        ],
      }),
    )
    expect(h.support).toMatchObject({ label: '明日の最初の予定', value: '9:00　予定あり' })
    expect(JSON.stringify(h)).not.toMatch(/送迎|出発|返却/)
  })
})

function Harness() {
  const t = useTonight()
  return <HomeTonight tonight={t} />
}

describe('明日の準備の欄（HomeTonight）', () => {
  const item = (id: string, title: string, checked = false) => ({
    id,
    memberId: null,
    kind: 'item' as const,
    title,
    checked,
  })
  function serve(opts: {
    items: unknown[]
    patch?: (id: string) => Response
    next?: () => unknown[]
  }) {
    let reads = 0
    const calls = route({
      'GET /api/prep/items': () => {
        reads += 1
        return Response.json({ items: reads > 1 && opts.next ? opts.next() : opts.items })
      },
      'PATCH /api/prep/items/a': () => opts.patch?.('a') ?? Response.json({ ok: true }),
      'PATCH /api/prep/items/b': () => opts.patch?.('b') ?? Response.json({ ok: true }),
      'PATCH /api/prep/items/c': () => opts.patch?.('c') ?? Response.json({ ok: true }),
      'GET /api/family': () => Response.json({ members: [] }),
      'GET /api/events': () => Response.json({ events: [] }),
      'GET /api/weather': () => Response.json({ days: [] }),
    })
    return calls
  }

  it('まだの物を最大3件出し、残りは「ほか n 件」。進み具合を読み上げる', async () => {
    serve({
      items: [
        item('a', '水筒', true),
        item('b', '傘'),
        item('c', '連絡帳'),
        item('d', '印鑑'),
        item('e', '体操着'),
      ],
    })
    render(<Harness />)
    expect(await screen.findByText('傘')).toBeInTheDocument()
    expect(screen.getByText('連絡帳')).toBeInTheDocument()
    expect(screen.getByText('印鑑')).toBeInTheDocument()
    expect(screen.queryByText('体操着')).not.toBeInTheDocument()
    expect(screen.queryByText('水筒')).not.toBeInTheDocument()
    expect(screen.getByText('明日の持ち物は、あと4つです')).toBeInTheDocument()
  })

  it('押した瞬間に見た目を変え、失敗したら戻して「保存できませんでした」（最後の1件でも達成にしない）', async () => {
    const user = userEvent.setup()
    serve({
      items: [item('a', '水筒', true), item('b', '傘')],
      patch: () => Response.json({ error: { message: 'だめ' } }, { status: 500 }),
    })
    render(<Harness />)
    const box = await screen.findByRole('checkbox', { name: /傘/ })
    await user.click(box)
    expect(await screen.findByRole('alert')).toHaveTextContent('保存できませんでした')
    expect(screen.getByRole('checkbox', { name: /傘/ })).not.toBeChecked()
    expect(screen.queryByText(/準備できた！/)).not.toBeInTheDocument()
    expect(screen.getByText('明日の持ち物は、あと1つです')).toBeInTheDocument()
  })

  it('最後の1件の保存が成功したら「準備できた！」。保存の前に始まった取り直しが後から届いても、残数は戻らない', async () => {
    const user = userEvent.setup()
    let reads = 0
    let late: (r: Response) => void = () => {}
    const old = [item('a', '水筒', true), item('b', '傘')]
    route({
      'GET /api/prep/items': () => {
        reads += 1
        // 2回目（保存の前に始まった取り直し）は、保存の後に古い値で届く
        if (reads === 2) return new Promise<Response>((r) => (late = r)) as unknown as Response
        if (reads >= 3)
          return Response.json({ items: [item('a', '水筒', true), item('b', '傘', true)] })
        return Response.json({ items: old })
      },
      'PATCH /api/prep/items/b': () => Response.json({ ok: true }),
      'GET /api/family': () => Response.json({ members: [] }),
      'GET /api/events': () => Response.json({ events: [] }),
      'GET /api/weather': () => Response.json({ days: [] }),
    })
    render(<Harness />)
    const box = await screen.findByRole('checkbox', { name: /傘/ })
    window.dispatchEvent(new Event('online')) // 取り直しが始まる（2回目）
    await user.click(box)
    expect(await screen.findByText(/準備できた！/)).toBeInTheDocument()
    late(Response.json({ items: old }))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByText(/準備できた！/)).toBeInTheDocument()
    expect(screen.getByText('明日の持ち物は、すべてチェック済みです')).toBeInTheDocument()
  })

  it('通信が無ければ保存せず、見た目も戻す', async () => {
    const user = userEvent.setup()
    const calls = serve({ items: [item('b', '傘')] })
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    render(<Harness />)
    await user.click(await screen.findByRole('checkbox', { name: /傘/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('通信がありません')
    expect(screen.getByRole('checkbox', { name: /傘/ })).not.toBeChecked()
    expect(calls.some((c) => c.key.startsWith('PATCH'))).toBe(false)
  })

  it('押した行は、外せるように残る（行が急に消えない）', async () => {
    const user = userEvent.setup()
    serve({
      items: [item('b', '傘'), item('c', '連絡帳')],
      next: () => [item('b', '傘', true), item('c', '連絡帳')],
    })
    render(<Harness />)
    await user.click(await screen.findByRole('checkbox', { name: /傘/ }))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /傘/ })).toBeChecked())
    expect(screen.getByText('明日の持ち物は、あと1つです')).toBeInTheDocument()
  })
})
