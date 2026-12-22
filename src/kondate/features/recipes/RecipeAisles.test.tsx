import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Ingredient, RecipeWithNg } from '@/kondate/api'
import { KondateApp } from '@/kondate/KondateApp'
import { route } from '@/test/route'

const noodle: Ingredient = { name: 'うどん', quantity: 1, unit: '袋', section: 'bread' }
// 品名だけで推測すれば「お米・麺・粉もの」になる品を、売り場指定付きで受け取る。
const chilled: Ingredient = { ...noodle, section: 'dairy', aisle: 'chilled' }

function openRecipe(path: string, ingredients: Ingredient[] = []) {
  const recipe: RecipeWithNg = {
    id: 'noodles',
    name: 'かけうどん',
    emoji: '🍜',
    minutes: 5,
    servings: 1,
    ingredients,
    steps: [],
    tags: [],
    rating: null,
    ngMatches: [],
  }
  const calls = route({
    'GET /api/kondate/status': () => Response.json({ enabled: true, ngConfirmed: true }),
    'GET /api/kondate/household': () =>
      Response.json({ onboarded: true, members: [], ngFoods: [], memberCount: 1 }),
    'GET /api/kondate/recipes': () => Response.json([recipe]),
    'POST /api/kondate/recipes/parse': () =>
      Response.json({
        ...recipe,
        ingredients: ingredients.map((i) => ({ ...i, raw: i.name })),
        source: 'ai',
      }),
    'POST /api/kondate/recipes': () => Response.json(recipe, { status: 201 }),
    'PUT /api/kondate/recipes/noodles': () => Response.json(recipe),
  })
  window.history.pushState(null, '', `/kondate/recipes/${path}`)
  render(<KondateApp scope={{ userId: 'u', memberId: 'm', familyId: 'f' }} />)
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

describe('レシピの材料の売り場', () => {
  it('入力途中も品名から推測し、売り場を自分で選ぶとその後も選択を保つ', async () => {
    const user = userEvent.setup()
    const calls = openRecipe('new')
    await user.type(await screen.findByLabelText('料理名'), 'かけうどん')
    await user.click(screen.getByRole('button', { name: '1人前増やす' }))
    const input = screen.getByLabelText('1つ目の材料')
    const select = screen.getByLabelText('売り場')
    expect(screen.getAllByRole('option')).toHaveLength(11)
    await user.type(input, 'うどん')
    expect(select).toHaveValue('staples')
    await user.selectOptions(select, 'chilled')
    await user.type(input, '（ゆで）')
    expect(select).toHaveValue('chilled')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(calls.find((c) => c.key === 'POST /api/kondate/recipes')?.body).toMatchObject({
      ingredients: [{ name: 'うどん（ゆで）', section: 'dairy', aisle: 'chilled' }],
    })
  })
  it('旧分類から推測した売り場と指定済みの売り場を区別し、数量の編集で変えない', async () => {
    const user = userEvent.setup()
    const calls = openRecipe('noodles/edit', [noodle, { ...chilled, name: 'そば' }])
    const [old, current] = await screen.findAllByLabelText('売り場')
    expect(old).toHaveValue('staples')
    expect(current).toHaveValue('chilled')
    await user.type(screen.getAllByLabelText('数量')[1], '2')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(calls.find((c) => c.key === 'PUT /api/kondate/recipes/noodles')?.body).toMatchObject({
      baseIngredients: [noodle, { ...chilled, name: 'そば' }],
      ingredients: [
        { ...noodle, aisle: 'staples' },
        { ...chilled, name: 'そば', quantity: 12 },
      ],
    })
  })
  it('取り込みではAIの指定を確認してそのまま保存する', async () => {
    const user = userEvent.setup()
    const calls = openRecipe('import', [chilled])
    await user.type(await screen.findByRole('textbox'), 'かけうどん')
    await user.click(screen.getByRole('button', { name: '読み取る' }))
    expect(await screen.findByRole('combobox', { name: /売り場.*うどん/ })).toHaveValue('chilled')
    await user.click(screen.getByRole('button', { name: 'この内容で登録する' }))
    expect(calls.find((c) => c.key === 'POST /api/kondate/recipes')?.body).toMatchObject({
      ingredients: [chilled],
    })
    expect(await screen.findByRole('img', { name: '売り場: 冷蔵' })).toBeInTheDocument()
  })
  it('取り込みをやり直すと選択をリセットし、同名の材料も1行ずつ選び直せる', async () => {
    const user = userEvent.setup()
    const calls = openRecipe('import', [chilled, chilled])
    await user.type(await screen.findByRole('textbox'), 'かけうどん')
    await user.click(screen.getByRole('button', { name: '読み取る' }))
    const [first] = await screen.findAllByRole('combobox', { name: /売り場.*うどん/ })
    await user.selectOptions(first, 'freezer')
    expect(first).toHaveValue('freezer')
    await user.click(screen.getByRole('button', { name: '戻る' }))
    await user.click(await screen.findByRole('button', { name: '読み取る' }))
    const [reset, second] = await screen.findAllByRole('combobox', { name: /売り場.*うどん/ })
    expect(reset).toHaveValue('chilled')
    await user.selectOptions(second, 'freezer')
    await user.click(screen.getByRole('button', { name: 'この内容で登録する' }))
    expect(calls.find((c) => c.key === 'POST /api/kondate/recipes')?.body).toMatchObject({
      ingredients: [chilled, { ...noodle, section: 'frozen', aisle: 'freezer' }],
    })
  })
})
