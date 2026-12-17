import {
  type ChatMeal,
  changeDishes,
  MAX_DISHES,
  type MealChange,
  type MealDish,
  type MealEntry,
  type MealSlot,
  type NgFood,
  type NgMatch,
  type PlanDish,
  type PlanSlot,
  type Recipe,
} from '@/kondate/api/schema'
import { findNgMatches } from '@/kondate/lib/allergen'

/*
 * 献立の枠（日付×昼夜）の組み立てと変更。サーバー（server/routes/plan.ts）と mock アダプタで共有する。
 * 1つの枠には料理が最大4品（MAX_DISHES）、並び順（position）つきで入る。
 * 変更（MealChange）は「その枠の料理をまるごと置き換える」形。
 */

/** 枠ごとの料理（並び順どおり） */
export type SlotPlan = Map<string, MealEntry[]>

export const planKey = (date: string, slot: MealSlot) => `${date}|${slot}`

export function groupEntries(entries: MealEntry[]): SlotPlan {
  const plan: SlotPlan = new Map()
  for (const e of entries) {
    const k = planKey(e.date, e.slot)
    plan.set(k, [...(plan.get(k) ?? []), e])
  }
  for (const list of plan.values()) list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  return plan
}

/** 保存する形（並び順をつけ直す） */
export function flattenPlan(plan: SlotPlan): MealEntry[] {
  return [...plan.values()].flatMap((list) => list.map((e, i) => ({ ...e, position: i })))
}

export function dishOf(e: Pick<MealEntry, 'recipeId' | 'freeText'>): MealDish {
  return { recipeId: e.recipeId, freeText: e.freeText }
}

/**
 * 料理1品の NG 照合。レシピなら材料で、材料の無いメモ（レシピ削除後の料理名も）なら料理名で照合する
 * （kondate-merge.md の 4.13。旧 server/ai/chat.ts と同じ）
 */
export function dishNgMatches(
  recipe: Pick<Recipe, 'ingredients'> | null,
  freeText: string | null,
  ngFoods: NgFood[],
): NgMatch[] {
  if (recipe) return findNgMatches(recipe.ingredients, ngFoods)
  if (!freeText) return []
  return findNgMatches([{ name: freeText, quantity: null, unit: '', section: 'pantry' }], ngFoods)
}

export function buildSlot(
  plan: SlotPlan,
  recipes: { get(id: string): Recipe | undefined },
  ngFoods: NgFood[],
  date: string,
  slot: MealSlot,
): PlanSlot {
  const dishes: PlanDish[] = (plan.get(planKey(date, slot)) ?? [])
    .slice(0, MAX_DISHES)
    .map((e, i) => {
      const recipe = e.recipeId ? (recipes.get(e.recipeId) ?? null) : null
      return {
        position: i,
        entry: { ...e, position: i },
        recipe,
        ngMatches: dishNgMatches(recipe, e.freeText, ngFoods),
      }
    })
  const first = dishes[0]
  return {
    date,
    slot,
    dishes,
    // 古い版の画面のための1品目の写し
    entry: first?.entry ?? null,
    recipe: first?.recipe ?? null,
    ngMatches: first?.ngMatches ?? [],
  }
}

/**
 * 変更を当てる（plan を書き換える）。戻り値は取り消し用の「変更前の中身」
 * （同じ枠への変更が複数あっても、最初の状態に戻す）と、変わった枠の鍵。
 */
export function applyChanges(
  plan: SlotPlan,
  changes: MealChange[],
): { previous: MealChange[]; touched: Set<string> } {
  const previous = new Map<string, MealChange>()
  const touched = new Set<string>()
  for (const c of changes) {
    const k = planKey(c.date, c.slot)
    if (!previous.has(k)) {
      previous.set(k, {
        date: c.date,
        slot: c.slot,
        dishes: (plan.get(k) ?? []).map(dishOf),
      })
    }
    const dishes = changeDishes(c).filter((d) => d.recipeId || d.freeText)
    if (dishes.length === 0) plan.delete(k)
    else {
      plan.set(
        k,
        dishes.map((d, i) => ({ date: c.date, slot: c.slot, position: i, ...d })),
      )
    }
    touched.add(k)
  }
  return { previous: [...previous.values()], touched }
}

/** その期間の料理の数（ホームの「今週の献立がまだありません」に使う） */
export function countDishes(plan: SlotPlan, from: string, to: string): number {
  let n = 0
  for (const list of plan.values()) {
    for (const e of list) if (e.date >= from && e.date <= to) n++
  }
  return n
}

/**
 * 「AI に頼む」の献立の案を、その枠のいまの料理に当てる。外す案を先に、足す案をあとに当てる。
 * 外す案は、同じレシピ（メモなら同じ料理名）の1品目を外す。入りきらない足す案は入れず、skipped に返す。
 */
export function applyChatMeals(
  current: Array<MealDish & { title: string }>,
  meals: ChatMeal[],
): { dishes: MealDish[]; skipped: string[] } {
  const list = [...current]
  for (const m of meals.filter((x) => x.action === 'remove')) {
    const i = list.findIndex((d) =>
      m.recipeId ? d.recipeId === m.recipeId : d.title === m.title || d.freeText === m.title,
    )
    if (i >= 0) list.splice(i, 1)
  }
  const skipped: string[] = []
  for (const m of meals.filter((x) => x.action !== 'remove')) {
    if (list.length >= MAX_DISHES) skipped.push(m.title)
    else list.push({ recipeId: m.recipeId, freeText: m.freeText, title: m.title })
  }
  return { dishes: list.map(({ title: _t, ...d }) => d), skipped }
}
