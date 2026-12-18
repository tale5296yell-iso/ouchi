import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import { HomePrep } from './HomePrep'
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
    'GET /api/prep/items': () =>
      Response.json({
        items: [{ id: 'p1', memberId: null, kind: 'item', title: '体操服', checked: false }],
      }),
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
    render(<PrepPage canEdit now={NOW} />)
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
    render(<PrepPage canEdit now={NOW} />)
    const quick = screen.getByRole('region', { name: '早く見たい4項目' })
    expect(await within(quick).findByText(label)).toBeVisible()
  })

  it('車の読み込みに失敗したときに空きと見せない', async () => {
    serve({ 'GET /api/car': () => Response.json({}, { status: 500 }) })
    render(<PrepPage canEdit now={NOW} />)
    expect(await screen.findByText('予約を確認できません')).toBeVisible()
    expect(screen.queryByText('予約なし')).toBeNull()
  })

  it('持ち物を足す・チェックすると、それぞれ送る', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'POST /api/prep/items': () => Response.json({ id: 'p2' }, { status: 201 }),
      'PATCH /api/prep/items/p1': () => Response.json({ ok: true }),
    })
    render(<PrepPage canEdit now={NOW} />)
    await user.click(await screen.findByRole('checkbox', { name: /体操服/ }))
    await user.click(screen.getByRole('button', { name: /持ち物・提出物・お弁当を足す/ }))
    await user.type(screen.getByLabelText('中身'), '絵の具')
    await user.click(screen.getByRole('button', { name: '足す' }))
    await vi.waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /api/prep/items')?.body).toEqual({
        date: DATE,
        kind: 'item',
        title: '絵の具',
        memberId: null,
      }),
    )
    expect(calls.find((c) => c.key === 'PATCH /api/prep/items/p1')?.body).toEqual({ checked: true })
  })

  it('遠足が重なっても同じ人の提案は一つ。選んだ品だけを足す', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'GET /api/events': () => Response.json({ events: [TRIP, { ...TRIP, id: 'trip2' }] }),
      'POST /api/prep/items': () => Response.json({ id: 'p2' }, { status: 201 }),
    })
    render(<PrepPage canEdit now={NOW} />)
    const lunch = await screen.findByRole('button', { name: 'はなのお弁当を足す' })
    const umbrella = screen.getByRole('button', { name: '家族の折りたたみ傘を足す' })
    const added = () => calls.filter((c) => c.key === 'POST /api/prep/items').map((c) => c.body)
    expect(added()).toEqual([])
    await user.click(lunch)
    expect(added()).toEqual([
      { date: DATE, suggested: true, kind: 'lunch', title: 'お弁当', memberId: 'm2' },
    ])
    await user.click(umbrella)
    expect(added()[1]).toEqual({
      date: DATE,
      suggested: true,
      kind: 'item',
      title: '折りたたみ傘',
      memberId: null,
    })
  })

  it('本人の非公開・時間帯のみの予定や、中止の遠足からは提案しない', async () => {
    serve({
      'GET /api/events': () =>
        Response.json({
          events: [
            { ...TRIP, visibility: 'private' },
            { ...TRIP, id: 'e2', visibility: 'busy' },
            { ...TRIP, id: 'e3', title: '遠足は中止' },
          ],
        }),
      'GET /api/weather': () => Response.json({ days: [{ date: DATE, code: 1, pop: 10 }] }),
    })
    render(<PrepPage canEdit now={NOW} />)
    await screen.findByText('遠足は中止')
    await screen.findByRole('checkbox', { name: /体操服/ })
    expect(screen.queryByRole('region', { name: '持ち物の提案' })).not.toBeInTheDocument()
  })

  it('同じ人のチェック済み・手入力は提案せず、別の人の分は出す', async () => {
    serve({
      'GET /api/events': () =>
        Response.json({ events: [TRIP, { ...TRIP, id: 'e2', memberIds: [] }] }),
      'GET /api/prep/items': () =>
        Response.json({
          items: [
            { id: 'p1', memberId: null, kind: 'item', title: '折りたたみ傘', checked: true },
            { id: 'p2', memberId: 'm2', kind: 'item', title: 'お弁当', checked: false },
          ],
        }),
    })
    render(<PrepPage canEdit now={NOW} />)
    await screen.findByRole('button', { name: '家族のお弁当を足す' })
    const card = screen.getByRole('region', { name: '持ち物の提案' })
    expect(within(card).getAllByRole('button')).toHaveLength(1)
  })

  it('日付の切り替わりに、前の予定から作った提案を残さない', async () => {
    serve({
      'GET /api/events': () => Response.json({ events: [TRIP] }),
      [`GET /api/events?from=${START + 86400}&to=${START + 2 * 86400}`]: () =>
        Response.json({ events: [] }),
    })
    const { rerender } = render(<PrepPage canEdit now={NOW} />)
    await screen.findByRole('button', { name: 'はなのお弁当を足す' })
    rerender(<PrepPage canEdit now={NOW + 86400} />)
    expect(screen.queryByRole('region', { name: '持ち物の提案' })).not.toBeInTheDocument()
    await screen.findByText('明日の予定はありません。')
  })

  it('家族が先に足していたら一覧を読み直す', async () => {
    const user = userEvent.setup()
    let added = false
    serve({
      'GET /api/prep/items': () =>
        Response.json({
          items: added
            ? [{ id: 'p1', memberId: null, kind: 'item', title: '折りたたみ傘', checked: true }]
            : [],
        }),
      'POST /api/prep/items': () => {
        added = true
        return Response.json({ error: { message: '追加済みです' } }, { status: 409 })
      },
    })
    render(<PrepPage canEdit now={NOW} />)
    await user.click(await screen.findByRole('button', { name: '家族の折りたたみ傘を足す' }))
    expect(await screen.findByRole('checkbox', { name: '折りたたみ傘' })).toBeChecked()
    expect(screen.queryByRole('region', { name: '持ち物の提案' })).not.toBeInTheDocument()
  })

  it('明日のごはん：こんだてを使う前は案内、アレルギーは目立たせる', async () => {
    serve({
      'GET /api/kondate/home': () =>
        Response.json({ error: { code: 'kondate_closed', message: 'x' } }, { status: 403 }),
    })
    const { unmount } = render(<PrepPage canEdit now={NOW} />)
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
    render(<PrepPage canEdit now={NOW} />)
    expect(await screen.findByText('アレルギーに注意')).toBeInTheDocument()
  })

  it('子どもには足す・消すを出さない', async () => {
    serve()
    render(<PrepPage canEdit={false} now={NOW} />)
    await screen.findByRole('checkbox', { name: /体操服/ })
    expect(screen.queryByRole('button', { name: /足す/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '体操服を消す' })).not.toBeInTheDocument()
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

it('明日の予定と複数の遠足のお弁当は家族の登録順に並び、同じ人を重複して提案しない', async () => {
  serve({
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
  render(<PrepPage canEdit now={NOW} />)
  expect(await screen.findByText('はな・あお')).toBeVisible()
  const buttons = await screen.findAllByRole('button', { name: /のお弁当を足す/ })
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
    'はなのお弁当を足す',
    'あおのお弁当を足す',
  ])
})
