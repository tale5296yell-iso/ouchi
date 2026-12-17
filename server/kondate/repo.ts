import type { Ingredient, NgFood, Recipe, RecipeWithNg } from '@/kondate/api/schema'
import { findNgMatches, hasAllergy } from '@/kondate/lib/allergen'

/*
 * こんだての D1 の読み書きのうち、複数のルートで使うもの（旧 kondate-ui の server/repo.ts）。
 * どの関数も family_id を必ず受け取り、条件に入れる（リクエストの値ではなく、ログイン中の所属の family_id。4.7）。
 */

export type KondateSettings = {
  enabledAt: number | null
  ngConfirmedAt: number | null
  version: number
}

export async function loadSettings(db: D1Database, familyId: string) {
  return db
    .prepare(
      `SELECT enabled_at AS enabledAt, ng_confirmed_at AS ngConfirmedAt, version
         FROM kondate_settings WHERE family_id = ?`,
    )
    .bind(familyId)
    .first<KondateSettings>()
}

export async function loadNgFoods(db: D1Database, familyId: string): Promise<NgFood[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, severity FROM kondate_ng_foods WHERE family_id = ? ORDER BY sort_order, id`,
    )
    .bind(familyId)
    .all<NgFood>()
  return results
}

/** 設定・NG・材料が変わったときに必ず進める版（4.13）。ほかの書き込みと同じ batch に入れる */
export function bumpVersion(db: D1Database, familyId: string, now: number) {
  return db
    .prepare(
      'UPDATE kondate_settings SET version = version + 1, updated_at = ? WHERE family_id = ?',
    )
    .bind(now, familyId)
}

type RecipeRow = {
  id: string
  name: string
  emoji: string
  minutes: number
  servings: number | null
  tags: string
  rating: Recipe['rating']
  ingredients: string
  steps: string
  kidsNote: string | null
  imported: number
}

const RECIPE_COLUMNS = `id, name, emoji, minutes, servings, tags, rating, ingredients, steps,
  kids_note AS kidsNote, imported`

function parseArray<T>(s: string): T[] {
  try {
    const v = JSON.parse(s) as unknown
    return Array.isArray(v) ? (v as T[]) : []
  } catch {
    return []
  }
}

function toRecipe(r: RecipeRow): Recipe {
  return {
    id: r.id,
    name: r.name,
    emoji: r.emoji,
    minutes: r.minutes,
    servings: r.servings,
    tags: parseArray<string>(r.tags),
    rating: r.rating,
    ingredients: parseArray<Ingredient>(r.ingredients),
    steps: parseArray<string>(r.steps),
    kidsNote: r.kidsNote,
    imported: Boolean(r.imported),
  }
}

export async function loadRecipes(db: D1Database, familyId: string): Promise<Recipe[]> {
  const { results } = await db
    .prepare(
      `SELECT ${RECIPE_COLUMNS} FROM kondate_recipes WHERE family_id = ? ORDER BY created_at, id`,
    )
    .bind(familyId)
    .all<RecipeRow>()
  return results.map(toRecipe)
}

export async function loadRecipe(db: D1Database, familyId: string, id: string) {
  const row = await db
    .prepare(`SELECT ${RECIPE_COLUMNS} FROM kondate_recipes WHERE family_id = ? AND id = ?`)
    .bind(familyId, id)
    .first<RecipeRow>()
  return row ? toRecipe(row) : null
}

/** NG の照合はサーバーで行う（守ること 6。画面だけに頼らない） */
export function withNg(recipe: Recipe, ngFoods: NgFood[]): RecipeWithNg {
  return { ...recipe, ngMatches: findNgMatches(recipe.ingredients, ngFoods) }
}

/**
 * 献立に入れてよいか（K-2 の献立の書き込みで使う。4.7・4.12）。
 * NG が未設定・未確認なら 'ng_unconfirmed'、アレルギーに当たれば 'allergy'、よければ null。
 */
export function mealBlockReason(
  settings: Pick<KondateSettings, 'ngConfirmedAt'>,
  ngFoods: NgFood[],
  ingredients: Ingredient[],
): 'ng_unconfirmed' | 'allergy' | null {
  if (ngFoods.length === 0 && settings.ngConfirmedAt === null) return 'ng_unconfirmed'
  return hasAllergy(findNgMatches(ingredients, ngFoods)) ? 'allergy' : null
}
