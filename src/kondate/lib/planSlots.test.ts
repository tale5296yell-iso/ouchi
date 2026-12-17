import type { ChatMeal, MealEntry } from '@/kondate/api/schema'
import { applyChanges, applyChatMeals, flattenPlan, groupEntries, planKey } from './planSlots'

const e = (slot: 'lunch' | 'dinner', position: number, freeText: string): MealEntry => ({
  date: '2026-11-30',
  slot,
  position,
  recipeId: null,
  freeText,
})
const meal = (action: 'add' | 'remove', title: string): ChatMeal => ({
  date: '2026-11-30',
  slot: 'dinner',
  action,
  recipeId: null,
  freeText: title,
  title,
  ngMatches: [],
})

describe('献立の枠（最大4品）', () => {
  it('並び順どおりにまとめ、以前の版の1枠1品の保存（position なし）も読める', () => {
    const plan = groupEntries([
      e('dinner', 1, '味噌汁'),
      e('dinner', 0, 'ハンバーグ'),
      { date: '2026-11-30', slot: 'lunch', recipeId: null, freeText: 'うどん' },
    ])
    expect(plan.get(planKey('2026-11-30', 'dinner'))?.map((x) => x.freeText)).toEqual([
      'ハンバーグ',
      '味噌汁',
    ])
    expect(flattenPlan(plan)).toHaveLength(3)
  })

  it('変更は枠をまるごと置き換え、取り消し用に最初の状態を返す（古い entry の形も）', () => {
    const plan = groupEntries([e('dinner', 0, 'ハンバーグ')])
    const { previous } = applyChanges(plan, [
      {
        date: '2026-11-30',
        slot: 'dinner',
        dishes: [
          { recipeId: null, freeText: 'ハンバーグ' },
          { recipeId: null, freeText: 'サラダ' },
        ],
      },
      { date: '2026-11-30', slot: 'dinner', dishes: [] },
      { date: '2026-11-30', slot: 'lunch', entry: { recipeId: 'r-udon', freeText: null } },
    ])
    expect(previous).toEqual([
      { date: '2026-11-30', slot: 'dinner', dishes: [{ recipeId: null, freeText: 'ハンバーグ' }] },
      { date: '2026-11-30', slot: 'lunch', dishes: [] },
    ])
    expect(plan.has(planKey('2026-11-30', 'dinner'))).toBe(false)
    expect(plan.get(planKey('2026-11-30', 'lunch'))?.[0].recipeId).toBe('r-udon')
  })

  it('AI に頼むの案: 外してから足す。4品を超える分は入れない', () => {
    const current = ['ハンバーグ', '味噌汁', 'サラダ'].map((t) => ({
      recipeId: null,
      freeText: t,
      title: t,
    }))
    const changed = applyChatMeals(current, [meal('add', 'カレー'), meal('remove', 'ハンバーグ')])
    expect(changed.dishes.map((d) => d.freeText)).toEqual(['味噌汁', 'サラダ', 'カレー'])
    const full = applyChatMeals(current, [meal('add', 'カレー'), meal('add', 'ナン')])
    expect(full.dishes).toHaveLength(4)
    expect(full.skipped).toEqual(['ナン'])
  })
})
