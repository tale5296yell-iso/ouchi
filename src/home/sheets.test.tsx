import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { takeHomeScroll, usePath } from '@/app/usePath'
import { carTimeLabel, dateInput, startOfDay, ymdOf } from '@/schedule/date'
import type { CarView, EventView } from '@/schedule/types'
import { route } from '@/test/route'
import { HomeSheets, relationText, type SheetTarget } from './HomeSheets'
import { type HeroInput, pickHero } from './heroPick'
import { HomeHero, HomeToday, homeResponse } from './homeFixture'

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

function serveToday(events: unknown[], members = MEMBERS) {
  return route({
    'GET /api/kondate/status': () => Response.json({ enabled: false, ngConfirmed: false }),
    'GET /api/home/schedule': () => homeResponse(events),
    'GET /api/todos': () => Response.json({ todos: [] }),
    'GET /api/family': () => Response.json({ members }),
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
    // 旧形式の car があっても、応答の組にない車は出さない
    expect(within(dialog).queryByText('紐づく車の予約')).not.toBeInTheDocument()
    // 予定 ID で取り直していない
    expect(calls.some((c) => /\/api\/events\/e1/.test(c.key))).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: /この予定を編集する/ }))
    expect(nav).toHaveBeenCalledWith(`/schedule?d=${ymd}&e=e1`, { fromHome: true, replace: true })
  })

  it('今日の予定と詳細の参加者は家族の登録順で並べ、一覧にいない人は出さない', async () => {
    const user = userEvent.setup()
    serveToday(
      [detailed({ memberIds: ['m1', 'm3', 'unknown'] })],
      [MEMBERS[2], MEMBERS[0], MEMBERS[1]],
    )
    render(<Harness nav={vi.fn()} />)
    const row = await screen.findByRole('button', { name: /歯医者.*こたろう/ })
    expect(row).toHaveTextContent(/こたろう.*いそ/)
    expect(row).not.toHaveTextContent(/はな|unknown/)
    await user.click(row)
    const dialog = await screen.findByRole('dialog', { name: '歯医者' })
    const who = within(dialog).getByText('だれの予定').nextElementSibling
    expect(who).toHaveTextContent(/こたろう.*いそ/)
    expect(who).not.toHaveTextContent(/はな|unknown/)
  })

  it('本人の繰り返しは、その日を開くだけ。組にない車も出さない', async () => {
    const user = userEvent.setup()
    serveToday([detailed({ recurring: true })])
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

  it('組がなければ家族の予約は時刻と予約者だけ', () => {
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

  it('本人の単発は指定された組なら編集できる。予定 ID だけでは関連付けない', () => {
    const mineCar = car({ mine: true, reservedBy: 'm1', eventId: 'e1' })
    const next = car({ id: 'c2', reservedBy: 'm2', startAt: S + 17 * 3600, endAt: S + 18 * 3600 })
    const { unmount } = show({
      kind: 'car',
      car: mineCar,
      cars: [mineCar, next],
      pair: { event: detailed() as EventView, car: mineCar },
      events: [detailed() as EventView],
      members: MEMBERS,
      now,
    })
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('歯医者')).toBeInTheDocument()
    expect(within(dialog).getByText('続く予約')).toBeInTheDocument()
    expect(within(dialog).getByText('紐づく予定を編集する')).toBeInTheDocument()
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

  it('家族の内容共有は明示された同じ組だけ、両側から読める。編集は出さない', () => {
    const event = detailed({ mine: false, ownerMemberId: 'm2' }) as EventView
    const c = car()
    const pair = { event, car: c }
    const { rerender } = show({ kind: 'event', event, pair, members: MEMBERS, now })
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('15:30 – 17:00')).toBeInTheDocument()
    expect(within(dialog).getByText(/予定の30分前から/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /編集/ })).not.toBeInTheDocument()
    const target = { kind: 'car' as const, car: c, cars: [c], pair, members: MEMBERS, now }
    rerender(<HomeSheets target={target} onClose={() => {}} onNavigate={vi.fn()} />)
    expect(within(dialog).getByText('歯医者')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /編集/ })).not.toBeInTheDocument()
    // 別の応答で同じ ID・時刻が来ても前の組を当てはめない
    rerender(<HomeSheets target={{ ...target, car: car() }} onClose={() => {}} />)
    expect(within(dialog).queryByText('歯医者')).not.toBeInTheDocument()
  })

  it('深夜をまたぐ組では相手の日を示し、繰り返しはその日の予定を開く', async () => {
    const event = detailed({ recurring: true, startAt: S + 87000, endAt: S + 90000 }) as EventView
    const c = car({ mine: true, startAt: S + 85200, endAt: S + 91800 })
    const pair = { event, car: c }
    const nav = vi.fn()
    const { rerender } = show({ kind: 'event', event, pair, members: MEMBERS, now })
    expect(screen.getByText('今日 23:40 – 明日 1:30')).toBeInTheDocument()
    rerender(
      <HomeSheets
        target={{ kind: 'car', car: c, cars: [c], pair, members: MEMBERS, now }}
        onClose={() => {}}
        onNavigate={nav}
      />,
    )
    expect(screen.getByText(/明日 0:10/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /編集/ })).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: /紐づく予定の日を開く/ }))
    expect(nav).toHaveBeenCalledWith(`/schedule?d=${dateInput(event.startAt)}`, {
      fromHome: true,
      replace: true,
    })
  })

  it('共有が縮小したら即座に詳細と履歴を破棄し、画面固定を戻す', async () => {
    window.history.replaceState({ home: true }, '', '/')
    const root = document.createElement('div')
    root.id = 'root'
    document.body.append(root)
    const back = vi.spyOn(window.history, 'back')
    const target: SheetTarget = {
      kind: 'event',
      event: detailed() as EventView,
      members: MEMBERS,
      now,
    }
    const { rerender } = render(<HomeSheets target={target} onClose={() => {}} />, {
      container: root,
      reactStrictMode: true,
    })
    expect(document.body.style.position).toBe('fixed')
    expect(root).toHaveAttribute('inert')
    rerender(<HomeSheets target={null} discard onClose={() => {}} />)
    expect(screen.queryByText('歯医者')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.position).toBe('')
    expect(root).not.toHaveAttribute('inert')
    expect(root).not.toHaveAttribute('aria-hidden')
    await waitFor(() => expect(window.history.state).toEqual({ home: true }))
    rerender(<HomeSheets target={null} onClose={() => {}} />)
    expect(screen.queryByText('歯医者')).not.toBeInTheDocument()
    expect(back).toHaveBeenCalledTimes(1)
  })

  it('別の履歴が最上位なら破棄しても戻さない', async () => {
    const back = vi.spyOn(window.history, 'back')
    const { rerender } = show({
      kind: 'event',
      event: detailed() as EventView,
      members: MEMBERS,
      now,
    })
    window.history.pushState({ ouchiSheet: true, ouchiSheetId: 'other' }, '')
    rerender(<HomeSheets target={null} discard onClose={() => {}} />)
    await Promise.resolve()
    expect(back).not.toHaveBeenCalled()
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
      'GET /api/car/conflicts': () => Response.json({ conflicts: [] }),
      'GET /api/home/schedule': () => homeResponse(events, reservations),
      'GET /api/kondate/home': () =>
        Response.json({ error: { code: 'kondate_closed', message: 'x' } }, { status: 403 }),
    })

  it('予約中は下の帯に次の予約者を表示し、今と次で別々の予約を開く', async () => {
    vi.spyOn(Date, 'now').mockReturnValue((S + 12 * 3600) * 1000)
    const user = userEvent.setup()
    const midnight = S + 24 * 3600
    const current = {
      id: 'current',
      mine: true,
      label: '車の予約あり',
      reservedBy: 'm1',
      startAt: S,
      endAt: midnight,
    }
    const next = {
      ...current,
      id: 'next',
      mine: false,
      reservedBy: 'm2',
      startAt: midnight + 9.5 * 3600,
      endAt: midnight + 11.5 * 3600,
    }
    serve([next, current])
    const open = vi.fn()
    render(<HomeHero onOpenSheet={open} />)
    const strip = await screen.findByRole('button', { name: /次の車の予約.*予約者.*はな/ })
    const active = screen.getByRole('button', { name: /車の予約中.*予約者.*自分/ })
    expect(active).toHaveTextContent(/明日\s*0:00\s*まで/)
    expect(active.querySelector('svg text')).toHaveTextContent('い')
    expect(active).not.toHaveTextContent('はな')
    expect(strip).toHaveClass('hero-reservation-strip')
    expect(strip).toHaveTextContent(/明日\s*9:30\s*–\s*11:30/)
    expect(strip.querySelector('svg text')).toHaveTextContent('は')
    expect(strip).not.toHaveTextContent('自分')
    await user.click(active)
    await user.click(strip)
    expect(open).toHaveBeenNthCalledWith(1, expect.objectContaining({ kind: 'car', car: current }))
    expect(open).toHaveBeenNthCalledWith(2, expect.objectContaining({ kind: 'car', car: next }))
  })

  it('車があるときは左上のカードから次の予約を開き、予約者が非公開なら名前やアイコンを出さない', async () => {
    const user = userEvent.setup()
    const next = {
      id: 'next',
      mine: false,
      label: '車の予約あり',
      reservedBy: null,
      startAt: now + 7200,
      endAt: now + 10800,
    }
    serve([next])
    const open = vi.fn()
    render(<HomeHero onOpenSheet={open} />)
    const card = await screen.findByRole('button', { name: /次の車の予約/ })
    expect(screen.getByRole('img', { name: '家と車の絵' })).toBeVisible()
    expect(card).toHaveClass('hero-reservation-compact')
    expect(card).toHaveTextContent('家族')
    expect(card).not.toHaveTextContent(/自分|いそ|はな|こたろう/)
    expect(card.querySelector('svg[viewBox="0 0 64 64"]')).toBeNull()
    await user.click(card)
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ kind: 'car', car: next }))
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
    const button = await screen.findByRole('button', { name: /詳しく/ })
    expect(
      within(screen.getByRole('region', { name: /^ホーム/ })).getAllByRole('button'),
    ).toHaveLength(1)
    await user.click(button)
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'car', car: expect.objectContaining({ id: 'c9' }) }),
    )
  })

  it('60分以内の予約の時刻と名前はそれぞれ別の行で折る', async () => {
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
    const name = await screen.findByText('予約者 はな')
    expect(name).toHaveClass('wrap-anywhere')
    const time = carTimeLabel(now + 20 * 60, now + 80 * 60)
    expect(screen.getByText((value) => value.endsWith(time))).toHaveClass('block')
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
    <button type="button" onClick={() => navigate(to, { fromHome, todosExpanded: true })}>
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
    expect(takeHomeScroll()).toEqual({ y: 640, expanded: true })
    expect(takeHomeScroll()).toBeNull()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })
})
