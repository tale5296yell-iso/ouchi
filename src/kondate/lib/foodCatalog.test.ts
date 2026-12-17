import type { Ingredient, NgFood } from '@/kondate/api/schema'
import { findNgMatches } from './allergen'
import {
  findFoodEntry,
  foodCategories,
  looksLikeVagueGroup,
  matchRule,
  searchFoods,
} from './foodCatalog'

const ing = (name: string): Ingredient => ({ name, quantity: 1, unit: '個', section: 'produce' })
const ng = (name: string, severity: NgFood['severity'] = 'allergy'): NgFood => ({
  id: name,
  name,
  severity,
})

describe('食材の辞書', () => {
  it('まとめた言葉（きのこ類）は、中身の食材すべてに当たる', () => {
    const matches = findNgMatches([ing('しめじ')], [ng('きのこ類', 'dislike')])
    expect(matches.map((m) => m.ingredientName)).toEqual(['しめじ'])
    expect(findNgMatches([ing('舞茸')], [ng('キノコ')])).toHaveLength(1)
  })

  it('魚介類は、えび・いか・貝・魚卵までたどる', () => {
    const { terms } = matchRule('魚介類')
    for (const t of ['えび', 'いか', 'あさり', 'たらこ', 'さけ']) expect(terms).toContain(t)
  })

  it('果物の「もも」は、鶏もも肉には当てない', () => {
    expect(findNgMatches([ing('鶏もも肉')], [ng('もも')])).toEqual([])
    expect(findNgMatches([ing('白桃')], [ng('もも')])).toHaveLength(1)
  })

  it('そば（アレルギー）は、焼きそばの麺には当てない', () => {
    expect(findNgMatches([ing('焼きそば用の麺')], [ng('そば')])).toEqual([])
    expect(findNgMatches([ing('そば（乾麺）')], [ng('蕎麦')])).toHaveLength(1)
  })

  it('項目の名前を優先して引く（豆腐を苦手にしても、大豆の食品すべてには広げない）', () => {
    expect(findFoodEntry('豆腐')?.name).toBe('豆腐')
    expect(findNgMatches([ing('納豆')], [ng('豆腐', 'dislike')])).toEqual([])
    expect(findNgMatches([ing('木綿豆腐')], [ng('大豆')])).toHaveLength(1)
  })

  it('辞書にない「〇〇類」は、大まかな言葉として見分ける', () => {
    expect(looksLikeVagueGroup('海藻類')).toBe(true)
    expect(looksLikeVagueGroup('きのこ類')).toBe(false)
    expect(looksLikeVagueGroup('パクチー')).toBe(false)
  })

  it('探すときは別の書き方でも見つかる', () => {
    expect(searchFoods('海老').map((e) => e.name)).toContain('えび')
    expect(searchFoods('キノコ').map((e) => e.name)).toContain('きのこ類')
  })

  it('一覧の名前は分類をまたいで重ならない', () => {
    const names = foodCategories.flatMap((c) => c.items.map((i) => i.name))
    expect(new Set(names).size).toBe(names.length)
  })
})
