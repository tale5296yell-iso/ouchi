import { isPlanShoppingRequest, planRangeFromText, planShoppingItems } from './planIngredients'

const ing = (name: string, quantity: number | null, unit: string) => ({
  name,
  quantity,
  unit,
  section: 'produce' as const,
})

describe('献立の材料を買い物リストへ', () => {
  it('頼みの文を見分け、期間を読む（2026-11-27 は金曜）', () => {
    expect(isPlanShoppingRequest('来週の献立に必要な材料を買い物リストに登録して')).toBe(true)
    expect(isPlanShoppingRequest('牛乳を買い物リストに')).toBe(false)
    expect(planRangeFromText('来週の献立の材料', '2026-11-27')).toMatchObject({
      from: '2026-11-30',
      to: '2026-12-06',
    })
    expect(planRangeFromText('献立の材料', '2026-11-27')).toMatchObject({
      from: '2026-11-27',
      to: '2026-11-29',
    })
    expect(planRangeFromText('明日の献立の材料', '2026-11-27')).toMatchObject({
      from: '2026-11-28',
      to: '2026-11-28',
    })
  })

  it('期間内の材料をまとめ（同じ単位は足す）、家にあるもの・リストにあるものは除く', () => {
    const entries = [
      {
        date: '2026-11-30',
        slot: 'dinner' as const,
        recipe: {
          name: 'カレー',
          ingredients: [ing('玉ねぎ', 2, '個'), ing('ニンジン', 1, '本'), ing('卵', 1, '個')],
        },
      },
      {
        date: '2026-12-01',
        slot: 'dinner' as const,
        recipe: {
          name: '肉じゃが',
          ingredients: [ing('玉ねぎ', 1, '個'), ing('にんじん', 100, 'g'), ing('牛乳', 1, '本')],
        },
      },
      {
        date: '2026-12-08',
        slot: 'dinner' as const,
        recipe: { name: '範囲外', ingredients: [ing('なす', 1, '本')] },
      },
      { date: '2026-12-02', slot: 'lunch' as const, recipe: null },
    ]
    const r = planShoppingItems(entries, { from: '2026-11-30', to: '2026-12-06' }, ['卵'], ['牛乳'])
    expect(r.recipeCount).toBe(2)
    expect(r.items).toEqual([
      {
        name: '玉ねぎ',
        quantity: 3,
        unit: '個',
        section: 'produce',
        forRecipes: ['カレー', '肉じゃが'],
      },
      // 単位がちがうものは数を書かない（カタカナとひらがなは同じものとしてまとめる）
      {
        name: 'ニンジン',
        quantity: null,
        unit: '',
        section: 'produce',
        forRecipes: ['カレー', '肉じゃが'],
      },
    ])
    expect(r.skippedPantry).toEqual(['卵'])
    expect(r.skippedListed).toEqual(['牛乳'])
  })
})
