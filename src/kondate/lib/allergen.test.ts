import type { Ingredient, NgFood } from '@/kondate/api/schema'
import { findNgMatches, hasAllergy, normalizeFoodName } from './allergen'

const ing = (name: string): Ingredient => ({ name, quantity: 1, unit: '個', section: 'produce' })

describe('normalizeFoodName', () => {
  it('カタカナ・全角・空白の違いをそろえる', () => {
    expect(normalizeFoodName('エビ')).toBe('えび')
    expect(normalizeFoodName(' む き えび ')).toBe('むきえび')
    expect(normalizeFoodName('ＡＢＣ')).toBe('abc')
  })
})

describe('findNgMatches', () => {
  const ng: NgFood[] = [
    { id: 'n1', name: 'にんじん', severity: 'dislike' },
    { id: 'n2', name: 'エビ', severity: 'allergy' },
  ]

  it('材料名に含まれていれば当たりにし、アレルギーを先に並べる', () => {
    const matches = findNgMatches([ing('にんじん'), ing('むきえび')], ng)
    expect(matches.map((m) => [m.ngName, m.severity, m.ingredientName])).toEqual([
      ['エビ', 'allergy', 'むきえび'],
      ['にんじん', 'dislike', 'にんじん'],
    ])
    expect(hasAllergy(matches)).toBe(true)
  })

  it('漢字などの表記ゆれでも当たる（えび↔海老、そば↔蕎麦、卵↔玉子）', () => {
    const allergies: NgFood[] = [
      { id: 'a', name: 'えび', severity: 'allergy' },
      { id: 'b', name: '蕎麦', severity: 'allergy' },
      { id: 'c', name: '卵', severity: 'allergy' },
    ]
    const matches = findNgMatches([ing('むき海老'), ing('そば（乾麺）'), ing('玉子')], allergies)
    expect(matches.map((m) => [m.ngName, m.ingredientName])).toEqual([
      ['えび', 'むき海老'],
      ['蕎麦', 'そば（乾麺）'],
      ['卵', '玉子'],
    ])
  })

  it('当たりがなければ空', () => {
    const matches = findNgMatches([ing('キャベツ')], ng)
    expect(matches).toEqual([])
    expect(hasAllergy(matches)).toBe(false)
  })
})
