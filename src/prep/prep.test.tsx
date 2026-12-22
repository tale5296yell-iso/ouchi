import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import { HomePrep } from './HomePrep'
import { PackingScope } from './PackingScope'
import { PrepPage, tomorrowOf } from './PrepPage'
import { needsUmbrella, weatherText } from './weather'

/* 明日の準備の画面（4-4）とホームの欄 */

afterEach(() => vi.unstubAllGlobals())

// 2027-01-10 20:00（日本時間）。明日は 1/11（月）
const NOW = Date.UTC(2027, 0, 10, 11) / 1000
const DATE = '2027-01-11'
const START = Date.UTC(2027, 0, 10, 15) / 1000
const TRIP = {
  id: 'trip',
  title: '春の遠足',
  mine: true,
  visibility: 'full',
  memberIds: ['m2'],
  allDay: true,
  startAt: START,
  endAt: START + 86400,
}

const scope = { userId: 'u', memberId: 'm1', familyId: 'f' }
const headers = { 'X-Prep-User': 'u', 'X-Prep-Member': 'm1', 'X-Prep-Family': 'f' }
function Page({
  viewer = scope,
  ...props
}: React.ComponentProps<typeof PrepPage> & {
  viewer?: typeof scope & { onMismatch?: () => void }
}) {
  return (
    <PackingScope.Provider value={viewer}>
      <PrepPage {...props} />
    </PackingScope.Provider>
  )
}

const school = { eventId: 'e1', startAt: START + 8 * 3600, token: 't1' }
const trip = { eventId: 'trip', startAt: START, token: 't2' }
const first = { ...school, groupId: 'g1', title: '登校', allDay: false, ambiguous: false }
const second = { ...trip, groupId: 'g2', title: TRIP.title, allDay: true, ambiguous: false }
const shirt = {
  ...school,
  groupId: 'g1',
  eventTitle: first.title,
  allDay: false,
  id: 'p1',
  memberId: null,
  kind: 'item',
  title: '体操服',
  checked: false,
  token: 'item1',
}
const packed = {
  ...shirt,
  ...trip,
  groupId: 'g2',
  eventTitle: second.title,
  allDay: true,
  id: 'p2',
  checked: true,
  token: 'item2',
}
const list = { events: [first], items: [shirt], hasLegacy: false }
const read = 'GET /api/prep/event-items'
const add = 'POST /api/prep/event-items'
const patch = 'PATCH /api/prep/event-items/p1'
const remove = 'DELETE /api/prep/event-items/p2'
const choice = () => screen.findByRole('combobox', { name: '追加する予定' })

function serve(over: Record<string, (init?: RequestInit) => Response> = {}) {
  return route({
    'GET /api/events': () =>
      Response.json({
        events: [
          {
            id: 'e1',
            mine: true,
            visibility: 'full',
            title: '登校',
            allDay: false,
            startAt: START + 8 * 3600,
            endAt: START + 9 * 3600,
            memberIds: [],
            ownerMemberId: 'm1',
          },
          {
            id: 'e2',
            mine: false,
            visibility: 'busy',
            allDay: false,
            startAt: START + 10 * 3600,
            endAt: START + 11 * 3600,
          },
        ],
      }),
    'GET /api/car': () =>
      Response.json({
        reservations: [
          {
            id: 'c1',
            mine: false,
            label: '車の予約あり',
            reservedBy: 'm2',
            startAt: START + 13 * 3600,
            endAt: START + 15 * 3600,
          },
        ],
      }),
    'GET /api/todos': () => Response.json({ todos: [] }),
    'GET /api/garbage': () =>
      Response.json({
        rules: [],
        exceptions: [],
        canEdit: true,
        days: [{ date: DATE, names: ['燃えるゴミ'] }],
      }),
    'GET /api/weather': () =>
      Response.json({
        area: '13',
        areaName: '東京都',
        days: [{ date: DATE, code: 61, max: 8, min: 3, pop: 80 }],
      }),
    [read]: () => Response.json(list),
    'GET /api/kondate/home': () =>
      Response.json({
        date: DATE,
        meals: [
          { slot: 'lunch', dishes: [] },
          {
            slot: 'dinner',
            dishes: [
              {
                position: 0,
                entry: { freeText: null },
                recipe: { id: 'r1', name: '肉じゃが' },
                ngMatches: [],
              },
              { position: 1, entry: { freeText: 'みそ汁' }, recipe: null, ngMatches: [] },
            ],
          },
        ],
        weekPlannedCount: 2,
      }),
    'GET /api/family': () =>
      Response.json({
        members: [{ id: 'm2', displayName: 'はな', color: '#e0607e', shortLabel: 'は' }],
      }),
    ...over,
  })
}

describe('明日の準備', () => {
  it('早く見たい4項目：明日のごはん・傘・ゴミ・車', async () => {
    serve()
    render(<Page canEdit now={NOW} />)
    const quick = screen.getByRole('region', { name: '早く見たい4項目' })
    expect(await within(quick).findByText('折りたたみ傘')).toBeInTheDocument()
    expect(within(quick).getByText('燃えるゴミ')).toBeInTheDocument()
    // 明日のごはん（献立のある枠だけ。昼は空なので出さない）
    expect(within(quick).getByText('肉じゃが・みそ汁')).toBeInTheDocument()
    expect(within(quick).queryByText('昼')).not.toBeInTheDocument()
    // 車の予約者は名前で出す（家族の人の ID は出さない）
    expect(await within(quick).findByText('はな')).toBeInTheDocument()
    expect(within(quick).getByText(/13:00 – 15:00/)).toBeInTheDocument()
    expect(screen.queryByText(/m2/)).not.toBeInTheDocument()
    // 家族の時間帯のみの予定は「予定あり」だけ
    expect(screen.getByText('予定あり')).toBeInTheDocument()
  })

  it.each([
    [START, START + 86400, '0:00 – 24:00'],
    [START - 86400, START + 86400, '1/10 0:00 – 1/11 24:00'],
  ] as const)('明日の車の予約 %s〜%s を %s と表示する', async (startAt, endAt, label) => {
    serve({
      'GET /api/car': () =>
        Response.json({ reservations: [{ id: 'c1', startAt, endAt, reservedBy: 'm2' }] }),
    })
    render(<Page canEdit now={NOW} />)
    const quick = screen.getByRole('region', { name: '早く見たい4項目' })
    expect(await within(quick).findByText(label)).toBeVisible()
  })

  it('車の読み込みに失敗したときに空きと見せない', async () => {
    serve({ 'GET /api/car': () => Response.json({}, { status: 500 }) })
    render(<Page canEdit now={NOW} />)
    expect(await screen.findByText('予約を確認できません')).toBeVisible()
    expect(screen.queryByText('予約なし')).toBeNull()
  })

  it('同じ日に同じ品を別の予定へ追加し、チェック・削除は各品の確認値で分ける', async () => {
    const user = userEvent.setup()
    let items = [shirt]
    const current = () => Response.json({ ...list, items, events: [second, first] })
    const calls = serve({
      [read]: current,
      [add]: () => {
        items.push(packed)
        return current()
      },
      [patch]: () => {
        items = items.map((item) => ({ ...item, checked: true }))
        return Response.json({ ok: true })
      },
      [remove]: () => {
        items = items.slice(0, 1)
        return Response.json({ ok: true })
      },
    })
    render(<Page canEdit now={NOW} />)
    const select = await choice()
    expect(select).toHaveValue('')
    expect(screen.queryByRole('button', { name: /足す/ })).toBeNull()
    await user.selectOptions(select, 'g2')
    expect(screen.getByRole('button', { name: '足す' })).toBeDisabled()
    await user.type(screen.getByLabelText('中身'), '体操服')
    await user.click(screen.getByRole('button', { name: '足す' }))
    const morning = screen.getByRole('region', { name: /8:00.*登校/ })
    const allDay = await screen.findByRole('region', { name: /終日.*春の遠足/ })
    expect(within(morning).getByRole('checkbox')).not.toBeChecked()
    expect(within(allDay).getByRole('checkbox')).toBeChecked()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
    await user.click(within(morning).getByRole('checkbox'))
    const refreshed = await screen.findByRole('region', { name: /終日.*春の遠足/ })
    await user.click(within(refreshed).getByRole('button', { name: '体操服を消す' }))
    expect(await screen.findByRole('checkbox')).toBeChecked()
    expect(calls.find((c) => c.key === add)?.body).toEqual({
      date: DATE,
      kind: 'item',
      title: '体操服',
      memberId: null,
      target: trip,
    })
    expect(calls.find((c) => c.key === patch)?.body).toEqual({ checked: true, token: 'item1' })
    expect(calls.find((c) => c.key === remove)?.body).toEqual({ token: 'item2' })
    for (const [url, init] of vi.mocked(fetch).mock.calls) {
      if (String(url).includes('/prep/')) expect(init?.headers).toMatchObject(headers)
    }
  })

  it('提出物とお弁当も選んだ予定・人にだけ追加する', async () => {
    const user = userEvent.setup()
    const calls = serve({ [add]: () => Response.json(list) })
    render(<Page canEdit now={NOW} />)
    await user.selectOptions(await choice(), 'g1')
    await user.selectOptions(screen.getByLabelText('種類'), 'submit')
    await user.type(screen.getByLabelText('中身'), '参加票')
    await user.selectOptions(screen.getByLabelText('だれの'), 'm2')
    await user.click(screen.getByRole('button', { name: '足す' }))
    await user.selectOptions(screen.getByLabelText('種類'), 'lunch')
    await user.click(screen.getByRole('button', { name: '足す' }))
    expect(calls.filter((c) => c.key === add).map((c) => c.body)).toEqual([
      { date: DATE, kind: 'submit', title: '参加票', memberId: 'm2', target: school },
      { date: DATE, kind: 'lunch', title: 'お弁当', memberId: 'm2', target: school },
    ])
  })

  it('選んだ遠足だけに提案し、別の回でチェック済みでも追加できる', async () => {
    const user = userEvent.setup()
    const response = () =>
      Response.json({
        events: [first, second],
        items: [
          { ...shirt, title: '折りたたみ傘', checked: true },
          { ...shirt, id: 'p3', title: 'お弁当', memberId: 'm2' },
        ],
      })
    const calls = serve({
      'GET /api/events': () => Response.json({ events: [TRIP] }),
      [read]: response,
      [add]: response,
    })
    render(<Page canEdit now={NOW} />)
    const select = await choice()
    await user.selectOptions(select, 'g1')
    expect(screen.queryByRole('region', { name: '持ち物の提案' })).toBeNull()
    await user.selectOptions(select, 'g2')
    expect(calls.some((c) => c.key === add)).toBe(false)
    await user.click(await screen.findByRole('button', { name: 'はなのお弁当を足す' }))
    await user.click(screen.getByRole('button', { name: '家族の折りたたみ傘を足す' }))
    expect(calls.filter((c) => c.key === add).map((c) => c.body)).toEqual([
      { date: DATE, kind: 'lunch', title: 'お弁当', memberId: 'm2', target: trip },
      { date: DATE, kind: 'item', title: '折りたたみ傘', memberId: null, target: trip },
    ])
  })

  it('同じ回の手入力とチェック済みの品は提案から外す', async () => {
    const user = userEvent.setup()
    serve({
      'GET /api/events': () => Response.json({ events: [TRIP] }),
      [read]: () =>
        Response.json({
          events: [second],
          items: [
            { ...packed, title: '折りたたみ傘' },
            { ...packed, id: 'p3', memberId: 'm2', title: 'お弁当', checked: false },
          ],
        }),
    })
    render(<Page canEdit now={NOW} />)
    await user.selectOptions(await choice(), 'g2')
    expect(screen.queryByRole('region', { name: '持ち物の提案' })).toBeNull()
  })

  it('非公開・時間帯のみ・前日開始だけなら天気や献立からも追加せず、明日の予定作成へ案内する', async () => {
    const user = userEvent.setup()
    const navigate = vi.fn()
    const calls = serve({
      'GET /api/events': () =>
        Response.json({
          events: [
            { ...TRIP, visibility: 'private' },
            { ...TRIP, id: 'busy', visibility: 'busy' },
            { ...TRIP, id: 'long', startAt: START - 86400 },
          ],
        }),
      [read]: () => Response.json({ events: [], items: [] }),
    })
    render(<Page canEdit now={NOW} onNavigate={navigate} />)
    await user.click(await screen.findByRole('button', { name: '明日の予定を追加' }))
    expect(navigate).toHaveBeenCalledWith('/schedule?d=2027-01-11&new=1')
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: /足す/ })).toBeNull()
    expect(calls.some((c) => c.key === add)).toBe(false)
  })

  it('中止の遠足からお弁当を提案しない', async () => {
    const user = userEvent.setup()
    const title = '遠足は中止'
    serve({
      'GET /api/events': () => Response.json({ events: [{ ...TRIP, title }] }),
      [read]: () => Response.json({ events: [{ ...second, title }], items: [] }),
    })
    render(<Page canEdit now={NOW} />)
    await user.selectOptions(await choice(), 'g2')
    expect(screen.queryByRole('button', { name: /お弁当を足す/ })).toBeNull()
  })

  it('同名・同時刻の別の予定は参加者で区別して追加する', async () => {
    const user = userEvent.setup()
    const both = {
      ...list,
      items: [],
      events: [second, { ...second, eventId: 'another', groupId: 'g3', token: 't3' }],
    }
    const calls = serve({
      'GET /api/events': () =>
        Response.json({ events: [TRIP, { ...TRIP, id: 'another', memberIds: [] }] }),
      [read]: () => Response.json(both),
      [add]: () => Response.json(both),
    })
    render(<Page canEdit now={NOW} />)
    await screen.findByRole('option', { name: /春の遠足.*はな/ })
    await user.selectOptions(await choice(), screen.getByRole('option', { name: /春の遠足（2）/ }))
    await user.click(screen.getByRole('button', { name: '家族のお弁当を足す' }))
    expect(calls.find((c) => c.key === add)?.body).toMatchObject({
      target: { eventId: 'another', startAt: START, token: 't3' },
    })
  })

  it('同じ予定の重なる回は開始時刻でまとめず、既存品だけを回ごとに出す', async () => {
    serve({
      [read]: () =>
        Response.json({
          events: [
            { ...first, ambiguous: true },
            { ...first, groupId: 'other', ambiguous: true },
          ],
          items: [shirt, { ...shirt, groupId: 'other', id: 'p2', title: '上履き' }],
        }),
    })
    render(<Page canEdit now={NOW} />)
    const groups = await screen.findAllByRole('region', { name: /8:00.*登校/ })
    expect(groups).toHaveLength(2)
    expect(within(groups[0]).getByRole('checkbox')).toHaveAccessibleName('体操服')
    expect(within(groups[1]).getByRole('checkbox')).toHaveAccessibleName('上履き')
    expect(within(groups[0]).getByText(/時刻を調整/)).toBeVisible()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('日付の切替時に前日の品と提案・入力を消す', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'GET /api/events': () => Response.json({ events: [TRIP] }),
      [read]: () => Response.json({ events: [second], items: [packed] }),
      [`${read}?date=2027-01-12`]: () => Response.json({ events: [], items: [] }),
    })
    const { rerender } = render(<Page canEdit now={NOW} />)
    await user.selectOptions(await choice(), 'g2')
    await screen.findByRole('button', { name: 'はなのお弁当を足す' })
    rerender(<Page canEdit now={NOW + 86400} />)
    expect(screen.queryByRole('region', { name: '持ち物の提案' })).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByLabelText('中身')).toBeNull()
    expect(calls.some((c) => c.key === `${read}?date=2027-01-12`)).toBe(true)
    await screen.findByText('明日の持ち物はまだありません。')
  })

  it('競合したら新しい一覧を取得し、非表示の品名をエラーにも残さない', async () => {
    const user = userEvent.setup()
    let changed = false
    serve({
      [read]: () => Response.json(changed ? { items: [], events: [] } : list),
      [patch]: () => {
        changed = true
        return Response.json({ error: { message: '体操服は非表示' } }, { status: 409 })
      },
    })
    render(<Page canEdit now={NOW} />)
    await user.click(await screen.findByRole('checkbox'))
    await screen.findByText('明日の持ち物はまだありません。')
    expect(screen.queryByText(/体操服/)).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした')
  })

  it('以前の登録は開いたときだけ50件ずつ参照し、進捗・操作・提案に混ぜない', async () => {
    const user = userEvent.setup()
    const legacy = 'GET /api/prep/legacy-items'
    const calls = serve({
      [read]: () => Response.json({ ...list, hasLegacy: true }),
      [legacy]: () =>
        Response.json({ items: [{ ...shirt, date: DATE, title: '折りたたみ傘' }], more: true }),
      [`${legacy}?offset=50`]: () =>
        Response.json({ items: [{ ...shirt, date: '2026-05-01', title: '連絡帳' }], more: false }),
    })
    render(<Page canEdit now={NOW} />)
    const old = within(await screen.findByRole('region', { name: '以前の登録内容' }))
    expect(calls.some((c) => c.key.startsWith(legacy))).toBe(false)
    await user.click(old.getByRole('button', { name: '以前の持ち物を見る' }))
    await old.findByText(/折りたたみ傘/)
    expect(old.queryByRole('checkbox')).toBeNull()
    expect(old.queryByRole('button', { name: /消す/ })).toBeNull()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '1')
    await user.selectOptions(await choice(), 'g1')
    expect(screen.getByRole('button', { name: '家族の折りたたみ傘を足す' })).toBeVisible()
    await user.click(old.getByRole('button', { name: '古い50件' }))
    expect(await old.findByText(/連絡帳/)).toBeVisible()
    expect(old.queryByText(/折りたたみ傘/)).toBeNull()
    await user.click(old.getByRole('button', { name: '新しい50件' }))
    expect(await old.findByText(/折りたたみ傘/)).toBeVisible()
    expect(calls.filter((c) => c.key.startsWith(legacy)).map((c) => c.key)).toEqual(
      [0, 50, 0].map((n) => `${legacy}?offset=${n}`),
    )
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/prep/legacy-items?offset=0',
      expect.objectContaining({ headers }),
    )
  })

  it('通信断と復帰後の取得失敗では新旧とも表示しない。再試行で新しい品だけを出す', async () => {
    const user = userEvent.setup()
    let n = 0
    serve({
      [read]: () => {
        n++
        if (n === 2) return Response.json({}, { status: 500 })
        return Response.json(
          n === 1
            ? { ...list, hasLegacy: true }
            : { ...list, items: [{ ...shirt, title: '新しい品' }] },
        )
      },
      'GET /api/prep/legacy-items': () =>
        Response.json({ items: [{ ...shirt, date: DATE, title: '古い品' }], more: false }),
    })
    render(<Page canEdit now={NOW} />)
    await user.click(await screen.findByRole('button', { name: '以前の持ち物を見る' }))
    await screen.findByText(/古い品/)
    fireEvent(window, new Event('offline'))
    expect(screen.queryByText(/古い品|体操服/)).toBeNull()
    fireEvent(window, new Event('online'))
    await screen.findByText('持ち物を確認できませんでした。')
    expect(screen.queryByText(/古い品|体操服/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }))
    expect(await screen.findByRole('checkbox')).toHaveAccessibleName('新しい品')
    expect(screen.queryByRole('region', { name: '以前の登録内容' })).toBeNull()
  })

  it('別タブでのログイン変更を復帰時に検出し、再確認を依頼する', async () => {
    const onMismatch = vi.fn()
    let denied = false
    serve({ [read]: () => (denied ? Response.json({}, { status: 403 }) : Response.json(list)) })
    render(<Page canEdit now={NOW} viewer={{ ...scope, onMismatch }} />)
    await screen.findByRole('checkbox')
    denied = true
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.queryByRole('checkbox')).toBeNull()
    await screen.findByRole('alert')
    expect(onMismatch).toHaveBeenCalledTimes(1)
  })

  it('同じ回でも予定の版が変われば選び直すまで追加できない', async () => {
    const user = userEvent.setup()
    let edited = false
    serve({
      [read]: () =>
        Response.json(
          edited ? { items: [], events: [{ ...first, title: '変更後', token: 'new' }] } : list,
        ),
      [add]: () => {
        edited = true
        return Response.json({}, { status: 409 })
      },
    })
    render(<Page canEdit now={NOW} />)
    await user.selectOptions(await choice(), 'g1')
    await user.click(screen.getByRole('button', { name: '家族の折りたたみ傘を足す' }))
    expect(await screen.findByRole('option', { name: /変更後/ })).toBeVisible()
    expect(await choice()).toHaveValue('')
    expect(screen.queryByRole('button', { name: /足す/ })).toBeNull()
  })

  it('旧品の読み込み失敗後、遅れて届いた追加結果で前の品を復活させない', async () => {
    const user = userEvent.setup()
    serve({
      [read]: () => Response.json({ ...list, hasLegacy: true }),
      'GET /api/prep/legacy-items': () => Response.json({}, { status: 500 }),
    })
    render(<Page canEdit now={NOW} />)
    await user.selectOptions(await choice(), 'g1')
    let finish!: (value: Response) => void
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
    )
    await user.click(screen.getByRole('button', { name: '家族の折りたたみ傘を足す' }))
    await user.click(screen.getByRole('button', { name: '以前の持ち物を見る' }))
    await screen.findByText('持ち物を確認できませんでした。')
    await act(async () => finish(Response.json(list)))
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.queryByRole('region', { name: '以前の登録内容' })).toBeNull()
  })

  it('所属の切替時に入力中の品名も消し、新しい本人・家族だけで照合する', async () => {
    const user = userEvent.setup()
    serve({
      [read]: (init) =>
        Response.json(
          new Headers(init?.headers).get('X-Prep-Family') === 'f'
            ? list
            : { events: [], items: [] },
        ),
    })
    const { rerender } = render(<Page canEdit now={NOW} />)
    await user.selectOptions(await choice(), 'g1')
    await user.type(screen.getByLabelText('中身'), '前の入力')
    rerender(<Page canEdit now={NOW} viewer={{ userId: 'u2', memberId: 'm3', familyId: 'f2' }} />)
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByDisplayValue('前の入力')).toBeNull()
    expect(await screen.findByText('明日の持ち物はまだありません。')).toBeVisible()
    expect(fetch).toHaveBeenCalledWith(
      '/api/prep/event-items?date=2027-01-11',
      expect.objectContaining({
        headers: { 'X-Prep-User': 'u2', 'X-Prep-Member': 'm3', 'X-Prep-Family': 'f2' },
      }),
    )
  })

  it('明日のごはん：こんだてを使う前は案内、アレルギーは目立たせる', async () => {
    serve({
      'GET /api/kondate/home': () =>
        Response.json({ error: { code: 'kondate_closed', message: 'x' } }, { status: 403 }),
    })
    const { unmount } = render(<Page canEdit now={NOW} />)
    expect(await screen.findByText('こんだてを使い始めると出ます')).toBeInTheDocument()
    unmount()
    serve({
      'GET /api/kondate/home': () =>
        Response.json({
          date: DATE,
          meals: [
            {
              slot: 'dinner',
              dishes: [
                {
                  position: 0,
                  entry: { freeText: 'えびフライ' },
                  recipe: null,
                  ngMatches: [{ name: 'えび', severity: 'allergy' }],
                },
              ],
            },
          ],
          weekPlannedCount: 1,
        }),
    })
    render(<Page canEdit now={NOW} />)
    expect(await screen.findByText('アレルギーに注意')).toBeInTheDocument()
  })

  it('子どもはチェックのみ。足す・消す・以前の登録内容を出さない', async () => {
    const user = userEvent.setup()
    const calls = serve({
      [read]: () => Response.json({ ...list, hasLegacy: true }),
      [patch]: () => Response.json({ ok: true }),
    })
    render(<Page canEdit={false} now={NOW} />)
    await screen.findByRole('checkbox', { name: /体操服/ })
    expect(screen.queryByRole('button', { name: /足す/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '体操服を消す' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '以前の登録内容' })).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    await user.click(screen.getByRole('checkbox'))
    expect(calls.find((c) => c.key === patch)?.body).toEqual({ checked: true, token: 'item1' })
  })

  it('明日の日付と天気の見せ方', () => {
    expect(tomorrowOf(NOW)).toBe(DATE)
    // 日本時間 23:59 でも明日は次の日
    expect(tomorrowOf(START + 24 * 3600 - 60)).toBe('2027-01-12')
    expect(weatherText(0)).toBe('晴れ')
    expect(needsUmbrella({ date: DATE, code: 1, max: null, min: null, pop: 50 })).toBe(true)
    expect(needsUmbrella({ date: DATE, code: 3, max: null, min: null, pop: 20 })).toBe(false)
  })
})

describe('ホームの「明日の準備」', () => {
  it('いつも入口を出し、17時からは目立たせて一言を添える', () => {
    const { rerender } = render(<HomePrep onOpen={() => {}} now={Date.UTC(2027, 0, 10, 7, 59)} />)
    expect(screen.getByRole('button', { name: '明日の準備' })).toBeInTheDocument()
    expect(screen.queryByText(/今夜のうちに/)).not.toBeInTheDocument()
    rerender(<HomePrep onOpen={() => {}} now={Date.UTC(2027, 0, 10, 8, 0)} />)
    expect(screen.getByText(/今夜のうちに/)).toBeInTheDocument()
  })
})

it('明日の予定と選択した遠足のお弁当を家族の登録順に並べる', async () => {
  const user = userEvent.setup()
  serve({
    [read]: () => Response.json({ events: [{ ...second, eventId: 'second' }], items: [] }),
    'GET /api/family': () =>
      Response.json({
        members: [
          { id: 'z', displayName: 'はな' },
          { id: 'a', displayName: 'あお' },
        ],
      }),
    'GET /api/events': () =>
      Response.json({
        events: [
          { ...TRIP, memberIds: ['a'] },
          { ...TRIP, id: 'second', memberIds: ['a', 'z'] },
        ],
      }),
  })
  render(<Page canEdit now={NOW} />)
  expect(await screen.findByText('はな・あお')).toBeVisible()
  await user.selectOptions(await choice(), 'g2')
  const buttons = await screen.findAllByRole('button', { name: /のお弁当を足す/ })
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
    'はなのお弁当を足す',
    'あおのお弁当を足す',
  ])
})
