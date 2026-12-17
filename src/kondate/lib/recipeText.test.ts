import { parseIngredientLine, parseRecipeText, sampleRecipeText } from './recipeText'

describe('レシピの読み取り（簡易版）', () => {
  it('見本を料理名・時間・材料・手順に分ける', () => {
    const r = parseRecipeText(sampleRecipeText)
    expect(r.name).toBe('豚肉と玉葱の生姜焼き')
    expect(r.minutes).toBe(15)
    expect(r.ingredients).toHaveLength(6)
    expect(r.steps).toHaveLength(3)
    expect(r.steps[0]).toMatch(/^玉葱は薄切り/)
  })

  it('表記ゆれを正規化し、元の表記も残す', () => {
    expect(parseIngredientLine('玉葱 1個')).toMatchObject({
      raw: '玉葱',
      name: '玉ねぎ',
      quantity: 1,
      unit: '個',
      section: 'produce',
    })
    expect(parseIngredientLine('・人参 1/2本')).toMatchObject({ name: 'にんじん', quantity: 0.5 })
  })

  it('「大さじ2」「少々」のような量も読む', () => {
    expect(parseIngredientLine('醤油 大さじ2')).toMatchObject({
      name: 'しょうゆ',
      quantity: 2,
      unit: '大さじ',
    })
    expect(parseIngredientLine('塩 少々')).toMatchObject({
      name: '塩',
      quantity: null,
      unit: '少々',
    })
    expect(parseIngredientLine('ごま油')).toMatchObject({
      name: 'ごま油',
      quantity: null,
      unit: '',
    })
  })
})
