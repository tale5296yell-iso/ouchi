import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import type { RecipeWithNg } from './api'
import { KondateApp } from './KondateApp'

/* こんだてのタブ（K-1）：利用開始の前の案内、レシピの一覧・詳細・登録 */

const oyakodon: RecipeWithNg = {
  id: 'r-1',
  name: '親子丼',
  emoji: '🍳',
  minutes: 20,
  servings: 2,
  tags: [],
  rating: null,
  ingredients: [
    { name: '鶏もも肉', quantity: 200, unit: 'g', section: 'meat' },
    { name: '卵', quantity: 3, unit: '個', section: 'dairy' },
  ],
  steps: ['煮る'],
  kidsNote: null,
  imported: false,
  ngMatches: [{ ngFoodId: 'n1', ngName: '卵', severity: 'allergy', ingredientName: '卵' }],
  useCount: 0,
}

const household = {
  ngFoods: [{ id: 'n1', name: '卵', severity: 'allergy' }],
  noNgFoodsConfirmed: false,
  memberCount: 2,
}

function open(path: string) {
  window.history.pushState(null, '', path)
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

describe('こんだてのタブ', () => {
  it('利用開始の前は、案内と今のこんだてへのリンクだけを出し、レシピを読まない', async () => {
    const calls = route({
      'GET /api/kondate/status': () => Response.json({ enabled: false, ngConfirmed: false }),
    })
    open('/kondate')
    render(<KondateApp />)
    expect(await screen.findByText(/今はこんだてのアプリで扱います/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /こんだてを開く/ })).toHaveAttribute('target', '_blank')
    expect(calls.map((c) => c.key)).toEqual(['GET /api/kondate/status'])
  })

  it('一覧から詳細を開くと、アレルギーの材料が目立ち、献立などは準備中', async () => {
    const user = userEvent.setup()
    route({
      'GET /api/kondate/status': () => Response.json({ enabled: true, ngConfirmed: false }),
      'GET /api/kondate/recipes': () => Response.json([oyakodon]),
    })
    open('/kondate')
    render(<KondateApp />)
    // /kondate はレシピの一覧へ
    expect(await screen.findByRole('list', { name: 'レシピの一覧' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/kondate/recipes')
    await user.click(screen.getByRole('link', { name: /親子丼/ }))
    expect(window.location.pathname).toBe('/kondate/recipes/r-1')
    expect(await screen.findByRole('heading', { name: '親子丼' })).toBeInTheDocument()
    expect(screen.getAllByText(/卵/).length).toBeGreaterThan(0)

    const nav = screen.getByRole('navigation', { name: 'こんだての中の切り替え' })
    await user.click(within(nav).getByRole('link', { name: '献立' }))
    expect(await screen.findByText(/献立は、おうちに移している途中です/)).toBeInTheDocument()
  })

  it('新しいレシピを登録できる（何人前は家族の人数から始まる）', async () => {
    const user = userEvent.setup()
    const calls = route({
      'GET /api/kondate/status': () => Response.json({ enabled: true, ngConfirmed: false }),
      'GET /api/kondate/recipes': () => Response.json([]),
      'GET /api/kondate/household': () => Response.json(household),
      'POST /api/kondate/recipes': () =>
        Response.json({ ...oyakodon, id: 'r-new' }, { status: 201 }),
    })
    open('/kondate/recipes')
    render(<KondateApp />)
    await user.click(await screen.findByRole('link', { name: /レシピを登録/ }))
    expect(window.location.pathname).toBe('/kondate/recipes/new')
    await user.type(await screen.findByLabelText('料理名'), '親子丼')
    await user.type(screen.getByLabelText('1つ目の材料'), '卵')
    await user.click(screen.getByRole('button', { name: '1人前増やす' }))
    await user.click(screen.getByRole('button', { name: /保存/ }))
    const post = calls.find((c) => c.key === 'POST /api/kondate/recipes')
    expect(post?.body).toMatchObject({
      name: '親子丼',
      servings: 2,
      ingredients: [{ name: '卵' }],
    })
    expect(window.location.pathname).toBe('/kondate/recipes/r-new')
  })
})
