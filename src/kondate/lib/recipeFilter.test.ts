import type { RecipeWithNg } from '@/kondate/api/schema'
import { emptyFilter, filterCount, findRecipes } from './recipeFilter'

const r = (
  id: string,
  minutes: number,
  tags: string[],
  useCount = 0,
  ng = false,
): RecipeWithNg => ({
  id,
  name: id,
  emoji: '🍳',
  minutes,
  servings: 2,
  tags,
  rating: null,
  ingredients: [
    { name: id === 'カレー' ? '玉ねぎ' : 'ねぎ', quantity: 1, unit: '本', section: 'produce' },
  ],
  ngMatches: ng
    ? [{ ngFoodId: 'n', ngName: 'えび', severity: 'allergy', ingredientName: 'えび' }]
    : [],
  useCount,
})

// 登録した順（古い順）
const list = [
  r('カレー', 45, ['主菜', '洋食', 'お気に入り'], 3),
  r('味噌汁', 10, ['汁物', '和食']),
  r('えびチリ', 20, ['主菜', '中華'], 5, true),
  r('うどん', 5, ['主食', '和食', '時短'], 3),
]
const names = (xs: RecipeWithNg[]) => xs.map((x) => x.name)

describe('レシピの探し方', () => {
  it('並び替え: よく作る順（同じ回数は新しい方が先）・新しい順・時間が短い順', () => {
    expect(names(findRecipes(list, '', emptyFilter, 'popular'))).toEqual([
      'えびチリ',
      'うどん',
      'カレー',
      '味噌汁',
    ])
    expect(names(findRecipes(list, '', emptyFilter, 'new'))).toEqual([
      'うどん',
      'えびチリ',
      '味噌汁',
      'カレー',
    ])
    expect(names(findRecipes(list, '', emptyFilter, 'quick'))[0]).toBe('うどん')
  })

  it('絞り込み: お気に入り・タグはすべて合うもの・時間・食べられないものを除く', () => {
    const f = (patch: Partial<typeof emptyFilter>) =>
      names(findRecipes(list, '', { ...emptyFilter, ...patch }, 'new'))
    expect(f({ favorite: true })).toEqual(['カレー'])
    expect(f({ tags: ['主菜'] })).toEqual(['えびチリ', 'カレー'])
    expect(f({ tags: ['主菜', '中華'] })).toEqual(['えびチリ'])
    expect(f({ maxMinutes: 15 })).toEqual(['うどん', '味噌汁'])
    expect(f({ tags: ['主菜'], excludeNg: true })).toEqual(['カレー'])
    expect(filterCount({ ...emptyFilter, favorite: true, tags: ['a', 'b'], maxMinutes: 30 })).toBe(
      3,
    )
  })

  it('検索は料理名・材料・タグで', () => {
    expect(names(findRecipes(list, '玉ねぎ', emptyFilter, 'new'))).toEqual(['カレー'])
    expect(names(findRecipes(list, '和食', emptyFilter, 'new'))).toEqual(['うどん', '味噌汁'])
  })
})
