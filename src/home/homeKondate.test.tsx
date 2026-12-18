import '@testing-library/jest-dom/vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import { HomeKondate, KONDATE_URL } from './HomeKondate'

function serve(meals: unknown[]) {
  return route({
    'GET /api/kondate/status': () => Response.json({ enabled: true }),
    'GET /api/kondate/home': () => Response.json({ meals, shopping: { checked: 2, total: 3 } }),
  })
}

describe('ホームの食卓', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('今夜の料理を絵と名前で並べる。レシピ、メモ、買い物リストの行き先を保つ', async () => {
    const user = userEvent.setup()
    const calls = serve([
      { slot: 'lunch', dishes: [] },
      {
        slot: 'dinner',
        dishes: [
          { position: 0, recipe: { id: 'r1', name: 'カレー', emoji: '🍛' }, ngMatches: [] },
          { position: 1, recipe: null, entry: { freeText: '作り置き' }, ngMatches: [] },
        ],
      },
    ])
    const nav = vi.fn()
    render(<HomeKondate onNavigate={nav} />)
    await screen.findByRole('heading', { name: '今夜の食卓' })
    const curry = screen.getByRole('button', { name: 'カレー' })
    expect(within(curry).getByText('🍛')).toHaveAttribute('aria-hidden', 'true')
    const memo = screen.getByRole('button', { name: '作り置き' })
    expect(memo.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument()
    await user.click(curry)
    await user.click(memo)
    await user.click(screen.getByRole('button', { name: /買い物リスト：2\/3/ }))
    expect(nav.mock.calls).toEqual([
      ['/kondate/recipes/r1'],
      ['/kondate/plan'],
      ['/kondate/shopping'],
    ])
    expect(calls).toHaveLength(2)
  })

  it.each(['lunch', 'dinner'])(
    '昼も夜もアレルギーを料理ごとに食材名まで示す（%s）',
    async (slot) => {
      serve([
        {
          slot,
          dishes: [
            {
              position: 0,
              recipe: { id: 'r1', name: 'グラタン', emoji: '' },
              ngMatches: [
                { severity: 'allergy', ngName: '乳' },
                { severity: 'allergy', ngName: '小麦' },
                { severity: 'dislike', ngName: '玉ねぎ' },
              ],
            },
            { position: 1, recipe: null, entry: { freeText: 'スープ' }, ngMatches: [] },
          ],
        },
      ])
      render(<HomeKondate onNavigate={vi.fn()} />)
      const dish = await screen.findByRole('button', { name: /グラタン.*アレルギー.*乳・小麦/ })
      expect(within(dish).getByText('アレルギー')).toBeVisible()
      expect(within(dish).getByText('乳・小麦')).toBeVisible()
      expect(dish).not.toHaveTextContent('玉ねぎ')
      expect(screen.getByRole('button', { name: 'スープ' })).not.toHaveTextContent('アレルギー')
    },
  )

  it('献立を読み込めないときは旧アプリを案内する', async () => {
    route({
      'GET /api/kondate/status': () => Response.json({ enabled: true }),
      'GET /api/kondate/home': () => Response.json({}, { status: 500 }),
    })
    render(<HomeKondate onNavigate={vi.fn()} />)
    const link = await screen.findByRole('link', { name: /こんだてを開く/ })
    expect(link).toHaveAttribute('href', KONDATE_URL)
    expect(screen.queryByText('今夜の食卓')).not.toBeInTheDocument()
  })
})
