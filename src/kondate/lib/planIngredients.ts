import type { ChatItem, Ingredient, MealSlot } from '@/kondate/api/schema'
import { addDays, dayParts, startOfWeek } from '@/kondate/lib/date'
import { normalizeFoodName } from '@/kondate/lib/foodCatalog'

/*
 * 「来週の献立の材料を買い物リストに入れて」。
 * 期間の献立に入っているレシピの材料を集め、同じ名前は1つにまとめる（単位が同じなら数を足す）。
 * 家にあるもの（数が1以上）と、まだ買っていない買い物リストの品目は除く。
 * AI には期間だけを決めさせ、材料の計算はここで行う（AI の出力をそのまま信じない・キーがなくても動く）。
 * サーバー（AI あり・なし）と mock アダプタで共有する。
 */

export type PlanRange = { from: string; to: string; label: string }

export type PlannedEntry = {
  date: string
  slot: MealSlot
  recipe: { name: string; ingredients: Ingredient[] } | null
}

/** 頼みの文が「献立の材料を買い物リストへ」か */
export function isPlanShoppingRequest(text: string): boolean {
  return (
    /(献立|メニュー|ごはん)/.test(text) &&
    /(材料|食材)/.test(text) &&
    /(買い物|買う|リスト)/.test(text)
  )
}

function label(from: string, to: string): string {
  const a = dayParts(from)
  const b = dayParts(to)
  return from === to
    ? `${a.month}/${a.day}（${a.weekday}）`
    : `${a.month}/${a.day}（${a.weekday}）〜${b.month}/${b.day}（${b.weekday}）`
}

/** 文から期間を読む（来週・今週・明日・今日・週末）。書いていなければ今週の残り */
export function planRangeFromText(text: string, today: string): PlanRange {
  const monday = startOfWeek(today)
  const make = (from: string, to: string, name: string) => ({
    from,
    to,
    label: `${name}（${label(from, to)}）`,
  })
  if (/再来週/.test(text)) return make(addDays(monday, 14), addDays(monday, 20), '再来週')
  if (/来週/.test(text)) return make(addDays(monday, 7), addDays(monday, 13), '来週')
  if (/明日/.test(text)) return make(addDays(today, 1), addDays(today, 1), '明日')
  if (/今日/.test(text)) return make(today, today, '今日')
  if (/週末|土日/.test(text)) {
    const sat = addDays(monday, 5)
    return make(sat < today ? today : sat, addDays(monday, 6), '週末')
  }
  return make(today, addDays(monday, 6), '今週')
}

export function rangeLabel(from: string, to: string): string {
  return label(from, to)
}

export type PlanShopping = {
  items: ChatItem[]
  /** 材料を集めたレシピの数 */
  recipeCount: number
  skippedPantry: string[]
  skippedListed: string[]
}

export function planShoppingItems(
  entries: PlannedEntry[],
  range: { from: string; to: string },
  pantryNames: string[],
  shoppingNames: string[],
): PlanShopping {
  const inPantry = new Set(pantryNames.map(normalizeFoodName))
  const listed = new Set(shoppingNames.map(normalizeFoodName))
  const merged = new Map<string, ChatItem & { forRecipes: string[] }>()
  const skippedPantry = new Set<string>()
  const skippedListed = new Set<string>()
  const recipes = new Set<string>()

  const inRange = entries
    .filter((e) => e.recipe && e.date >= range.from && e.date <= range.to)
    .sort((a, b) => `${a.date}${a.slot}`.localeCompare(`${b.date}${b.slot}`))
  for (const e of inRange) {
    const recipe = e.recipe as NonNullable<PlannedEntry['recipe']>
    recipes.add(`${e.date}|${e.slot}`)
    for (const ing of recipe.ingredients) {
      const key = normalizeFoodName(ing.name)
      if (inPantry.has(key)) {
        skippedPantry.add(ing.name)
        continue
      }
      if (listed.has(key)) {
        skippedListed.add(ing.name)
        continue
      }
      const prev = merged.get(key)
      if (!prev) {
        merged.set(key, {
          name: ing.name,
          quantity: ing.quantity,
          unit: ing.unit,
          section: ing.section,
          aisle: ing.aisle,
          forRecipes: [recipe.name],
        })
        continue
      }
      // 同名をまとめるときは旧版の推測より、登録された最初の11分類を優先。
      if (!prev.aisle && ing.aisle) {
        prev.aisle = ing.aisle
        prev.section = ing.section
      }
      if (!prev.forRecipes.includes(recipe.name)) prev.forRecipes.push(recipe.name)
      if (prev.quantity !== null && ing.quantity !== null && prev.unit === ing.unit) {
        prev.quantity = Math.round((prev.quantity + ing.quantity) * 100) / 100
      } else if (prev.unit !== ing.unit || ing.quantity === null) {
        // 単位がちがう・「少々」などは足せないので、数は書かない（買うときに決める）
        prev.quantity = null
        if (prev.unit !== ing.unit) prev.unit = ''
      }
    }
  }
  return {
    items: [...merged.values()].slice(0, 80),
    recipeCount: recipes.size,
    skippedPantry: [...skippedPantry],
    skippedListed: [...skippedListed],
  }
}

/** 画面に出す返事の文 */
export function planShoppingText(range: PlanRange, result: PlanShopping): string {
  if (result.recipeCount === 0) {
    return `${range.label}の献立に、レシピの入った料理がありません。先に献立を決めてから頼んでください。`
  }
  if (result.items.length === 0) {
    return `${range.label}の献立（${result.recipeCount}品）の材料は、家にあるか、もう買い物リストにあります。`
  }
  const notes = [
    result.skippedPantry.length > 0 &&
      `家にあるもの（${result.skippedPantry.slice(0, 5).join('・')}${result.skippedPantry.length > 5 ? 'など' : ''}）`,
    result.skippedListed.length > 0 &&
      `もうリストにあるもの（${result.skippedListed.slice(0, 5).join('・')}${result.skippedListed.length > 5 ? 'など' : ''}）`,
  ].filter(Boolean)
  return [
    `${range.label}の献立（${result.recipeCount}品）の材料を${result.items.length}件まとめました。`,
    notes.length > 0 ? `${notes.join('と')}は除いています。` : '',
    '確かめて「登録する」を押してください。',
  ].join('')
}
