import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import { z } from 'zod'

import { NgSeveritySchema } from '@/kondate/api/schema'
import { seedRecipes } from '@/kondate/lib/seedRecipes'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { bumpVersion, loadNgFoods, loadSettings } from './repo'

/*
 * 家族のこんだての設定（K-3。docs/plans/kondate-merge.md の 4.2・4.7・4.10・4.13）。
 * - 家族構成（名前・大人／子ども・色）はおうちの members をそのまま使う。こんだてで変えるのは子どもの年齢だけ
 *   （おうちの members の行は ID を保ったまま、age の列だけを書く。全削除・作り直しはしない）
 * - NG 食材は、項目ごとに足す・変える・消す（全削除しない）
 * - 保存は、画面が読んだ版（version）が今の版と同じときだけ。違えば 409（ほかの端末で変わった）
 * - 初回設定の完了（onboard）で、見本のレシピを家族ごとに1回だけ入れる。読み取りでは入れない
 * - 変えられるのは大人（管理者を含む）だけ。子どもは読むだけ
 */
export const household = new Hono<AppEnv>()

const apiError = (c: Context, status: 400 | 403 | 409, code: string, message: string) =>
  c.json({ error: { code, message } }, status)

type MemberRow = {
  id: string
  name: string
  role: 'admin' | 'adult' | 'child'
  age: number | null
  color: string
}

export async function loadHouseholdView(
  db: D1Database,
  familyId: string,
  purpose: 'display' | 'ai' = 'ai',
) {
  // 同じ秒に登録された家族は画面では /family と同じ登録順。AI に渡す年齢の並びは維持する。
  const tieBreaker = purpose === 'display' ? 'rowid' : 'id'
  const [s, ngFoods, members, budget] = await Promise.all([
    loadSettings(db, familyId),
    loadNgFoods(db, familyId),
    db
      .prepare(
        `SELECT id, display_name AS name, role, age, color FROM members
          WHERE family_id = ? AND deleted_at IS NULL ORDER BY created_at, ${tieBreaker}`,
      )
      .bind(familyId)
      .all<MemberRow>(),
    db
      .prepare(
        'SELECT budget, onboarded_at AS onboardedAt FROM kondate_settings WHERE family_id = ?',
      )
      .bind(familyId)
      .first<{ budget: 'save' | 'normal' | 'treat'; onboardedAt: number | null }>(),
  ])
  return {
    members: members.results.map((m) => ({
      id: m.id,
      name: m.name,
      kind: m.role === 'child' ? ('child' as const) : ('adult' as const),
      age: m.role === 'child' ? m.age : null,
      color: m.color,
    })),
    ngFoods,
    noNgFoodsConfirmed: Boolean(s?.ngConfirmedAt),
    budget: budget?.budget ?? 'normal',
    onboarded: Boolean(budget?.onboardedAt),
    version: s?.version ?? 0,
    memberCount: members.results.length,
  }
}

household.get('/household', async (c) =>
  c.json(await loadHouseholdView(c.env.DB, c.get('me').familyId, 'display')),
)

const SaveSchema = z.object({
  version: z.number().int(),
  budget: z.enum(['save', 'normal', 'treat']),
  noNgFoodsConfirmed: z.boolean(),
  ngFoods: z
    .array(
      z.object({
        id: z.string().max(100),
        name: z.string().trim().min(1).max(20),
        severity: NgSeveritySchema,
      }),
    )
    .max(100),
  /** 子どもの年齢（おうちの members の ID → 0〜17 か未登録） */
  ages: z.record(z.string().max(100), z.number().int().min(0).max(17).nullable()),
  /** 初回設定の完了 */
  onboard: z.boolean().optional(),
})

household.put(
  '/household',
  zValidator('json', SaveSchema, (r, c) => {
    if (!r.success) return apiError(c, 400, 'bad_request', '送った内容が正しくありません')
  }),
  async (c) => {
    const me = c.get('me')
    if (me.role === 'child') {
      return apiError(c, 403, 'forbidden', 'こんだての設定を変えられるのは大人だけです')
    }
    const db = c.env.DB
    const familyId = me.familyId
    const input = c.req.valid('json')
    if (input.ngFoods.length === 0 && !input.noNgFoodsConfirmed) {
      return apiError(
        c,
        400,
        'bad_request',
        '食べられないものを登録するか、「ありません」にチェックしてください',
      )
    }
    const s = await loadSettings(db, familyId)
    if (!s) return apiError(c, 403, 'kondate_closed', 'こんだては、まだこの家族では使えません')
    if (s.version !== input.version) {
      return apiError(c, 409, 'conflict', 'ほかの端末で設定が変わりました。読み直してください')
    }
    const now = nowSec()
    const existing = new Map((await loadNgFoods(db, familyId)).map((n) => [n.id, n]))
    const children = new Set(
      (
        await db
          .prepare(
            "SELECT id FROM members WHERE family_id = ? AND role = 'child' AND deleted_at IS NULL",
          )
          .bind(familyId)
          .all<{ id: string }>()
      ).results.map((m) => m.id),
    )
    const keep = new Set(input.ngFoods.map((n) => n.id).filter((id) => existing.has(id)))
    const flags = await db
      .prepare(
        'SELECT onboarded_at AS onboardedAt, recipes_seeded_at AS seededAt FROM kondate_settings WHERE family_id = ?',
      )
      .bind(familyId)
      .first<{ onboardedAt: number | null; seededAt: number | null }>()
    const seed = Boolean(input.onboard) && !flags?.seededAt

    const statements = [
      // 読んだ版が保存の時にも同じかを、同じ取引の中で確かめる（違えば NOT NULL の違反で全体を取り消す）
      db
        .prepare(
          `INSERT INTO kondate_counters (family_id, k, v)
           SELECT ?, 'settings_guard', NULL
            WHERE NOT EXISTS (SELECT 1 FROM kondate_settings WHERE family_id = ? AND version = ?)`,
        )
        .bind(familyId, familyId, input.version),
      db
        .prepare(
          `UPDATE kondate_settings
              SET budget = ?, ng_confirmed_at = ?, onboarded_at = COALESCE(onboarded_at, ?),
                  recipes_seeded_at = COALESCE(recipes_seeded_at, ?), updated_at = ?
            WHERE family_id = ?`,
        )
        .bind(
          input.budget,
          input.ngFoods.length === 0 && input.noNgFoodsConfirmed ? now : null,
          input.onboard ? now : null,
          seed ? now : null,
          now,
          familyId,
        ),
      // NG 食材：消えた物だけ消し、残る物は書き換え、新しい物は足す
      ...[...existing.keys()]
        .filter((id) => !keep.has(id))
        .map((id) =>
          db
            .prepare('DELETE FROM kondate_ng_foods WHERE id = ? AND family_id = ?')
            .bind(id, familyId),
        ),
      ...input.ngFoods.map((n, i) =>
        keep.has(n.id)
          ? db
              .prepare(
                `UPDATE kondate_ng_foods SET name = ?, severity = ?, sort_order = ?, updated_at = ?
                  WHERE id = ? AND family_id = ?`,
              )
              .bind(n.name, n.severity, i, now, n.id, familyId)
          : db
              .prepare(
                `INSERT INTO kondate_ng_foods (id, family_id, name, severity, sort_order, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
              )
              .bind(`ng-${crypto.randomUUID()}`, familyId, n.name, n.severity, i, now, now),
      ),
      // 子どもの年齢だけを書く（おうちの members の ID と、ほかの列は変えない）
      ...Object.entries(input.ages)
        .filter(([id]) => children.has(id))
        .map(([id, age]) =>
          db
            .prepare('UPDATE members SET age = ?, updated_at = ? WHERE id = ? AND family_id = ?')
            .bind(age, now, id, familyId),
        ),
      // 見本のレシピ（初回設定の完了で1回だけ。ID は家族ごとに新しく作る）
      ...(seed
        ? seedRecipes.map((r, i) =>
            db
              .prepare(
                `INSERT INTO kondate_recipes (id, family_id, name, emoji, minutes, servings, tags, rating,
                   ingredients, steps, kids_note, imported, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
              )
              .bind(
                `r-${crypto.randomUUID()}`,
                familyId,
                r.name,
                r.emoji,
                r.minutes,
                r.servings,
                JSON.stringify(r.tags),
                r.rating,
                JSON.stringify(r.ingredients),
                JSON.stringify(r.steps ?? []),
                r.kidsNote ?? null,
                now - seedRecipes.length + i,
                now,
              ),
          )
        : []),
      bumpVersion(db, familyId, now),
    ]
    try {
      await db.batch(statements)
    } catch (e) {
      if (String(e).includes('NOT NULL')) {
        return apiError(c, 409, 'conflict', 'ほかの端末で設定が変わりました。読み直してください')
      }
      throw e
    }
    return c.json(await loadHouseholdView(db, familyId, 'display'))
  },
)
