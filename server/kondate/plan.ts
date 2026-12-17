import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import { z } from 'zod'

import {
  changeDishes,
  type HomeData,
  MealChangeSchema,
  type MealDish,
  type MealSlot,
  type Recipe,
  type WeekPlan,
} from '@/kondate/api/schema'
import { hasAllergy } from '@/kondate/lib/allergen'
import { addDays, startOfWeek } from '@/kondate/lib/date'
import {
  applyChanges,
  buildSlot,
  countDishes,
  dishNgMatches,
  groupEntries,
  planKey,
  type SlotPlan,
} from '@/kondate/lib/planSlots'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { loadNgFoods, loadRecipes, loadSettings } from './repo'

/*
 * 献立（K-2。旧 kondate-ui の server/routes/plan.ts。docs/plans/kondate-merge.md の 4.7・4.12・4.13）。
 * - 「今日」は端末から日付を受け取る（旧と同じ）
 * - 書き込みは、保存の前に同じ家族の最新の NG と材料で照合する。新しく入る料理がアレルギーに当たれば全体を断る
 *   （移動元も消さない）。NG が未設定・未確認の間は、献立の書き込みをすべて断る
 * - 照合に使った版（kondate_settings.version）が保存のときに変わっていたら、全体を断る（409。読み直してもらう）
 */
export const plan = new Hono<AppEnv>()

const SLOTS: MealSlot[] = ['lunch', 'dinner']

type C = Context<AppEnv>
const apiError = (c: Context, status: 400 | 403 | 409, code: string, message: string) =>
  c.json({ error: { code, message } }, status)

async function loadPlan(c: C, from: string, to: string): Promise<SlotPlan> {
  const { results } = await c.env.DB.prepare(
    `SELECT date, slot, position, recipe_id AS recipeId, free_text AS freeText
       FROM kondate_meal_entries WHERE family_id = ? AND date BETWEEN ? AND ?`,
  )
    .bind(c.get('me').familyId, from, to)
    .all<{
      date: string
      slot: MealSlot
      position: number
      recipeId: string | null
      freeText: string | null
    }>()
  return groupEntries(results)
}

async function context(c: C) {
  const familyId = c.get('me').familyId
  const [ngFoods, recipeList] = await Promise.all([
    loadNgFoods(c.env.DB, familyId),
    loadRecipes(c.env.DB, familyId),
  ])
  return { ngFoods, recipes: new Map(recipeList.map((r) => [r.id, r])) }
}

plan.get('/home', zValidator('query', z.object({ date: z.iso.date() })), async (c) => {
  const { date } = c.req.valid('query')
  const monday = startOfWeek(date)
  const sunday = addDays(monday, 6)
  const [{ ngFoods, recipes }, p, shop] = await Promise.all([
    context(c),
    loadPlan(c, monday, sunday),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(checked), 0) AS checked FROM kondate_shopping_items
        WHERE family_id = ? AND list = 'buy' AND deleted_at_ms IS NULL`,
    )
      .bind(c.get('me').familyId)
      .first<{ total: number; checked: number }>(),
  ])
  const meals = SLOTS.map((slot) => {
    const { date: _d, slot: _s, ...rest } = buildSlot(p, recipes, ngFoods, date, slot)
    return { slot, ...rest }
  })
  const body: HomeData = {
    date,
    meals,
    weekPlannedCount: countDishes(p, monday, sunday),
    shopping: { total: shop?.total ?? 0, checked: shop?.checked ?? 0 },
  }
  return c.json(body)
})

plan.get(
  '/weeks/:weekStart',
  zValidator('param', z.object({ weekStart: z.iso.date() })),
  async (c) => {
    const { weekStart } = c.req.valid('param')
    const [{ ngFoods, recipes }, p] = await Promise.all([
      context(c),
      loadPlan(c, weekStart, addDays(weekStart, 6)),
    ])
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(weekStart, i)
      return {
        date,
        lunch: buildSlot(p, recipes, ngFoods, date, 'lunch'),
        dinner: buildSlot(p, recipes, ngFoods, date, 'dinner'),
      }
    })
    const body: WeekPlan = { weekStart, days }
    return c.json(body)
  },
)

const dishKey = (d: MealDish) => (d.recipeId ? `r:${d.recipeId}` : `t:${d.freeText ?? ''}`)

/**
 * 変更で新しく入る料理（その枠に前から無かった物）。同じ料理が何品あっても数で比べる。
 * 前から入っていた料理は、後から NG が増えても、ほかの料理を外す・並べ替えるのを止めない（外すのは自由）
 */
export function addedDishes(before: MealDish[], after: MealDish[]): MealDish[] {
  const left = new Map<string, number>()
  for (const d of before) left.set(dishKey(d), (left.get(dishKey(d)) ?? 0) + 1)
  return after.filter((d) => {
    const n = left.get(dishKey(d)) ?? 0
    if (n > 0) {
      left.set(dishKey(d), n - 1)
      return false
    }
    return true
  })
}

/**
 * 献立の変更。枠ごとに料理をまるごと置き換える。取り消し用に、変更前の中身を返す。
 * 断るとき：NG 未確認（403 ng_unconfirmed）、アレルギー（400 allergy）、別の家族・無いレシピ（400）、
 * 照合と保存の間に NG・レシピが変わった（409 conflict）
 */
plan.post(
  '/meal-changes',
  zValidator('json', z.object({ changes: z.array(MealChangeSchema).max(100) }), (r, c) => {
    if (!r.success) return apiError(c, 400, 'bad_request', '送った内容が正しくありません')
  }),
  async (c) => {
    const familyId = c.get('me').familyId
    const db = c.env.DB
    const { changes } = c.req.valid('json')
    if (changes.length === 0) return c.json({ previous: [] })

    // 照合に使う版を先に読む（この後に NG・材料が変わったら、保存の時に気づける）
    const settings = await loadSettings(db, familyId)
    const { ngFoods, recipes } = await context(c)
    if (!settings || (ngFoods.length === 0 && settings.ngConfirmedAt === null)) {
      return apiError(
        c,
        403,
        'ng_unconfirmed',
        '先に、NG 食材（アレルギー・苦手）を設定するか、「NG 食材はない」を確かめてください',
      )
    }

    const dates = changes.map((ch) => ch.date).sort()
    const p = await loadPlan(c, dates[0] as string, dates[dates.length - 1] as string)
    const before = new Map([...p].map(([k, v]) => [k, v.map((e) => e)]))

    // 画面が読んだ枠の中身（base）が保存済みと違えば、ほかの端末が先に変えている。上書きせず読み直してもらう
    for (const ch of changes) {
      if (!ch.base) continue
      const current = (before.get(planKey(ch.date, ch.slot)) ?? []).map((e) =>
        dishKey({ recipeId: e.recipeId, freeText: e.freeText }),
      )
      const seen = ch.base.filter((d) => d.recipeId || d.freeText).map(dishKey)
      if (current.length !== seen.length || current.some((k, i) => k !== seen[i])) {
        return apiError(
          c,
          409,
          'conflict',
          'ほかの端末で献立が変わりました。読み直してから、もう一度入れてください',
        )
      }
    }

    // 新しく入る料理を照合する（移動・コピー・追加・取り消し・直接の呼び出しのすべて）
    const blocked: string[] = []
    for (const ch of changes) {
      const k = planKey(ch.date, ch.slot)
      const prev = (before.get(k) ?? []).map((e) => ({
        recipeId: e.recipeId,
        freeText: e.freeText,
      }))
      const next = changeDishes(ch).filter((d) => d.recipeId || d.freeText)
      for (const d of addedDishes(prev, next)) {
        let recipe: Recipe | null = null
        if (d.recipeId) {
          recipe = recipes.get(d.recipeId) ?? null
          if (!recipe) {
            return apiError(c, 400, 'bad_request', 'レシピが見つかりません。読み直してください')
          }
        }
        if (hasAllergy(dishNgMatches(recipe, d.freeText, ngFoods))) {
          blocked.push(recipe?.name ?? d.freeText ?? '')
        }
      }
    }
    if (blocked.length > 0) {
      return apiError(
        c,
        400,
        'allergy',
        `「${blocked.join('」「')}」は、アレルギーの食材を含むので献立に入れられません`,
      )
    }

    const { previous, touched } = applyChanges(p, changes)
    const now = nowSec()
    const statements = [
      // 照合に使った版が変わっていたら、NOT NULL の違反で batch 全体を取り消す（1つの取引）
      db
        .prepare(
          `INSERT INTO kondate_counters (family_id, k, v)
           SELECT ?, 'meal_guard', NULL
            WHERE NOT EXISTS (SELECT 1 FROM kondate_settings WHERE family_id = ? AND version = ?)`,
        )
        .bind(familyId, familyId, settings.version),
      // 画面が読んだ枠（base）が、保存の取引の中でも同じかを確かめる（読んでから保存までの間の書き込みも拾う）
      ...changes
        .filter((ch) => ch.base)
        .map((ch) =>
          db
            .prepare(
              `INSERT INTO kondate_counters (family_id, k, v)
               SELECT ?, 'meal_guard', NULL
                WHERE COALESCE((SELECT group_concat(k, char(31)) FROM (
                        SELECT CASE WHEN recipe_id IS NOT NULL THEN 'r:' || recipe_id
                                    ELSE 't:' || COALESCE(free_text, '') END AS k
                          FROM kondate_meal_entries
                         WHERE family_id = ? AND date = ? AND slot = ? ORDER BY position)), '') != ?`,
            )
            .bind(
              familyId,
              familyId,
              ch.date,
              ch.slot,
              (ch.base ?? [])
                .filter((d) => d.recipeId || d.freeText)
                .map(dishKey)
                .join(String.fromCharCode(31)),
            ),
        ),
      ...[...touched].flatMap((k) => {
        const [date, slot] = k.split('|') as [string, MealSlot]
        const dishes = p.get(k) ?? []
        return [
          db
            .prepare(
              'DELETE FROM kondate_meal_entries WHERE family_id = ? AND date = ? AND slot = ?',
            )
            .bind(familyId, date, slot),
          ...dishes.map((d, i) =>
            db
              .prepare(
                `INSERT INTO kondate_meal_entries
                   (family_id, date, slot, position, recipe_id, free_text, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
              )
              .bind(familyId, date, slot, i, d.recipeId, d.freeText, now),
          ),
        ]
      }),
    ]
    try {
      await db.batch(statements)
    } catch (e) {
      if (String(e).includes('NOT NULL')) {
        return apiError(
          c,
          409,
          'conflict',
          'ほかの端末で献立・NG 食材・レシピが変わりました。読み直してから、もう一度入れてください',
        )
      }
      throw e
    }
    return c.json({ previous })
  },
)
