import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { takeHomeScroll, usePath } from '@/app/usePath'
import { startOfDay, ymdOf } from '@/schedule/date'
import type { CarView, EventView } from '@/schedule/types'
import { route } from '@/test/route'
import { HomeHero } from './HomeHero'
import { HomeSheets, relationText, type SheetTarget } from './HomeSheets'
import { HomeToday } from './HomeToday'
import { type HeroInput, pickHero } from './heroPick'

/* ホームの詳細のシート（U2-3。home-u2.md の 9章・8.2）と、主役 5 */

const now = Math.floor(Date.now() / 1000)
const S = startOfDay(ymdOf(now))
const ymd = (() => {
  const { y, m, d } = ymdOf(now)
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
})()
const MEMBERS = [
  { id: 'm1', displayName: 'いそ', color: '#3a7bd5', shortLabel: 'い' },
  { id: 'm2', displayName: 'はな', color: '#e0607e', shortLabel: 'は' },
  { id: 'm3', displayName: 'こたろう', color: '#e9a03b', shortLabel: 'こ' },
]
const detailed = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  mine: true,
  visibility: 'full',
  title: '歯医者',
  location: '駅前',
  memo: null,
  category: null,
  allDay: false,
  startAt: S + 16 * 3600,
  endAt: S + 17 * 3600,
  ownerMemberId: 'm1',
  memberIds: ['m1'],
  version: 1,
  car: { id: 'c1', startAt: S + 15.5 * 3600, endAt: S + 17 * 3600, version: 1 },
  rrule: null,
  occurrenceKey: null,
  carRule: null,
  carOff: false,
  ...over,
})
const busy = {
  id: 'b1',
  mine: false,
  visibility: 'busy',
  allDay: false,
  startAt: S + 9 * 3600,
  endAt: S + 10 * 3600,
}

function serveToday(events: unknown[]) {
  return route({
    'GET /api/kondate/status': () => Response.json({ enabled: false, ngConfirmed: false }),
    'GET /api/events': () => Response.json({ events }),
    'GET /api/todos': () => Response.json({ todos: [] }),
    'GET /api/family': () => Response.json({ members: MEMBERS }),
  })
}

function Harness({ nav }: { nav: (to: string, o?: unknown) => void }) {
  const [t, setT] = useState<SheetTarget | null>(null)
  return (
    <>
      <HomeToday onNavigate={nav} onOpenSheet={setT} />
      <HomeSheets target={t} onClose={() => setT(null)} onNavigate={nav} />
    </>
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('予定の詳細のシート', () => {
  it('行を押すと、一覧の値でその回のシートを開く（取り直さない）。本人の単発は編集へ（シートの履歴を置き換える）', async () => {
    const user = userEvent.setup()
    const calls = serveToday([detailed()])
    const nav = vi.fn()
    render(<Harness nav={nav} />)
    await user.click(await screen.findByRole('button', { name: /歯医者/ }))
    const dialog = await screen.findByRole('dialog', { name: '歯医者' })
    expect(within(dialog).getByText('駅前')).toBeInTheDocument()
    // 紐づく車は時刻の関係だけ（用途は推測しない）
    expect(within(dialog).getByText('15:30 – 17:00')).toBeInTheDocument()
    expect(within(dialog).getByText(/予定の30分前から/)).toBeInTheDocument()
    // 予定 ID で取り直していない
    expect(calls.some((c) => /\/api\/events\/e1/.test(c.key))).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: /この予定を編集する/ }))
    expect(nav).toHaveBeenCalledWith(`/schedule?d=${ymd}&e=e1`, { fromHome: true, replace: true })
  })

  it('本人の繰り返しは、その日を開くだけ（回の識別子を URL に載せない）。紐づく車も出さない', async () => {
    const user = userEvent.setup()
    serveToday([detailed({ rrule: 'FREQ=WEEKLY', occurrenceKey: S + 16 * 3600 })])
    const nav = vi.fn()
    render(<Harness nav={nav} />)
    await user.click(await screen.findByRole('button', { name: /歯医者/ }))
    const dialog = await screen.findByRole('dialog', { name: '歯医者' })
    expect(within(dialog).queryByText('紐づく車の予約')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /この日の回を開く/ }))
    expect(nav).toHaveBeenCalledWith(`/schedule?d=${ymd}`, { fromHome: true, replace: true })
  })

  it('時間帯のみの予定は「予定あり」と時刻だけ。件名・人は出さない', async () => {
    const user = userEvent.setup()
    serveToday([busy])
    render(<Harness nav={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /予定あり/ }))
    const dialog = await screen.findByRole('dialog', { name: '予定あり' })
    expect(within(dialog).getByText('9:00 – 10:00')).toBeInTheDocument()
    for (const m of MEMBERS)
      expect(within(dialog).queryByText(m.displayName)).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /編集/ })).not.toBeInTheDocument()
  })

  it('閉じるボタンは戻る操作として閉じ、後ろの画面の固定を戻す', async () => {
    const user = userEvent.setup()
    serveToday([detailed()])
    render(<Harness nav={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /歯医者/ }))
    await screen.findByRole('dialog')
    expect(document.body.style.position).toBe('fixed')
    expect(window.history.state).toMatchObject({ ouchiSheet: true })
    await user.click(screen.getByRole('button', { name: '閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    // 固定を戻すのは描画の後（effect の片付け）なので、戻るまで待つ
    await waitFor(() => expect(document.body.style.position).toBe(''))
  })

  it('開くと is-open（位置は transform だけで動かす）。つまみを下へ 90px より大きく引くと閉じる', async () => {
    const user = userEvent.setup()
    serveToday([detailed()])
    render(<Harness nav={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /歯医者/ }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(dialog).toHaveClass('is-open'))
    expect(dialog.className).not.toMatch(/translate-y/)
    const grip = dialog.querySelector('.sheet-grip') as HTMLElement
    // 少しだけ引いて離すと閉じない
    fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(grip, { clientY: 140, pointerId: 1 })
    expect(dialog.style.transform).toBe('translateY(40px)')
    fireEvent.pointerUp(grip, { clientY: 140, pointerId: 1 })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    // 大きく引くと閉じる
    fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(grip, { clientY: 260, pointerId: 1 })
    fireEvent.pointerUp(grip, { clientY: 260, pointerId: 1 })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('動きを減らす設定では、動きの印を付けない', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce'),
      addEventListener() {},
      removeEventListener() {},
    }))
    serveToday([detailed()])
    render(<Harness nav={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /歯医者/ }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.className).not.toMatch(/sheet-motion/)
  })
})

describe('戻ったときの位置', () => {
  it('予定とやることが読み終わったら1回だけ知らせる（位置の復元は一覧が描けた後）', async () => {
    serveToday([detailed()])
    const settled = vi.fn()
    render(<HomeToday onSettled={settled} />)
    await screen.findByText('歯医者')
    await waitFor(() => expect(settled).toHaveBeenCalledTimes(1))
  })
})

describe('車の予約の詳細のシート', () => {
  const car = (over: Partial<CarView> = {}): CarView => ({
    id: 'c1',
    mine: false,
    label: '車の予約あり',
    reservedBy: 'm2',
    startAt: S + 15.5 * 3600,
    endAt: S + 17 * 3600,
    ...over,
  })
  const show = (t: SheetTarget) =>
    render(<HomeSheets target={t} onClose={() => {}} onNavigate={vi.fn()} />)

  it('家族の予約は時刻と予約者だけ（紐づく予定は出さない）', () => {
    show({
      kind: 'car',
      car: car(),
      cars: [car()],
      events: [detailed({ mine: false, ownerMemberId: 'm2' }) as EventView],
      members: MEMBERS,
      now,
    })
    const dialog = screen.getByRole('dialog', { name: '車の予約の詳細' })
    expect(within(dialog).getByText('はな')).toBeInTheDocument()
    expect(within(dialog).queryByText('紐づく予定')).not.toBeInTheDocument()
    expect(within(dialog).queryByText('歯医者')).not.toBeInTheDocument()
    expect(
      within(dialog).getByText(/車の場所や、実際に使っているかはわかりません/),
    ).toBeInTheDocument()
  })

  it('本人の単発の予定に紐づく予約だけ、予定を出す。繰り返しは出さない。続く予約も出す', () => {
    const mineCar = car({ mine: true, reservedBy: 'm1', eventId: 'e1' })
    const next = car({ id: 'c2', reservedBy: 'm2', startAt: S + 17 * 3600, endAt: S + 18 * 3600 })
    const { unmount } = show({
      kind: 'car',
      car: mineCar,
      cars: [mineCar, next],
      events: [detailed() as EventView],
      members: MEMBERS,
      now,
    })
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('歯医者')).toBeInTheDocument()
    expect(within(dialog).getByText('続く予約')).toBeInTheDocument()
    unmount()
    show({
      kind: 'car',
      car: mineCar,
      cars: [mineCar],
      events: [detailed({ rrule: 'FREQ=WEEKLY' }) as EventView],
      members: MEMBERS,
      now,
    })
    expect(screen.queryByText('歯医者')).not.toBeInTheDocument()
  })

  it('時刻の関係の文', () => {
    const e = detailed() as Parameters<typeof relationText>[1]
    expect(relationText({ startAt: e.startAt - 1800, endAt: e.endAt + 3600 }, e)).toBe(
      '予定の30分前から・予定の1時間後まで',
    )
    expect(relationText({ startAt: e.startAt, endAt: e.endAt }, e)).toBe('予定と同じ時間')
  })
})

describe('主役を押す（HomeHero）', () => {
  const serve = (reservations: unknown[], events: unknown[] = []) =>
    route({
      'GET /api/family': () => Response.json({ members: MEMBERS }),
      'GET /api/weather': () => Response.json({ current: null }),
      'GET /api/car': () => Response.json({ reservations }),
      'GET /api/car/conflicts': () => Response.json({ conflicts: [] }),
      'GET /api/events': () => Response.json({ events }),
      'GET /api/kondate/home': () =>
        Response.json({ error: { code: 'kondate_closed', message: 'x' } }, { status: 403 }),
    })

  it('次の予約まで60分以内なら「詳しく」でその予約のシートを開く', async () => {
    const user = userEvent.setup()
    const r = {
      id: 'c9',
      mine: false,
      label: '車の予約あり',
      reservedBy: 'm2',
      startAt: now + 20 * 60,
      endAt: now + 80 * 60,
    }
    serve([r])
    const open = vi.fn()
    render(<HomeHero onOpenSheet={open} onNavigate={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /詳しく/ }))
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'car', car: expect.objectContaining({ id: 'c9' }) }),
    )
  })

  it('補足カードの時刻と名前は、それぞれまとまりで折る', async () => {
    serve([
      {
        id: 'c9',
        mine: false,
        label: '車の予約あり',
        reservedBy: 'm2',
        startAt: now + 20 * 60,
        endAt: now + 80 * 60,
      },
    ])
    render(<HomeHero onOpenSheet={vi.fn()} onNavigate={vi.fn()} />)
    const name = await screen.findByText('はな')
    expect(name.tagName).toBe('SPAN')
    expect(name).toHaveClass('inline-block')
  })

  it('取得中・失敗の主役は押せない（› を付けない）', async () => {
    route({})
    render(<HomeHero onOpenSheet={vi.fn()} onNavigate={vi.fn()} />)
    expect(await screen.findByText('られません')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /詳しく/ })).not.toBeInTheDocument()
  })

  it('3時間以内の予定は主役 5 で、押すとその予定のシート', async () => {
    const user = userEvent.setup()
    const t = Math.floor(Date.now() / 1000)
    serve([], [detailed({ startAt: t + 90 * 60, endAt: t + 150 * 60, car: null, title: 'ピアノ' })])
    const open = vi.fn()
    render(<HomeHero onOpenSheet={open} onNavigate={vi.fn()} />)
    expect(await screen.findByText('次の予定')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /ピアノ/ }))
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'event', event: expect.objectContaining({ id: 'e1' }) }),
    )
  })
})

describe('主役 5（pickHero）', () => {
  const T = 1_800_000_000
  const base = (o: Partial<HeroInput>): HeroInput => ({
    now: T,
    car: { kind: 'ok', list: [] },
    conflicts: 0,
    allergy: false,
    nameOf: () => '',
    ...o,
  })
  const ev = (o: Record<string, unknown>) => ({
    id: 'e',
    startAt: T + 3600,
    endAt: T + 7200,
    allDay: false,
    title: 'ピアノ' as string | null,
    ...o,
  })

  it('3時間以内の予定は 5。時間帯のみは「予定あり」で件名を出さない。終日と3時間より先は 6', () => {
    expect(pickHero(base({ events: [ev({})] }))).toMatchObject({
      kind: '5',
      lines: ['次の予定'],
      by: 'ピアノ',
      target: { kind: 'event', id: 'e' },
    })
    const b = pickHero(base({ events: [ev({ title: null })] }))
    expect(b).toMatchObject({ kind: '5', lines: ['予定あり'] })
    expect(b.by).toBeUndefined()
    expect(pickHero(base({ events: [ev({ allDay: true })] })).kind).toBe('6')
    expect(pickHero(base({ events: [ev({ startAt: T + 3 * 3600 + 1 })] })).kind).toBe('6')
  })

  it('直近の車の予約（3）が 5 より優先', () => {
    const soonCar = { id: 'c', mine: false, reservedBy: 'm2', startAt: T + 600, endAt: T + 3600 }
    expect(pickHero(base({ car: { kind: 'ok', list: [soonCar] }, events: [ev({})] })).kind).toBe(
      '3',
    )
  })
})

function Nav({ to, fromHome }: { to: string; fromHome?: boolean }) {
  const [path, navigate] = usePath()
  return (
    <button type="button" onClick={() => navigate(to, { fromHome })}>
      {path}
    </button>
  )
}

describe('道案内（usePath）', () => {
  it('同じパスでも検索条件が変われば進む。ホームから移ると位置を残し、戻ったときに1回だけ渡す', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    Object.defineProperty(window, 'scrollY', { value: 640, configurable: true })
    render(<Nav to="/schedule?d=2026-12-19&new=1" fromHome />)
    await user.click(screen.getByRole('button'))
    expect(window.location.pathname + window.location.search).toBe('/schedule?d=2026-12-19&new=1')
    expect(window.history.state).toEqual({ fromHome: true })
    expect(takeHomeScroll()).toBe(640)
    expect(takeHomeScroll()).toBeNull()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })
})
