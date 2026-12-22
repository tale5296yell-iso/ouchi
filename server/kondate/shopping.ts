import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import { z } from 'zod'

import {
  type AisleId,
  type SectionId,
  type ShoppingOp,
  ShoppingSectionIdSchema,
} from '@/kondate/api/schema'
import { applyShoppingOp, type SyncedShoppingItem } from '@/kondate/lib/shoppingMerge'
import type { AppEnv } from '../env'
import { autoAddLow } from './items'
import { reconcilePurchases } from './purchases'

/*
 * 買い物リストの同期（K-3。旧 kondate-ui の server/routes/shopping.ts。kondate-merge.md の 4.7・4.8・4.11・4.13）。
 * - POST /shopping/ops：端末の送信待ちを受け取り、品目ごとに新しい方を残す。触った品目の今の行を返す
 * - GET /shopping/changes?since=：seq（家族ごとの通し番号）が since より大きい品目（消した印も含む）
 * おうちで足した守り：
 * - 送信待ちには、作った時の所属（memberId・familyId）が付く。今のログインの所属と違えば、読まず書かず断る
 *   （rejectedOpIds。端末は捨てる）。宛先の家族はサーバーが決める
 * - チェックした人は、認証済みの本人（おうちの members の ID）。端末の値は使わない
 * - 保存は、読んだ行の時刻を条件にした条件付きの書き込み。ほかの書き込みと競合したら読み直して当て直す
 * - 在庫を自動で増やさない（4.11。段階5で）。日用品の個数が減って残り少なくなったら、買い物リストに足す（5-1）
 */
export const shopping = new Hono<AppEnv>()

const apiError = (c: Context, status: 400, code: string, message: string) =>
  c.json({ error: { code, message } }, status)

const PAGE = 500
const MAX_RETRY = 3

/** 端末から届く変更1件。payload は中身を確かめてから使う */
const OpSchema = z.object({
  opId: z.string().min(1).max(100),
  itemId: z.string().min(1).max(200),
  kind: z.enum(['check', 'uncheck', 'add', 'update', 'delete']),
  payload: z
    .object({
      list: z.enum(['buy', 'home', 'next']).optional(),
      name: z.string().max(60).optional(),
      quantity: z.number().finite().nullable().optional(),
      unit: z.string().max(20).optional(),
      section: ShoppingSectionIdSchema.optional(),
      inheritSection: z.boolean().optional(),
      forRecipes: z.array(z.string().max(100)).max(20).optional(),
      manual: z.boolean().optional(),
      checked: z.boolean().optional(),
      checkedAt: z.number().nullable().optional(),
      createdAt: z.number().optional(),
    })
    .passthrough(),
  createdAt: z.number(),
  /** 送信待ちを作った時の所属（4.13） */
  scope: z.object({ memberId: z.string(), familyId: z.string() }).optional(),
})

type Row = {
  id: string
  list: SyncedShoppingItem['list']
  name: string
  quantity: number | null
  unit: string
  section: SyncedShoppingItem['section']
  forRecipes: string
  manual: number
  checked: number
  checkedBy: string | null
  checkedAt: number | null
  createdAt: number
  checkClock: number
  fieldsClock: number
  deletedAt: number | null
  seq: number
}

export type ShoppingRow = SyncedShoppingItem & { seq: number }

// 更新前の端末では未知の売り場の品が消えるため、旧版に返すときだけ従来の値に寄せる。
const legacy: Record<AisleId, SectionId> = {
  vegetables: 'produce',
  meatFish: 'meat',
  chilled: 'dairy',
  bakery: 'bread',
  freezer: 'frozen',
  staples: 'bread',
  groceries: 'seasoning',
  snacks: 'pantry',
  drinks: 'pantry',
  supplies: 'household',
  care: 'household',
}
function compatible(row: ShoppingRow, modern: boolean) {
  if (modern || !Object.hasOwn(legacy, row.section)) return row
  return { ...row, section: legacy[row.section as AisleId] }
}

const COLUMNS = `id, list, name, quantity, unit, section, for_recipes AS forRecipes, manual, checked,
  checked_by_member_id AS checkedBy, checked_at_ms AS checkedAt, created_at_ms AS createdAt,
  check_clock_ms AS checkClock, fields_clock_ms AS fieldsClock, deleted_at_ms AS deletedAt, seq`

function toItem(r: Row): ShoppingRow {
  let forRecipes: string[] = []
  try {
    const v = JSON.parse(r.forRecipes) as unknown
    if (Array.isArray(v)) forRecipes = v.filter((x): x is string => typeof x === 'string')
  } catch {
    // 壊れた値は空として扱う
  }
  return {
    ...r,
    forRecipes,
    manual: Boolean(r.manual),
    checked: Boolean(r.checked),
  }
}

export async function loadRows(db: D1Database, familyId: string, ids: string[]) {
  const out = new Map<string, ShoppingRow>()
  // D1 は1文の値が100個までなので分ける
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90)
    const { results } = await db
      .prepare(
        `SELECT ${COLUMNS} FROM kondate_shopping_items
          WHERE family_id = ? AND id IN (${part.map(() => '?').join(',')})`,
      )
      .bind(familyId, ...part)
      .all<Row>()
    for (const r of results) out.set(r.id, toItem(r))
  }
  return out
}

function values(item: SyncedShoppingItem) {
  return [
    item.list,
    item.name,
    item.quantity,
    item.unit,
    item.section,
    JSON.stringify(item.forRecipes),
    item.manual ? 1 : 0,
    item.checked ? 1 : 0,
    item.checkedBy,
    item.checkedAt,
    item.createdAt,
    item.checkClock,
    item.fieldsClock,
    item.deletedAt,
  ]
}

/** 変更を当てた結果を、読んだ行の時刻を条件にして書く。書けなかった品目の ID を返す */
async function write(
  db: D1Database,
  familyId: string,
  changed: Map<string, SyncedShoppingItem>,
  before: Map<string, ShoppingRow>,
  sources: Map<string, string>,
): Promise<string[]> {
  const items = [...changed.values()]
  if (items.length === 0) return []
  const seq = `(SELECT v FROM kondate_counters WHERE family_id = ? AND k = 'shop')`
  const statements = [
    db
      .prepare("INSERT OR IGNORE INTO kondate_counters (family_id, k, v) VALUES (?, 'shop', 0)")
      .bind(familyId),
    ...items.flatMap((item) => {
      const old = before.get(item.id)
      // 毎週登録への切替中に家族が売り場を変えたら、移行先も競合として再計算する。
      // 元の削除と移行先の追加の順序は不定なので、削除時刻ではなく売り場を照合する。
      const source = sources.get(item.id)
      const guard = source
        ? '(SELECT section FROM kondate_shopping_items WHERE family_id = ? AND id = ?) IS ?'
        : '1'
      const guardArgs = source ? [familyId, source, before.get(source)?.section ?? null] : []
      const bump = db
        .prepare("UPDATE kondate_counters SET v = v + 1 WHERE family_id = ? AND k = 'shop'")
        .bind(familyId)
      const upsert = old
        ? db
            .prepare(
              `UPDATE kondate_shopping_items
                  SET list = ?, name = ?, quantity = ?, unit = ?, section = ?, for_recipes = ?,
                      manual = ?, checked = ?, checked_by_member_id = ?, checked_at_ms = ?,
                      created_at_ms = ?, check_clock_ms = ?, fields_clock_ms = ?, deleted_at_ms = ?,
                      seq = ${seq}
                WHERE family_id = ? AND id = ? AND check_clock_ms = ? AND fields_clock_ms = ?
                  AND deleted_at_ms IS ? AND ${guard}`,
            )
            .bind(
              ...values(item),
              familyId,
              familyId,
              item.id,
              old.checkClock,
              old.fieldsClock,
              old.deletedAt,
              ...guardArgs,
            )
        : db
            .prepare(
              `INSERT INTO kondate_shopping_items
                 (list, name, quantity, unit, section, for_recipes, manual, checked,
                  checked_by_member_id, checked_at_ms, created_at_ms, check_clock_ms, fields_clock_ms,
                  deleted_at_ms, seq, family_id, id)
               SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${seq}, ?, ? WHERE ${guard}
               ON CONFLICT (family_id, id) DO NOTHING`,
            )
            .bind(...values(item), familyId, familyId, item.id, ...guardArgs)
      return [bump, upsert]
    }),
  ]
  const results = await db.batch(statements)
  // 0 番は数の行。品目ごとに [数を進める, 書く] の2文
  return items.filter((_, i) => !results[2 + i * 2]?.meta.changes).map((item) => item.id)
}

/**
 * 変更を品目ごとに当てて書く（端末の送信待ちと、サーバーの日用品の操作の両方が使う）。
 * ほかの書き込みと競合した品目だけ、読み直して当て直す。触った品目の今の行を返す
 */
export async function syncOps(db: D1Database, familyId: string, sorted: ShoppingOp[]) {
  const ids = [...new Set(sorted.map((o) => o.itemId))]
  // 「毎週入れる」の切り替えは同時刻・同じ末尾の登録の削除と追加が対になる。
  // 操作の並びや競合で再試行する行にかかわらず、切り替え元の売り場を使う。
  const movedFrom = new Map<string, string>()
  for (const op of sorted) {
    if (op.kind !== 'delete') continue
    const match = /^next\|([mw])\|([^|]+)$/.exec(op.itemId)
    if (match) {
      const target = `next|${match[1] === 'm' ? 'w' : 'm'}|${match[2]}`
      movedFrom.set(`${op.createdAt}:${target}`, op.itemId)
    }
  }
  let pending = ids
  for (let attempt = 0; attempt < MAX_RETRY && pending.length > 0; attempt++) {
    const current = await loadRows(db, familyId, movedFrom.size ? ids : pending)
    const now = Date.now()
    const changed = new Map<string, SyncedShoppingItem>()
    const sources = new Map<string, string>()
    for (const op of sorted.filter((o) => pending.includes(o.itemId))) {
      const prev = changed.get(op.itemId) ?? current.get(op.itemId) ?? null
      const next = applyShoppingOp(prev, op, now)
      if (next && next !== prev) {
        // 旧版は未操作でも古い売り場を送り返す。11分類での手選択を優先する。
        // 新版同士で毎週の登録を切り替えるときも、未操作なら同期済みの値を使う。
        const sourceId =
          op.kind === 'add' && next.list === 'next' && (!prev || prev.deletedAt !== null)
            ? movedFrom.get(`${op.createdAt}:${op.itemId}`)
            : undefined
        if (
          sourceId &&
          (op.payload.inheritSection === true || !Object.hasOwn(legacy, next.section))
        ) {
          sources.set(op.itemId, sourceId)
        }
        const original = sourceId ? (changed.get(sourceId) ?? current.get(sourceId)) : prev
        if (
          original &&
          ((sourceId && op.payload.inheritSection === true) ||
            (Object.hasOwn(legacy, original.section) && !Object.hasOwn(legacy, next.section)))
        ) {
          next.section = original.section
        }
        // 在庫は従来の分類のみを扱う。新しい買い物の値を受け取っても在庫一覧から消さない。
        if (next.list === 'home' && Object.hasOwn(legacy, next.section)) {
          next.section = legacy[next.section as AisleId]
        }
        changed.set(op.itemId, next)
      }
    }
    pending = await write(db, familyId, changed, current, sources)
  }
  return loadRows(db, familyId, ids)
}

shopping.post(
  '/shopping/ops',
  zValidator('json', z.object({ ops: z.array(OpSchema).max(500) }), (r, c) => {
    if (!r.success) return apiError(c, 400, 'bad_request', '送った内容が正しくありません')
  }),
  async (c) => {
    const db = c.env.DB
    const me = c.get('me')
    const { ops } = c.req.valid('json')

    // 作った時の所属が今のログインと違う送信待ちは、読まず書かず断る（別の所属では再送しない）
    const own = ops.filter(
      (o) => o.scope?.memberId === me.memberId && o.scope.familyId === me.familyId,
    )
    const rejectedOpIds = ops.filter((o) => !own.includes(o)).map((o) => o.opId)

    // チェックした人は、認証済みの本人にする（端末の値は使わない）
    const sorted: ShoppingOp[] = [...own]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((o) => ({
        ...o,
        payload: {
          ...o.payload,
          checkedBy:
            o.kind === 'check' || (o.kind === 'add' && o.payload.checked) ? me.memberId : null,
        },
      }))
    const modern = c.req.query('aisles') === '11'
    const after = await syncOps(db, me.familyId, sorted)
    // 自動で足した日用品の行のチェックを、在庫に反映する・取り消す（5-2）
    const touched = await reconcilePurchases(db, me.familyId, [...after.keys()])
    // 個数を減らした日用品は、残り少なければ買い物リストへ（5-1）
    await autoAddLow(db, me.familyId, [
      ...new Set([
        ...[...after.values()].filter((r) => r.list === 'home').map((r) => r.id),
        ...touched,
      ]),
    ])
    return c.json({
      acceptedOpIds: own.map((o) => o.opId),
      rejectedOpIds,
      items: [...after.values()].map((row) => compatible(row, modern)),
    })
  },
)

shopping.get(
  '/shopping/changes',
  zValidator('query', z.object({ since: z.coerce.number().int().min(0) }), (r, c) => {
    if (!r.success) return apiError(c, 400, 'bad_request', '送った内容が正しくありません')
  }),
  async (c) => {
    const { since } = c.req.valid('query')
    const { results } = await c.env.DB.prepare(
      `SELECT ${COLUMNS} FROM kondate_shopping_items
        WHERE family_id = ? AND seq > ? ORDER BY seq LIMIT ?`,
    )
      .bind(c.get('me').familyId, since, PAGE)
      .all<Row>()
    const modern = c.req.query('aisles') === '11'
    const items = results.map((r) => compatible(toItem(r), modern))
    const cursor = items.length > 0 ? (items[items.length - 1]?.seq ?? since) : since
    return c.json({ items, cursor, more: items.length === PAGE })
  },
)
