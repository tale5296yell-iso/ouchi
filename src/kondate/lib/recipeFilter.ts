import type { RecipeWithNg } from '@/kondate/api/schema'
import { normalizeFoodName } from '@/kondate/lib/foodCatalog'
import { isFavorite } from '@/kondate/lib/recipeTags'

/*
 * レシピの探し方（レシピタブと、献立の「＋決める」で共通）。
 * - 検索欄: 料理名・材料名・タグ
 * - ★お気に入り: お気に入りだけ
 * - 絞り込み: タグ（複数選ぶと「どれも付いている」）・調理時間・食べられないものを含むレシピを除く
 * - 並び替え: よく作る順（献立に入った回数）・新しい順・時間が短い順・名前順
 */

export type RecipeFilter = {
  favorite: boolean
  tags: string[]
  /** 調理時間の上限（分）。null は指定なし */
  maxMinutes: number | null
  /** アレルギー・苦手に当たるレシピを除く */
  excludeNg: boolean
}

export type RecipeSort = 'popular' | 'new' | 'quick' | 'name'

export const emptyFilter: RecipeFilter = {
  favorite: false,
  tags: [],
  maxMinutes: null,
  excludeNg: false,
}

export const sortLabels: Record<RecipeSort, string> = {
  popular: 'よく作る順',
  new: '新しい順',
  quick: '時間が短い順',
  name: '名前順',
}

export const minuteOptions = [15, 30, 60] as const

/** 「絞り込み」の中で選んでいる条件の数（ボタンに出す。お気に入りは外のボタンなので数えない） */
export function filterCount(f: RecipeFilter): number {
  return f.tags.length + (f.maxMinutes !== null ? 1 : 0) + (f.excludeNg ? 1 : 0)
}

export function matchesQuery(recipe: RecipeWithNg, query: string): boolean {
  const q = normalizeFoodName(query.trim())
  if (!q) return true
  return (
    normalizeFoodName(recipe.name).includes(q) ||
    recipe.ingredients.some((i) => normalizeFoodName(i.name).includes(q)) ||
    recipe.tags.some((t) => normalizeFoodName(t).includes(q))
  )
}

export function matchesFilter(recipe: RecipeWithNg, f: RecipeFilter): boolean {
  if (f.favorite && !isFavorite(recipe)) return false
  if (f.tags.some((t) => !recipe.tags.includes(t))) return false
  if (f.maxMinutes !== null && recipe.minutes > f.maxMinutes) return false
  if (f.excludeNg && recipe.ngMatches.length > 0) return false
  return true
}

/**
 * 探して並べる。recipes は登録した順（古い順）で渡す（サーバーも mock もその順で返す）。
 * 同じ順位のときは、登録の新しいものを先に。
 */
export function findRecipes(
  recipes: RecipeWithNg[],
  query: string,
  filter: RecipeFilter,
  sort: RecipeSort,
): RecipeWithNg[] {
  const order = new Map(recipes.map((r, i) => [r.id, i]))
  const newer = (a: RecipeWithNg, b: RecipeWithNg) =>
    (order.get(b.id) ?? 0) - (order.get(a.id) ?? 0)
  const compare: Record<RecipeSort, (a: RecipeWithNg, b: RecipeWithNg) => number> = {
    popular: (a, b) => (b.useCount ?? 0) - (a.useCount ?? 0) || newer(a, b),
    new: newer,
    quick: (a, b) => a.minutes - b.minutes || newer(a, b),
    name: (a, b) => a.name.localeCompare(b.name, 'ja') || newer(a, b),
  }
  return recipes
    .filter((r) => matchesQuery(r, query) && matchesFilter(r, filter))
    .sort(compare[sort])
}
