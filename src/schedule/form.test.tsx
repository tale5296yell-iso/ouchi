import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import { clearEventCache, forCache, loadMonth, saveMonth } from './cache'
import { calendarResponse } from './calendarFixture'
import { DAY, monthGrid, startOfDay } from './date'
import { SchedulePage } from './SchedulePage'
import type { DetailedEvent } from './types'

/* 予定の追加・編集・削除、家族の予定の詳細、端末の控え（PR 2-3） */

const TODAY = { y: 2026, m: 12, d: 19 }
const S = startOfDay(TODAY)
const GRID = monthGrid(2026, 12)
const MEMBERS = [
  { id: 'm1', displayName: 'いそ', color: '#3a7bd5', shortLabel: 'い' },
  { id: 'm2', displayName: 'はな', color: '#e0607e', shortLabel: 'は' },
  { id: 'm3', displayName: 'こたろう', color: '#e9a03b', shortLabel: 'こ' },
]
const mine = (over: Partial<DetailedEvent> = {}): DetailedEvent => ({
  id: 'e1',
  mine: true,
  visibility: 'full',
  title: 'スイミング',
  location: 'プール',
  memo: null,
  category: null,
  allDay: false,
  startAt: S + 14 * 3600,
  endAt: S + 15 * 3600,
  ownerMemberId: 'm1',
  memberIds: ['m3'],
  version: 1,
  ...over,
})

function serve(
  extra: Record<string, (init?: RequestInit) => Response> = {},
  events: unknown[] = [],
) {
  return route({
    'GET /api/events': () => calendarResponse(events),
    'GET /api/family': () => Response.json({ members: MEMBERS }),
    ...extra,
  })
}

describe('予定の追加', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('定型の予定と所要時間は選んだ家族・共有範囲を保ち、翌日までの時刻にも合わせる', async () => {
    const user = userEvent.setup()
    serve()
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    await user.click(screen.getByLabelText('こたろう'))
    await user.click(screen.getByLabelText('完全非公開'))
    await user.click(screen.getByRole('button', { name: /送迎/ }))
    expect(screen.getByLabelText('件名')).toHaveValue('送迎')
    expect(screen.getByLabelText('終わりの時刻')).toHaveValue('10:30')
    await user.clear(screen.getByLabelText('始まりの時刻'))
    await user.type(screen.getByLabelText('始まりの時刻'), '23:45')
    expect(screen.getByLabelText('終わりの日')).toHaveValue('2026-12-20')
    expect(screen.getByLabelText('終わりの時刻')).toHaveValue('00:15')
    await user.click(screen.getByRole('button', { name: '1時間' }))
    expect(screen.getByLabelText('終わりの時刻')).toHaveValue('00:45')
    expect(screen.getByLabelText('完全非公開')).toBeChecked()
    expect(screen.getByLabelText('こたろう')).toBeChecked()
    expect(screen.getByLabelText('車を使う')).not.toBeChecked()
    expect(screen.queryByRole('button', { name: /通院/ })).not.toBeInTheDocument()
  })

  it('終わりを手動で決めた後は所要時間を解除し、詳細を閉じても入力を残す', async () => {
    const user = userEvent.setup()
    serve()
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    const half = screen.getByRole('button', { name: '30分' })
    await user.click(half)
    expect(half).toHaveAttribute('aria-pressed', 'true')
    await user.clear(screen.getByLabelText('終わりの時刻'))
    await user.type(screen.getByLabelText('終わりの時刻'), '10:50')
    expect(half).toHaveAttribute('aria-pressed', 'false')
    const more = screen.getByText('場所・メモ・繰り返し・通知')
    expect(more.closest('details')).not.toHaveAttribute('open')
    await user.click(more)
    await user.type(screen.getByLabelText('メモ'), '持ち物')
    await user.click(more)
    expect(screen.getByLabelText('メモ')).toHaveValue('持ち物')
  })

  it('選んだ日に追加でき、送る中身は日本時間の整数の時刻', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('この日の予定はありません。')
    await user.click(screen.getByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), ' 歯医者 ')
    await user.clear(screen.getByLabelText('始まりの時刻'))
    await user.type(screen.getByLabelText('始まりの時刻'), '13:30')
    await user.clear(screen.getByLabelText('終わりの時刻'))
    await user.type(screen.getByLabelText('終わりの時刻'), '14:00')
    await user.click(screen.getByLabelText('こたろう'))
    await user.click(screen.getByLabelText(/時間帯のみ共有/))
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.find((c) => c.key === 'POST /api/events')?.body).toEqual({
      title: '歯医者',
      allDay: false,
      startAt: S + 13.5 * 3600,
      endAt: S + 14 * 3600,
      location: null,
      memo: null,
      visibility: 'busy',
      memberIds: ['m3'],
      car: null,
      rrule: null,
    })
  })

  it('終日は、終わりの日の翌日0時までで送る', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), '旅行')
    await user.click(screen.getByLabelText('終日'))
    await user.clear(screen.getByLabelText('終わりの日'))
    await user.type(screen.getByLabelText('終わりの日'), '2026-12-20')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.find((c) => c.key === 'POST /api/events')?.body).toMatchObject({
      allDay: true,
      startAt: S,
      endAt: S + 2 * 86400,
      car: null,
    })
  })

  it('終わりが始まりより前なら送らない', async () => {
    const user = userEvent.setup()
    const calls = serve()
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), 'x')
    await user.clear(screen.getByLabelText('終わりの時刻'))
    await user.type(screen.getByLabelText('終わりの時刻'), '09:00')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(screen.getByRole('alert')).toHaveTextContent('終わりは始まりより後にしてください')
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false)
  })

  it('通信が無いときは保存せず、入力を残す', async () => {
    const user = userEvent.setup()
    serve({
      'POST /api/events': () => {
        throw new TypeError('Failed to fetch')
      },
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), '歯医者')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('通信が戻ったら保存してください')
    expect(screen.getByLabelText('件名')).toHaveValue('歯医者')
  })

  it('サーバーのエラーでも入力を残し、もう一度押せる', async () => {
    const user = userEvent.setup()
    let n = 0
    serve({
      'POST /api/events': () =>
        ++n === 1
          ? Response.json({ error: { message: 'サーバーでエラーが起きました' } }, { status: 500 })
          : Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), '歯医者')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('保存できませんでした')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('heading', { name: '2026年12月' })).toBeInTheDocument()
  })
})

describe('予定の編集と削除', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('自分の予定を押すと、今の内容でフォームが開き、版を付けて送る', async () => {
    const user = userEvent.setup()
    const calls = serve(
      { 'PATCH /api/events/e1': () => Response.json({ event: mine({ version: 2 }) }) },
      [mine()],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    expect(screen.getByLabelText('件名')).toHaveValue('スイミング')
    expect(screen.getByLabelText('始まりの時刻')).toHaveValue('14:00')
    await user.clear(screen.getByLabelText('件名'))
    await user.type(screen.getByLabelText('件名'), '水泳')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.find((c) => c.key === 'PATCH /api/events/e1')?.body).toMatchObject({
      title: '水泳',
      version: 1,
      memberIds: ['m3'],
    })
  })

  it('版の不一致では上書きせず、最新で編集し直せる', async () => {
    const user = userEvent.setup()
    const latest = mine({ title: 'スイミング（変更）', version: 2 })
    const calls = serve(
      {
        'PATCH /api/events/e1': () =>
          Response.json({ error: { message: '変わりました' }, event: latest }, { status: 409 }),
      },
      [mine()],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('上書きしていません')
    expect(screen.getByRole('button', { name: '保存する' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '最新の内容で編集し直す' }))
    expect(screen.getByLabelText('件名')).toHaveValue('スイミング（変更）')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    const patches = calls.filter((c) => c.key === 'PATCH /api/events/e1')
    expect(patches[1]?.body).toMatchObject({ version: 2 })
  })

  it('消すときは確かめてから、版を付けて消す', async () => {
    const user = userEvent.setup()
    const calls = serve({ 'DELETE /api/events/e1': () => Response.json({ ok: true }) }, [mine()])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: 'この予定を消す' }))
    await user.click(screen.getByRole('button', { name: '消す' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.some((c) => c.key === 'DELETE /api/events/e1?version=1')).toBe(true)
  })

  it('家族の予定は詳細だけ（フォームを開かない）。全文を出す', async () => {
    const user = userEvent.setup()
    const memo = '持ち物：水着\nタオル'
    serve({}, [
      mine({
        mine: false,
        version: undefined,
        ownerMemberId: 'm2',
        memberIds: ['m3', 'm1', 'm2'],
        memo,
      }),
    ])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    expect(screen.queryByLabelText('件名')).not.toBeInTheDocument()
    expect(screen.getByText('はな')).toBeInTheDocument()
    expect(screen.getByText('いそ、はな、こたろう')).toBeInTheDocument()
    expect(screen.getByText(/タオル/)).toBeInTheDocument()
    expect(screen.getByText(/変えられるのは、登録した人だけです/)).toBeInTheDocument()
  })
})

describe('自分への通知', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('新しい予定で選ぶと、保存の後に通知を保存する', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
      'PUT /api/notify/reminders/e1': () => Response.json({ minutesBefore: 15 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('この日の予定はありません。')
    await user.click(screen.getByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), '歯医者')
    await user.click(screen.getByText('場所・メモ・繰り返し・通知'))
    await user.selectOptions(screen.getByLabelText('自分への通知'), '15分前')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    const keys = calls.map((c) => c.key)
    expect(keys.indexOf('PUT /api/notify/reminders/e1')).toBeGreaterThan(
      keys.indexOf('POST /api/events'),
    )
    expect(calls.find((c) => c.key === 'PUT /api/notify/reminders/e1')?.body).toEqual({
      minutesBefore: 15,
    })
  })

  it('選ばなければ、通知は保存しない。終日の予定は前の日の21時などを選べる', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('この日の予定はありません。')
    await user.click(screen.getByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), '遠足')
    await user.click(screen.getByLabelText('終日'))
    await user.click(screen.getByText('場所・メモ・繰り返し・通知'))
    expect(screen.getByRole('option', { name: '前の日の21時' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.some((c) => c.key.includes('/notify/'))).toBe(false)
  })

  it('家族の予定の詳細で、自分の分を選ぶとすぐ保存する', async () => {
    const user = userEvent.setup()
    const calls = serve(
      {
        'GET /api/notify/reminders/e1': () => Response.json({ minutesBefore: null }),
        'PUT /api/notify/reminders/e1': () => Response.json({ minutesBefore: 30 }),
      },
      [mine({ mine: false, version: undefined, ownerMemberId: 'm2' })],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.selectOptions(await screen.findByLabelText('自分への通知'), '30分前')
    await screen.findByText('保存しました')
    expect(calls.find((c) => c.key === 'PUT /api/notify/reminders/e1')?.body).toEqual({
      minutesBefore: 30,
    })
  })
})

describe('端末の控え', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('ほかの家族の予定は、内容まで共有でも時間だけにして残す', () => {
    const theirs = mine({ id: 'x', mine: false, version: undefined, title: '家族の件名' })
    saveMonth('u1', GRID.from, GRID.to, [mine(), theirs], MEMBERS)
    const saved = loadMonth('u1', GRID.from, GRID.to)
    expect(JSON.stringify(saved)).not.toContain('家族の件名')
    expect(saved?.events[1]).toEqual(forCache([theirs])[0])
    expect(saved?.events[0]).toMatchObject({ title: 'スイミング' })
  })

  it('月を読み直すと丸ごと置き換わり、来なかった予定は消える', () => {
    saveMonth('u1', GRID.from, GRID.to, [mine()], MEMBERS)
    saveMonth('u1', GRID.from, GRID.to, [], MEMBERS)
    expect(loadMonth('u1', GRID.from, GRID.to)?.events).toEqual([])
  })

  it('同じ開始でも終わりが違う期間の控えは、別に扱う', () => {
    saveMonth('u1', GRID.from, GRID.from + 7 * 86400000, [mine()], MEMBERS)
    expect(loadMonth('u1', GRID.from, GRID.to)).toBeNull()
  })

  it('通信が無いときは、控えを時点つきで出し、追加・編集はさせない', async () => {
    saveMonth('u1', GRID.from, GRID.to, [mine()], MEMBERS)
    route({
      'GET /api/events': () => {
        throw new TypeError('Failed to fetch')
      },
      'GET /api/family': () => {
        throw new TypeError('Failed to fetch')
      },
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    expect(await screen.findByRole('status')).toHaveTextContent('時点の内容です')
    expect(screen.getByText('スイミング')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '予定を追加' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /スイミング/ })).toBeDisabled()
  })

  it('別の人の控えは使わない。全部消せる', () => {
    saveMonth('u1', GRID.from, GRID.to, [mine()], MEMBERS)
    expect(loadMonth('u2', GRID.from, GRID.to)).toBeNull()
    clearEventCache()
    expect(loadMonth('u1', GRID.from, GRID.to)).toBeNull()
  })
})

describe('車を使う', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  async function openNew(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), 'スイミング')
    await user.clear(screen.getByLabelText('始まりの時刻'))
    await user.type(screen.getByLabelText('始まりの時刻'), '14:00')
    await user.clear(screen.getByLabelText('終わりの時刻'))
    await user.type(screen.getByLabelText('終わりの時刻'), '15:00')
    await user.click(screen.getByLabelText('車を使う'))
  }

  it('完全非公開でも車の予約と名前は家族に見えると伝え、当日0時から翌日0時まで予約する', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), '外出')
    await user.click(screen.getByLabelText('終日'))
    await user.click(screen.getByLabelText('完全非公開'))
    expect(screen.getByLabelText('車を使う')).not.toBeChecked()
    await user.click(screen.getByLabelText('車を使う'))
    expect(screen.getByRole('note')).toHaveTextContent(/車の予約.+名前.+家族/)
    expect(screen.queryByLabelText('出発')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('返却')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(calls.find((c) => c.key === 'POST /api/events')?.body).toMatchObject({
      visibility: 'private',
      allDay: true,
      startAt: S,
      endAt: S + DAY,
      car: { startAt: S, endAt: S + DAY },
    })
  })

  it('時刻ありから終日に切り替えると前後の余裕を付けず、最終日の翌日0時まで予約する', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await openNew(user)
    expect(screen.getByLabelText('出発')).toHaveValue('13:30')
    await user.click(screen.getByLabelText('終日'))
    expect(screen.getByLabelText('車を使う')).toBeChecked()
    await user.clear(screen.getByLabelText('終わりの日'))
    await user.type(screen.getByLabelText('終わりの日'), '2026-12-21')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(calls.find((c) => c.key === 'POST /api/events')?.body).toMatchObject({
      allDay: true,
      startAt: S,
      endAt: S + 3 * DAY,
      car: { startAt: S, endAt: S + 3 * DAY },
    })
  })

  it('8日間の終日予約を防ぎ、車だけ外せば予定を登録できる', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await openNew(user)
    await user.click(screen.getByLabelText('終日'))
    expect(screen.getByText('1日（24時間）')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('終わりの日'))
    await user.type(screen.getByLabelText('終わりの日'), '2026-12-26')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(screen.getByText(/期間を短くするか/)).toBeInTheDocument()
    expect(calls.some((c) => c.key === 'POST /api/events')).toBe(false)
    await user.click(screen.getByLabelText('車を使う'))
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(calls.find((c) => c.key === 'POST /api/events')?.body).toMatchObject({
      car: null,
      endAt: S + 8 * DAY,
    })
  })

  it('2日連続の終日予約を毎日繰り返すと、自分の予約が重なるので送信前に知らせる', async () => {
    const user = userEvent.setup()
    const calls = serve({})
    render(<SchedulePage userId="u1" today={TODAY} />)
    await openNew(user)
    await user.click(screen.getByLabelText('終日'))
    await user.clear(screen.getByLabelText('終わりの日'))
    await user.type(screen.getByLabelText('終わりの日'), '2026-12-20')
    expect(screen.getByText('2日間（48時間）')).toBeInTheDocument()
    await user.click(screen.getByText('場所・メモ・繰り返し・通知'))
    await user.selectOptions(screen.getByLabelText('繰り返し'), '毎日')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(screen.getByText(/毎日繰り返すと車の予約が重なります/)).toBeInTheDocument()
    expect(calls.some((c) => c.key === 'POST /api/events')).toBe(false)
  })

  it('終日の繰り返しも、毎回予約することを伝えて予定と同じ範囲を送る', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), '試合')
    await user.click(screen.getByLabelText('終日'))
    await user.click(screen.getByLabelText('車を使う'))
    await user.click(screen.getByText('場所・メモ・繰り返し・通知'))
    await user.selectOptions(screen.getByLabelText('繰り返し'), '毎月（第3土曜日）')
    expect(screen.getByText(/毎回、車を予約します/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(calls.find((c) => c.key === 'POST /api/events')?.body).toMatchObject({
      allDay: true,
      rrule: 'FREQ=MONTHLY;BYDAY=3SA',
      car: { startAt: S, endAt: S + DAY },
    })
  })

  it.each([true, false])(
    '終日予定の編集で車の予約を読み戻す。延長後の車の利用は %s',
    async (useCar) => {
      const user = userEvent.setup()
      const event = mine({
        allDay: true,
        startAt: S,
        endAt: S + DAY,
        car: { id: 'c1', version: 1, startAt: S, endAt: S + DAY },
      })
      const calls = serve(
        { 'PATCH /api/events/e1': () => Response.json({ event: { ...event, version: 2 } }) },
        [event],
      )
      render(<SchedulePage userId="u1" today={TODAY} />)
      await user.click(await screen.findByRole('button', { name: /スイミング/ }))
      expect(screen.getByLabelText('終日')).toBeChecked()
      expect(screen.getByLabelText('車を使う')).toBeChecked()
      expect(screen.getByLabelText('終わりの日')).toHaveValue('2026-12-19')
      await user.clear(screen.getByLabelText('終わりの日'))
      await user.type(screen.getByLabelText('終わりの日'), '2026-12-20')
      if (!useCar) await user.click(screen.getByLabelText('車を使う'))
      await user.click(screen.getByRole('button', { name: '保存する' }))
      expect(calls.find((c) => c.key === 'PATCH /api/events/e1')?.body).toMatchObject({
        allDay: true,
        version: 1,
        startAt: S,
        endAt: S + 2 * DAY,
        car: useCar ? { startAt: S, endAt: S + 2 * DAY } : null,
      })
    },
  )

  it.each([
    { hour: 22, label: '0:00 – 22:00', reset: false },
    { hour: 25, label: '12/19 0:00 – 12/20 1:00', reset: false },
    { hour: 22, label: '0:00 – 22:00', reset: true },
  ])(
    '終日予定の車を $hour 時までに調整後、件名だけ編集する（終日に戻す $reset）',
    async ({ hour, label, reset }) => {
      const user = userEvent.setup()
      const event = mine({
        allDay: true,
        startAt: S,
        endAt: S + DAY,
        car: { id: 'c1', version: 2, startAt: S, endAt: S + hour * 3600 },
      })
      const calls = serve({ 'PATCH /api/events/e1': () => Response.json({ event }) }, [event])
      render(<SchedulePage userId="u1" today={TODAY} />)
      await user.click(await screen.findByRole('button', { name: /スイミング/ }))
      expect(screen.getByText(label)).toBeInTheDocument()
      if (reset) await user.click(screen.getByRole('button', { name: '終日予約に戻す' }))
      await user.type(screen.getByLabelText('件名'), 'の練習')
      await user.click(screen.getByRole('button', { name: '保存する' }))
      expect(calls.find((c) => c.key === 'PATCH /api/events/e1')?.body).toMatchObject({
        allDay: true,
        startAt: S,
        endAt: S + DAY,
        car: { startAt: S, endAt: reset ? S + DAY : S + hour * 3600 },
      })
    },
  )

  it('前後30分を提案し、予定を動かすと車も同じだけ動く', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await openNew(user)
    expect(screen.getByLabelText('出発')).toHaveValue('13:30')
    expect(screen.getByLabelText('返却')).toHaveValue('15:30')
    await user.clear(screen.getByLabelText('始まりの時刻'))
    await user.type(screen.getByLabelText('始まりの時刻'), '13:00')
    expect(screen.getByLabelText('出発')).toHaveValue('12:30')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.find((c) => c.key === 'POST /api/events')?.body).toMatchObject({
      car: { startAt: S + 12.5 * 3600, endAt: S + 15.5 * 3600 },
    })
  })

  it('重なれば入力を保ち、「車を予約せず予定だけ保存」で車なしで送り直す', async () => {
    const user = userEvent.setup()
    let n = 0
    const calls = serve({
      'POST /api/events': () =>
        ++n === 1
          ? Response.json(
              {
                error: { code: 'car_conflict', message: '車の予約が重なっています' },
                conflicts: [
                  {
                    id: 'c1',
                    mine: false,
                    label: '車の予約あり',
                    reservedBy: 'm2',
                    startAt: S + 14.5 * 3600,
                    endAt: S + 16.5 * 3600,
                  },
                ],
              },
              { status: 409 },
            )
          : Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await openNew(user)
    await user.click(screen.getByRole('button', { name: '保存する' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('車の予約が重なっています')
    // だれの予約と重なるかを、時間の帯で見せる
    expect(alert).toHaveTextContent('はな14:30 – 16:30')
    expect(alert).toHaveTextContent('この予定')
    expect(screen.getByLabelText('件名')).toHaveValue('スイミング')
    await user.click(screen.getByRole('button', { name: '車を予約せず予定だけ保存' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    const posts = calls.filter((c) => c.key === 'POST /api/events')
    expect(posts[1]?.body).toMatchObject({ title: 'スイミング', car: null })
  })

  it('家族に内容を見せない予定に車を付けると、時間と名前が見えると知らせる', async () => {
    const user = userEvent.setup()
    serve()
    render(<SchedulePage userId="u1" today={TODAY} />)
    await openNew(user)
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    await user.click(screen.getByLabelText(/完全非公開/))
    expect(screen.getByRole('note')).toHaveTextContent(
      '車の予約（13:30〜15:30）と、あなたの名前は家族に見えます',
    )
  })

  it('選んだ日の車の予約を、時間と予約者で出す。無ければその旨', async () => {
    const user = userEvent.setup()
    route({
      'GET /api/events': () =>
        calendarResponse(
          [],
          [
            {
              id: 'c1',
              mine: false,
              label: '車の予約あり',
              reservedBy: 'm2',
              startAt: S + 13.5 * 3600,
              endAt: S + 15.5 * 3600,
            },
          ],
        ),
      'GET /api/family': () => Response.json({ members: MEMBERS }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    const car = await screen.findByRole('heading', { name: '車の予約' })
    const section = car.closest('section') as HTMLElement
    expect(section).toHaveTextContent('13:30 – 15:30')
    expect(section).toHaveTextContent('はな')
    await user.click(screen.getByRole('button', { name: '12月20日（日）' }))
    expect(screen.getByText('この日は車の予約はありません。')).toBeInTheDocument()
  })
})

describe('繰り返し', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  // 12/19 は第3土曜
  const series = (over: Partial<DetailedEvent> = {}) =>
    mine({ rrule: 'FREQ=MONTHLY;BYDAY=3SA', occurrenceKey: S + 14 * 3600, ...over })

  it('始まりの日に合わせた選択肢から選び、終わりの日を付けて送る。毎回の車も付けられる', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), 'スイミング')
    await user.click(screen.getByText('場所・メモ・繰り返し・通知'))
    await user.selectOptions(screen.getByLabelText('繰り返し'), '毎月（第3土曜日）')
    await user.click(screen.getByLabelText('車を使う'))
    expect(screen.getByText(/毎回、車を予約します/)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/終わりの日（空なら/), '2027-03-31')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.find((c) => c.key === 'POST /api/events')?.body).toMatchObject({
      rrule: 'FREQ=MONTHLY;BYDAY=3SA;UNTIL=20270331',
      car: { startAt: S + 9.5 * 3600, endAt: S + 11.5 * 3600 },
    })
  })

  it('繰り返しの回を押すと選べ、「この回だけ」は回の API に送る', async () => {
    const user = userEvent.setup()
    const calls = serve(
      {
        [`PUT /api/events/e1/occurrences/${S + 14 * 3600}`]: () =>
          Response.json({ ok: true, version: 2 }),
      },
      [series()],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: /この回だけ/ }))
    expect(screen.getByRole('heading', { name: 'この回を変える' })).toBeInTheDocument()
    expect(screen.queryByLabelText('繰り返し')).not.toBeInTheDocument()
    expect(screen.queryByText('共有の範囲')).not.toBeInTheDocument()
    await user.clear(screen.getByLabelText('件名'))
    await user.type(screen.getByLabelText('件名'), '発表会')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.find((c) => c.key.startsWith('PUT'))?.body).toMatchObject({
      version: 1,
      title: '発表会',
      startAt: S + 14 * 3600,
      endAt: S + 15 * 3600,
    })
  })

  it('ほかの端末で車の時間が変わったとき、繰り返しの初回の日時でこの回を上書きしない', async () => {
    const user = userEvent.setup()
    const first = series({ startAt: S - 28 * DAY, endAt: S - 28 * DAY + 3600, version: 2 })
    serve(
      {
        [`PUT /api/events/e1/occurrences/${S + 14 * 3600}`]: () =>
          Response.json({ error: { message: '変更あり' }, event: first }, { status: 409 }),
      },
      [series()],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: /この回だけ/ }))
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(screen.getByRole('button', { name: '保存する' })).toBeDisabled()
    await user.click(await screen.findByRole('button', { name: '一覧に戻って読み直す' }))
    await screen.findByRole('heading', { name: '2026年12月' })
  })

  it('「この回を取り消す」は取消を送る', async () => {
    const user = userEvent.setup()
    const calls = serve(
      {
        [`PUT /api/events/e1/occurrences/${S + 14 * 3600}`]: () =>
          Response.json({ ok: true, version: 2 }),
      },
      [series()],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: /この回だけ/ }))
    await user.click(screen.getByRole('button', { name: 'この回を取り消す' }))
    await user.click(screen.getByRole('button', { name: '消す' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({
      version: 1,
      cancelled: true,
    })
  })

  it('「すべての回」は繰り返しの元を読み直して開き、今の繰り返しを選んだ形で出す', async () => {
    const user = userEvent.setup()
    // 元は 11/21（第3土曜）から
    const base = series({
      startAt: S - 28 * 86400 + 14 * 3600,
      endAt: S - 28 * 86400 + 15 * 3600,
      occurrenceKey: null,
    })
    serve({ 'GET /api/events/e1': () => Response.json({ event: base }) }, [series()])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: 'すべての回' }))
    expect(await screen.findByRole('heading', { name: '予定を変える' })).toBeInTheDocument()
    expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-11-21')
    expect(screen.getByLabelText('繰り返し')).toHaveDisplayValue('毎月（第3土曜日）')
    expect(screen.getByRole('button', { name: 'すべての回を消す' })).toBeInTheDocument()
  })
})

describe('この回以降', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  const occ = mine({ rrule: 'FREQ=MONTHLY;BYDAY=3SA', occurrenceKey: S + 14 * 3600 })
  const base = mine({
    rrule: 'FREQ=MONTHLY;BYDAY=3SA',
    occurrenceKey: null,
    startAt: S - 28 * 86400 + 14 * 3600,
    endAt: S - 28 * 86400 + 15 * 3600,
  })

  it('この回の時刻で開き、分割の API に回の識別子を付けて送る', async () => {
    const user = userEvent.setup()
    const calls = serve(
      {
        'GET /api/events/e1': () => Response.json({ event: base }),
        'POST /api/events/e1/split': () => Response.json({ event: occ }, { status: 201 }),
      },
      [occ],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: 'この回以降' }))
    expect(await screen.findByRole('heading', { name: 'この回以降を変える' })).toBeInTheDocument()
    expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-12-19')
    expect(screen.queryByRole('button', { name: /消す/ })).not.toBeInTheDocument()
    await user.clear(screen.getByLabelText('始まりの時刻'))
    await user.type(screen.getByLabelText('始まりの時刻'), '15:00')
    await user.clear(screen.getByLabelText('終わりの時刻'))
    await user.type(screen.getByLabelText('終わりの時刻'), '16:00')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.find((c) => c.key === 'POST /api/events/e1/split')?.body).toMatchObject({
      version: 1,
      key: S + 14 * 3600,
      startAt: S + 15 * 3600,
      rrule: 'FREQ=MONTHLY;BYDAY=3SA',
      confirm: false,
    })
  })

  it('当てはまらない回があれば、その日を示し、確かめてから送り直す', async () => {
    const user = userEvent.setup()
    let n = 0
    const calls = serve(
      {
        'GET /api/events/e1': () => Response.json({ event: base }),
        'POST /api/events/e1/split': () =>
          ++n === 1
            ? Response.json(
                {
                  error: { code: 'split_confirm', message: '' },
                  affected: [S + 28 * 86400 + 14 * 3600],
                },
                { status: 409 },
              )
            : Response.json({ event: occ }, { status: 201 }),
      },
      [occ],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: 'この回以降' }))
    await user.click(await screen.findByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('1月16日（土）')
    await user.click(screen.getByRole('button', { name: '消して保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    const posts = calls.filter((c) => c.key === 'POST /api/events/e1/split')
    expect(posts[1]?.body).toMatchObject({ confirm: true })
  })

  it('最初の回なら「すべての回」と同じ形で開く', async () => {
    const user = userEvent.setup()
    serve(
      { 'GET /api/events/e1': () => Response.json({ event: { ...occ, occurrenceKey: null } }) },
      [occ],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: 'この回以降' }))
    expect(await screen.findByRole('heading', { name: '予定を変える' })).toBeInTheDocument()
  })
})

describe('繰り返しの車', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('この回だけの形に「この回は車を使う」を出し、外すと car: false で送る', async () => {
    const user = userEvent.setup()
    const occ = mine({
      rrule: 'FREQ=WEEKLY',
      occurrenceKey: S + 14 * 3600,
      carRule: { beforeMin: 30, afterMin: 30 },
      carOff: false,
    })
    const calls = serve(
      {
        [`PUT /api/events/e1/occurrences/${S + 14 * 3600}`]: () =>
          Response.json({ ok: true, version: 2 }),
      },
      [occ],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: /この回だけ/ }))
    expect(screen.getByLabelText('この回は車を使う')).toBeChecked()
    await user.click(screen.getByLabelText('この回は車を使う'))
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { name: '2026年12月' })
    expect(calls.find((c) => c.key.startsWith('PUT'))?.body).toMatchObject({ car: false })
  })

  it('すべての回の形では、今の前後の分で車の欄を出す', async () => {
    const user = userEvent.setup()
    const base = mine({
      rrule: 'FREQ=WEEKLY',
      occurrenceKey: null,
      carRule: { beforeMin: 15, afterMin: 45 },
    })
    serve({ 'GET /api/events/e1': () => Response.json({ event: base }) }, [
      { ...base, occurrenceKey: S + 14 * 3600 },
    ])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    await user.click(screen.getByRole('button', { name: 'すべての回' }))
    expect(await screen.findByLabelText('車を使う')).toBeChecked()
    expect(screen.getByLabelText('出発')).toHaveValue('13:45')
    expect(screen.getByLabelText('返却')).toHaveValue('15:45')
  })

  it('重なった回を知らせ、「この回は車なし」「時間を変える」で解消を送る', async () => {
    const user = userEvent.setup()
    let conflicts = [
      {
        id: 'r1',
        startAt: S + 13.5 * 3600,
        endAt: S + 15.5 * 3600,
        version: 1,
        eventId: 'e1',
        occurrenceKey: S + 14 * 3600,
        title: 'スイミング',
      },
    ]
    const calls = serve({
      'GET /api/car/conflicts': () => Response.json({ conflicts }),
      'POST /api/car/r1/resolve': () => {
        conflicts = []
        return Response.json({ ok: true })
      },
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    const box = await screen.findByRole('region', { name: '車の予約が重なっている回があります' })
    expect(box).toHaveTextContent('12月19日（土） 車 13:30 – 15:30')
    await user.click(screen.getByRole('button', { name: '時間を変える' }))
    await user.clear(screen.getByLabelText('出発'))
    await user.type(screen.getByLabelText('出発'), '15:30')
    await user.clear(screen.getByLabelText('返却'))
    await user.type(screen.getByLabelText('返却'), '17:00')
    await user.click(screen.getByRole('button', { name: 'この時間で予約する' }))
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('region', { name: '車の予約が重なっている回があります' }),
      ).not.toBeInTheDocument(),
    )
    expect(calls.find((c) => c.key === 'POST /api/car/r1/resolve')?.body).toEqual({
      version: 1,
      startAt: S + 15.5 * 3600,
      endAt: S + 17 * 3600,
    })
  })
})

describe('予定のタブのやること（3-3）', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  const todo = (over: Record<string, unknown>) => ({
    id: 't1',
    mine: true,
    kind: 'shared',
    ownerMemberId: 'm1',
    assigneeMemberId: null,
    title: '持ち物の準備',
    memo: null,
    priority: 1,
    dueAt: null,
    repeat: null,
    showOnCalendar: false,
    version: 1,
    items: [],
    done: null,
    occurrenceKey: 'once',
    eventId: null,
    eventTitle: null,
    ...over,
  })

  it('カレンダーに出す Todo は期限の日に、予定に紐づく Todo はその予定の日に出る', async () => {
    const user = userEvent.setup()
    serve(
      {
        'GET /api/todos': () =>
          Response.json({
            todos: [
              todo({
                id: 'a',
                title: '給食費',
                showOnCalendar: true,
                dueAt: S + 23 * 3600 + 59 * 60,
              }),
              todo({ id: 'b', title: '水着を用意', eventId: 'e1', eventTitle: 'スイミング' }),
              todo({ id: 'c', title: '出さない物', dueAt: S + 3600 }),
            ],
          }),
      },
      [mine({ mine: false, version: undefined, ownerMemberId: 'm2' })],
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    const box = await screen.findByRole('region', { name: 'やること' })
    expect(box).toHaveTextContent('給食費')
    expect(box).toHaveTextContent('水着を用意')
    expect(box).not.toHaveTextContent('出さない物')
    // 予定の詳細にも、その予定のやることが出る
    await user.click(screen.getByRole('button', { name: /スイミング/ }))
    expect(screen.getByRole('region', { name: 'この予定のやること' })).toHaveTextContent(
      '水着を用意',
    )
    // 別の日には出ない
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await user.click(await screen.findByRole('button', { name: '12月20日（日）' }))
    expect(screen.queryByRole('region', { name: 'やること' })).not.toBeInTheDocument()
  })
})

describe('重なりの文', () => {
  it('重なっている時間と長さ', async () => {
    const { overlapText } = await import('./EventForm')
    const at = (h: number, m = 0) => S + h * 3600 + m * 60
    const other = {
      id: 'c',
      mine: false,
      label: '',
      reservedBy: 'm2',
      startAt: at(13, 30),
      endAt: at(15, 30),
    }
    expect(overlapText([other], { startAt: at(14, 30), endAt: at(16, 30) })).toBe(
      '14:30 – 15:30 の1時間',
    )
    expect(overlapText([other], { startAt: at(15), endAt: at(16) })).toBe('15:00 – 15:30 の30分')
    const full = { ...other, startAt: S, endAt: S + DAY }
    expect(overlapText([full], full)).toBe('0:00 – 24:00 の24時間')
    expect(overlapText([full], { startAt: S + DAY, endAt: S + 2 * DAY })).toBeNull()
    expect(overlapText([other], null)).toBeNull()
  })
})
