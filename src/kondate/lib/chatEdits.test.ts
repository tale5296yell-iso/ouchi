import type { Recipe } from '@/kondate/api/schema'
import { describeItemChange, makeItemChange, recipeChangeSummary, ruleEdits } from './chatEdits'

const pantry = [
  { id: 'p-egg', name: '卵', quantity: 4, unit: '個' },
  { id: 'p-milk', name: '牛乳', quantity: 1, unit: '本' },
]
const shopping = [
  { id: 's-milk', name: '牛乳', quantity: 1, unit: '本', checked: false },
  { id: 's-carrot', name: 'にんじん', quantity: 2, unit: '本', checked: false },
  { id: 's-bread', name: '食パン', quantity: 1, unit: '袋', checked: true },
]
const recipes = [
  { id: 'r-soba', name: 'ざるそば' },
  { id: 'r-curry', name: 'ポークカレー' },
]

describe('「AI に頼む」の変更・削除', () => {
  it('品目の変更を確かめる: 何も変わらない・買い物リストの0個・家にあるもののチェックは捨てる', () => {
    const milk = shopping[0]
    expect(makeItemChange(milk, 'update', { quantity: 1 }, 'buy')).toBeNull()
    expect(makeItemChange(milk, 'update', { quantity: 0 }, 'buy')).toBeNull()
    expect(makeItemChange(pantry[0], 'check', {}, 'home')).toBeNull()
    expect(makeItemChange(shopping[2], 'check', {}, 'buy')).toBeNull()
    const c = makeItemChange(pantry[0], 'update', { quantity: 2 }, 'home')
    expect(c).toMatchObject({ action: 'update', after: { quantity: 2, unit: '個' } })
    expect(c && describeItemChange(c)).toBe('卵: 4個 → 2個')
    // 家にあるものは0にできる（切れている）
    expect(makeItemChange(pantry[0], 'update', { quantity: 0 }, 'home')).not.toBeNull()
  })

  it('消す・買った・数を変えるを読み、どのリストかを見分ける', () => {
    const del = ruleEdits('牛乳を買い物リストから消して', pantry, shopping, recipes)
    expect(del?.actions).toEqual([
      expect.objectContaining({
        kind: 'shoppingChanges',
        changes: [expect.objectContaining({ id: 's-milk', action: 'delete' })],
      }),
    ])

    const home = ruleEdits('家にある牛乳を消して', pantry, shopping, recipes)
    expect(home?.actions[0]).toMatchObject({ kind: 'pantryChanges', changes: [{ id: 'p-milk' }] })

    const bought = ruleEdits('にんじん買った', pantry, shopping, recipes)
    expect(bought?.actions[0]).toMatchObject({
      kind: 'shoppingChanges',
      changes: [{ id: 's-carrot', action: 'check' }],
    })

    const qty = ruleEdits('卵を3個にして', pantry, shopping, recipes)
    expect(qty?.actions[0]).toMatchObject({
      kind: 'pantryChanges',
      changes: [{ id: 'p-egg', action: 'update', after: { quantity: 3 } }],
    })

    const recipe = ruleEdits('ざるそばのレシピを削除して', pantry, shopping, recipes)
    expect(recipe?.actions[0]).toMatchObject({
      kind: 'recipeChanges',
      changes: [{ id: 'r-soba', action: 'delete' }],
    })
  })

  it('変更・削除の頼みでなければ null。どれか分からなければ案を作らずに聞き返す', () => {
    expect(ruleEdits('牛乳を買い物リストに追加して', pantry, shopping, recipes)).toBeNull()
    const unknown = ruleEdits('ゴーヤを消して', pantry, shopping, recipes)
    expect(unknown?.actions).toEqual([])
    expect(unknown?.text).toContain('分かりませんでした')
  })

  it('レシピの書き換えで何が変わるかをまとめる', () => {
    const before: Recipe = {
      id: 'r-1',
      name: 'カレー',
      emoji: '🍛',
      minutes: 40,
      servings: 4,
      tags: ['主菜'],
      rating: null,
      ingredients: [
        { name: 'にんじん', quantity: 1, unit: '本', section: 'produce' },
        { name: '玉ねぎ', quantity: 1, unit: '個', section: 'produce' },
      ],
      steps: ['煮る'],
    }
    const after: Recipe = {
      ...before,
      minutes: 30,
      ingredients: [
        { name: 'なす', quantity: 2, unit: '本', section: 'produce' },
        { name: '玉ねぎ', quantity: 2, unit: '個', section: 'produce' },
      ],
    }
    expect(recipeChangeSummary(before, after)).toEqual([
      '時間: 40分 → 30分',
      '材料から外す: にんじん',
      '材料に足す: なす',
      '分量を変える: 玉ねぎ',
    ])
  })
})
