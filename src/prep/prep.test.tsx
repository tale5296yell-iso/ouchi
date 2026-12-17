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
    expect(within(quick).getByText(/13:00–15:00/)).toBeInTheDocument()
    expect(screen.queryByText(/m2/)).not.toBeInTheDocument()
    // 家族の時間帯のみの予定は「予定あり」だけ
    expect(screen.getByText('予定あり')).toBeInTheDocument()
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
