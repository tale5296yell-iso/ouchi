import { render, screen } from '@testing-library/react'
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
  members: [
    { id: 'm1', name: 'いそ', kind: 'adult', age: null, color: '#3a7bd5' },
    { id: 'm2', name: 'はな', kind: 'adult', age: null, color: '#e0607e' },
  ],
  ngFoods: [{ id: 'n1', name: '卵', severity: 'allergy' }],
  noNgFoodsConfirmed: false,
  budget: 'normal',
  onboarded: true,
  version: 3,
  memberCount: 2,
}

const SCOPE = { userId: 'u1', memberId: 'm1', familyId: 'f1' }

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
    render(<KondateApp scope={SCOPE} />)
    expect(await screen.findByText(/今はこんだてのアプリで扱います/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /こんだてを開く/ })).toHaveAttribute('target', '_blank')
    expect(calls.map((c) => c.key)).toEqual(['GET /api/kondate/status'])
  })

  it('一覧から詳細を開くと、アレルギーの材料が目立つ', async () => {
    const user = userEvent.setup()
    route({
      'GET /api/kondate/status': () => Response.json({ enabled: true, ngConfirmed: false }),
      'GET /api/kondate/household': () => Response.json(household),
      'GET /api/kondate/recipes': () => Response.json([oyakodon]),
    })
    open('/kondate/recipes')
    render(<KondateApp scope={SCOPE} />)
    expect(await screen.findByRole('list', { name: 'レシピの一覧' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/kondate/recipes')
    await user.click(screen.getByRole('link', { name: /親子丼/ }))
    expect(window.location.pathname).toBe('/kondate/recipes/r-1')
    expect(await screen.findByRole('heading', { name: '親子丼' })).toBeInTheDocument()
    expect(screen.getAllByText(/卵/).length).toBeGreaterThan(0)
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
    render(<KondateApp scope={SCOPE} />)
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

  it('献立の画面に今週の料理が出て、アレルギーの料理は目立つ', async () => {
    const { startOfWeek, today, addDays } = await import('./lib/date')
    const monday = startOfWeek(today())
    const empty = (date: string, slot: 'lunch' | 'dinner') => ({
      date,
      slot,
      dishes: [],
      entry: null,
      recipe: null,
      ngMatches: [],
    })
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i)
      return { date, lunch: empty(date, 'lunch'), dinner: empty(date, 'dinner') }
    })
    const entry = { date: today(), slot: 'dinner', position: 0, recipeId: 'r-1', freeText: null }
    const day = days.find((d) => d.date === today())
    if (day) {
      day.dinner = {
        ...day.dinner,
        dishes: [{ position: 0, entry, recipe: oyakodon, ngMatches: oyakodon.ngMatches }],
      } as never
    }
    route({
      'GET /api/kondate/status': () => Response.json({ enabled: true, ngConfirmed: true }),
      'GET /api/kondate/household': () => Response.json(household),
      [`GET /api/kondate/weeks/${monday}`]: () => Response.json({ weekStart: monday, days }),
    })
    open('/kondate/plan')
    render(<KondateApp scope={SCOPE} />)
    expect((await screen.findAllByText('親子丼')).length).toBeGreaterThan(0)
  })

  it('初回設定がまだなら、先に NG 食材を決め、「はじめる」で版つきで保存する', async () => {
    const user = userEvent.setup()
    const calls = route({
      'GET /api/kondate/status': () => Response.json({ enabled: true, ngConfirmed: false }),
      'GET /api/kondate/household': () =>
        Response.json({ ...household, ngFoods: [], onboarded: false }),
      'PUT /api/kondate/household': () => Response.json({ ...household, ngFoods: [] }),
      'GET /api/kondate/recipes': () => Response.json([]),
    })
    open('/kondate')
    render(<KondateApp scope={SCOPE} />)
    expect(await screen.findByRole('heading', { name: 'こんだてをはじめる' })).toBeInTheDocument()
    const start = screen.getByRole('button', { name: /はじめる/ })
    expect(start).toBeDisabled()
    await user.click(screen.getByLabelText(/ありません/))
    await user.click(start)
    expect(calls.find((c) => c.key === 'PUT /api/kondate/household')?.body).toMatchObject({
      version: 3,
      noNgFoodsConfirmed: true,
      onboard: true,
    })
  })

  it('レシピを文字から取り込み、確かめてから保存する', async () => {
    const user = userEvent.setup()
    const calls = route({
      'GET /api/kondate/status': () => Response.json({ enabled: true, ngConfirmed: true }),
      'GET /api/kondate/household': () => Response.json(household),
      'GET /api/kondate/recipes': () => Response.json([]),
      'GET /api/kondate/ai/usage': () =>
        Response.json({ monthYen: 0, limitYen: 1000, enabled: false }),
      'POST /api/kondate/recipes/parse': () =>
        Response.json({
          name: '親子丼',
          minutes: 20,
          servings: 2,
          ingredients: [{ raw: '卵 3個', name: '卵', quantity: 3, unit: '個', section: 'dairy' }],
          steps: ['煮る'],
          ngMatches: [{ ngFoodId: 'n1', ngName: '卵', severity: 'allergy', ingredientName: '卵' }],
          tags: [],
          source: 'rule',
        }),
      'POST /api/kondate/recipes': () =>
        Response.json({ ...oyakodon, id: 'r-new' }, { status: 201 }),
    })
    open('/kondate/recipes/import')
    render(<KondateApp scope={SCOPE} />)
    const box = await screen.findByRole('textbox')
    await user.type(box, '親子丼')
    await user.click(screen.getByRole('button', { name: '読み取る' }))
    expect(calls.some((c) => c.key === 'POST /api/kondate/recipes/parse')).toBe(true)
    expect(await screen.findByDisplayValue('親子丼')).toBeInTheDocument()
  })
})

describe('こんだての最初の画面（段階U の U-6）', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('今夜のこんだてと買い物の残りを出し、押すとレシピ・買い物へ移る', async () => {
    const user = userEvent.setup()
    route({
      'GET /api/kondate/status': () => Response.json({ enabled: true, ngConfirmed: true }),
      'GET /api/kondate/household': () => Response.json(household),
      'GET /api/kondate/home': () =>
        Response.json({
          date: '2026-12-19',
          weekPlannedCount: 3,
          meals: [
            { slot: 'lunch', dishes: [] },
            {
              slot: 'dinner',
              dishes: [
                {
                  position: 0,
                  entry: {
                    date: '2026-12-19',
                    slot: 'dinner',
                    position: 0,
                    recipeId: 'r-1',
                    freeText: null,
                  },
                  recipe: oyakodon,
                  ngMatches: [],
                },
                {
                  position: 1,
                  entry: {
                    date: '2026-12-19',
                    slot: 'dinner',
                    position: 1,
                    recipeId: null,
                    freeText: 'みそ汁',
                  },
                  recipe: null,
                  ngMatches: [],
                },
              ],
            },
          ],
          shopping: { total: 4, checked: 1 },
        }),
    })
    open('/kondate')
    render(<KondateApp scope={SCOPE} />)
    expect(await screen.findByText('親子丼')).toBeInTheDocument()
    expect(screen.getByText('みそ汁')).toBeInTheDocument()
    expect(screen.getByText('あと3品')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /あと3品/ }))
    expect(window.location.pathname).toBe('/kondate/shopping')
  })

  it('アレルギーに当たる料理があれば、今日の画面でも警告を出す', async () => {
    route({
      'GET /api/kondate/status': () => Response.json({ enabled: true, ngConfirmed: true }),
      'GET /api/kondate/household': () => Response.json(household),
      'GET /api/kondate/home': () =>
        Response.json({
          date: '2026-12-19',
          weekPlannedCount: 1,
          meals: [
            { slot: 'lunch', dishes: [] },
            {
              slot: 'dinner',
              dishes: [
                {
                  position: 0,
                  entry: {
                    date: '2026-12-19',
                    slot: 'dinner',
                    position: 0,
                    recipeId: 'r-1',
                    freeText: null,
                  },
                  recipe: oyakodon,
                  ngMatches: [
                    { ngFoodId: 'n', ngName: '卵', severity: 'allergy', ingredientName: '卵' },
                  ],
                },
              ],
            },
          ],
        }),
    })
    open('/kondate')
    render(<KondateApp scope={SCOPE} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('アレルギーに当たる食材があります')
  })
})
