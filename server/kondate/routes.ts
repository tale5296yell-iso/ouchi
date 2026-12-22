import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { type ZodType, z } from 'zod'

import {
  type Ingredient,
  IngredientSchema,
  memoFor,
  type RecipeInput,
  RecipeInputSchema,
} from '@/kondate/api/schema'
import { withFavorite } from '@/kondate/lib/recipeTags'
import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { ai } from './ai'
import { eventShopping } from './eventShopping'
import { household } from './household'
import { items } from './items'
import { plan } from './plan'
import { bumpVersion, loadNgFoods, loadRecipe, loadRecipes, loadSettings, withNg } from './repo'
import { shopping } from './shopping'

/*
 * こんだての API（/api/kondate/*。docs/plans/kondate-merge.md の 4.1・4.7・4.13）。
 * - ログインはおうちの requireUser・requireMember。家族はログイン中の所属の family_id だけで決める
 * - 利用開始の印（kondate_settings.enabled_at）が立つまで、/status 以外は読み書きとも断る（4.10・4.13）。
 *   いその家族は K-5 の照合の後まで閉じたまま
 * - 別の家族の物と、無い物は同じ 404
 */
export const kondate = new Hono<AppEnv>()
kondate.use('*', requireUser, requireMember)
kondate.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

const apiError = (c: Context, status: 400 | 403 | 404 | 409, code: string, message: string) =>
  c.json({ error: { code, message } }, status)

function validJson<T extends ZodType>(schema: T) {
  return zValidator('json', schema, (result, c) => {
    if (!result.success) return apiError(c, 400, 'bad_request', '送った内容が正しくありません')
  })
}

/** 利用の状態。閉じていても読める（画面が案内を出すため） */
kondate.get('/status', async (c) => {
  const s = await loadSettings(c.env.DB, c.get('me').familyId)
  return c.json({
    enabled: Boolean(s?.enabledAt),
    ngConfirmed: Boolean(s?.ngConfirmedAt),
  })
})

/** ここから下は、利用開始の印が立った家族だけ */
const requireOpen = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.path === '/api/kondate/status') return next()
  const s = await loadSettings(c.env.DB, c.get('me').familyId)
  if (!s?.enabledAt) {
    return apiError(c, 403, 'kondate_closed', 'こんだては、まだこの家族では使えません')
  }
  await next()
})
kondate.use('*', requireOpen)
kondate.route('/', plan)
kondate.route('/', household)
kondate.route('/', shopping)
kondate.route('/', eventShopping)
kondate.route('/', items)
kondate.route('/', ai)

const MAX_RECIPES = 2000

/** 大きすぎる中身は断る（D1 の1行を大きくしすぎない） */
function tooLarge(r: RecipeInput) {
  return (
    !r.name.trim() ||
    r.name.length > 100 ||
    r.emoji.length > 16 ||
    r.tags.length > 30 ||
    r.ingredients.length > 100 ||
    (r.steps?.length ?? 0) > 100 ||
    JSON.stringify(r).length > 50_000
  )
}

kondate.get('/recipes', async (c) => {
  const { familyId } = c.get('me')
  const db = c.env.DB
  const [recipes, ngFoods, uses] = await Promise.all([
    loadRecipes(db, familyId),
    loadNgFoods(db, familyId),
    // 献立に入った回数（「よく作る順」の並び替え用）
    db
      .prepare(
        `SELECT recipe_id AS recipeId, COUNT(*) AS n FROM kondate_meal_entries
          WHERE family_id = ? AND recipe_id IS NOT NULL GROUP BY recipe_id`,
      )
      .bind(familyId)
      .all<{ recipeId: string; n: number }>(),
  ])
  const useCount = new Map(uses.results.map((u) => [u.recipeId, u.n]))
  return c.json(recipes.map((r) => ({ ...withNg(r, ngFoods), useCount: useCount.get(r.id) ?? 0 })))
})

/** 新しいレシピ。何人前の省略・null は「未登録」で保存する */
kondate.post('/recipes', validJson(RecipeInputSchema), async (c) => {
  const { familyId } = c.get('me')
  const db = c.env.DB
  const input = c.req.valid('json')
  if (tooLarge(input)) return apiError(c, 400, 'bad_request', '送った内容が大きすぎます')
  const count = await db
    .prepare('SELECT COUNT(*) AS n FROM kondate_recipes WHERE family_id = ?')
    .bind(familyId)
    .first<{ n: number }>()
  if ((count?.n ?? 0) >= MAX_RECIPES) {
    return apiError(c, 400, 'too_many', 'レシピが多すぎます。使わないレシピを消してください')
  }
  const id = `r-${crypto.randomUUID()}`
  const now = nowSec()
  await db.batch([
    db
      .prepare(
        `INSERT INTO kondate_recipes (id, family_id, name, emoji, minutes, servings, tags, rating,
           ingredients, steps, kids_note, imported, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        familyId,
        input.name.trim(),
        input.emoji,
        input.minutes,
        input.servings ?? null,
        JSON.stringify(input.tags),
        input.rating,
        JSON.stringify(input.ingredients),
        JSON.stringify(input.steps ?? []),
        input.kidsNote ?? null,
        input.imported ? 1 : 0,
        now,
        now,
      ),
    bumpVersion(db, familyId, now),
  ])
  const saved = await loadRecipe(db, familyId, id)
  if (!saved) throw new Error('保存したレシピを読めませんでした')
  return c.json(withNg(saved, await loadNgFoods(db, familyId)), 201)
})

/** 書き換え。何人前の省略・null は今の値のまま。別の家族のレシピは 404 */
const updateRecipeSchema = RecipeInputSchema.extend({
  baseIngredients: IngredientSchema.array().max(100).optional(),
})
kondate.put('/recipes/:id', validJson(updateRecipeSchema), async (c) => {
  const { familyId } = c.get('me')
  const db = c.env.DB
  const id = c.req.param('id')
  const { baseIngredients, ...input } = c.req.valid('json')
  if (tooLarge(input)) return apiError(c, 400, 'bad_request', '送った内容が大きすぎます')
  const original = await db
    .prepare('SELECT ingredients FROM kondate_recipes WHERE id = ? AND family_id = ?')
    .bind(id, familyId)
    .first<{ ingredients: string }>()
  if (!original) return apiError(c, 404, 'not_found', 'レシピが見つかりません')
  const base = original.ingredients
  const previous = IngredientSchema.array().parse(JSON.parse(base))
  const conflict = () =>
    apiError(c, 409, 'conflict', '材料が変更されました。レシピを開き直してください')
  if (baseIngredients) {
    // 両方を同じスキーマで読み、キー順や余分な項目に左右されずに比較する。
    if (JSON.stringify(previous) !== JSON.stringify(baseIngredients)) return conflict()
  } else {
    // 旧版の編集画面は11分類を送り返せない。同名なら旧分類・単位・数量の一致を優先し、1行を二重に使わない。
    const pending = new Set(input.ingredients)
    for (const matches of [
      (a: Ingredient, b: Ingredient) =>
        a.section === b.section && a.unit === b.unit && a.quantity === b.quantity,
      (a: Ingredient, b: Ingredient) => a.section === b.section && a.unit === b.unit,
      (a: Ingredient, b: Ingredient) => a.section === b.section,
      () => true,
    ]) {
      for (const item of pending) {
        const index = previous.findIndex((i) => i.name === item.name && matches(i, item))
        if (index < 0) continue
        pending.delete(item)
        const [stored] = previous.splice(index, 1)
        // 旧チャットでは古い提案・取り消しが11分類を含む場合もある。
        // 旧版は11分類を指定できないため、食い違いは家族の変更として扱う。
        if (item.aisle && stored?.aisle && item.aisle !== stored.aisle) return conflict()
        if (stored?.aisle) {
          item.aisle = stored.aisle
          item.section = stored.section
        }
      }
    }
    if (tooLarge(input)) return apiError(c, 400, 'bad_request', '送った内容が大きすぎます')
  }
  const now = nowSec()
  const [updated] = await db.batch([
    db
      .prepare(
        `UPDATE kondate_recipes
            SET name = ?, emoji = ?, minutes = ?, servings = COALESCE(?, servings), tags = ?,
                rating = ?, ingredients = ?, steps = ?, kids_note = ?, imported = ?, updated_at = ?
          WHERE id = ? AND family_id = ? AND ingredients = ?`,
      )
      .bind(
        input.name.trim(),
        input.emoji,
        input.minutes,
        input.servings ?? null,
        JSON.stringify(input.tags),
        input.rating,
        JSON.stringify(input.ingredients),
        JSON.stringify(input.steps ?? []),
        input.kidsNote ?? null,
        input.imported ? 1 : 0,
        now,
        id,
        familyId,
        base,
      ),
    // 材料が変わると、献立の照合に使う版も進める（4.13）
    bumpVersion(db, familyId, now),
  ])
  const saved = await loadRecipe(db, familyId, id)
  if (!saved) return apiError(c, 404, 'not_found', 'レシピが見つかりません')
  if (!updated?.meta.changes) return conflict()
  return c.json(withNg(saved, await loadNgFoods(db, familyId)))
})

/** お気に入りの付け外し。タグだけを書き換え、材料や作り方など本体は触らない（古い画面からの上書きを防ぐ） */
kondate.patch(
  '/recipes/:id/favorite',
  zValidator('json', z.object({ on: z.boolean() }), (result, c) => {
    if (!result.success) return apiError(c, 400, 'bad_request', '送った内容が正しくありません')
  }),
  async (c) => {
    const { familyId } = c.get('me')
    const db = c.env.DB
    const id = c.req.param('id')
    const { on } = c.req.valid('json')
    const recipe = await loadRecipe(db, familyId, id)
    if (!recipe) return apiError(c, 404, 'not_found', 'レシピが見つかりません')
    const tags = withFavorite(recipe.tags, on)
    if (tags.length > 30) return apiError(c, 400, 'bad_request', 'タグが多すぎます')
    const now = nowSec()
    await db.batch([
      db
        .prepare(
          'UPDATE kondate_recipes SET tags = ?, updated_at = ? WHERE id = ? AND family_id = ?',
        )
        .bind(JSON.stringify(tags), now, id, familyId),
      bumpVersion(db, familyId, now),
    ])
    const saved = await loadRecipe(db, familyId, id)
    if (!saved) return apiError(c, 404, 'not_found', 'レシピが見つかりません')
    return c.json(withNg(saved, await loadNgFoods(db, familyId)))
  },
)

/** 削除。献立に入っている分は、料理名のメモとして残す */
kondate.delete('/recipes/:id', async (c) => {
  const { familyId } = c.get('me')
  const db = c.env.DB
  const id = c.req.param('id')
  const recipe = await loadRecipe(db, familyId, id)
  if (!recipe) return apiError(c, 404, 'not_found', 'レシピが見つかりません')
  const now = nowSec()
  await db.batch([
    db
      .prepare(
        `UPDATE kondate_meal_entries SET recipe_id = NULL, free_text = ?, updated_at = ?
          WHERE family_id = ? AND recipe_id = ?`,
      )
      .bind(memoFor(recipe), now, familyId, id),
    db.prepare('DELETE FROM kondate_recipes WHERE id = ? AND family_id = ?').bind(id, familyId),
    bumpVersion(db, familyId, now),
  ])
  return c.json({ ok: true })
})
