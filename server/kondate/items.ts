import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import { z } from 'zod'

import { isValidJan } from '@/items/jan'
import type { ShoppingOp } from '@/kondate/api/schema'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { clearNeedsCheck } from './purchases'
import { loadRows, syncOps } from './shopping'

/*
 * 日用品の品目（段階5の 5-1。/api/kondate/items）。
 * 統合の決定 4-A：在庫は、こんだての「家にあるもの」（kondate_shopping_items の list='home'）を家族の唯一の物にし、広げる。
 * - 品目の名前・個数・売り場は「家にあるもの」の行（端末と同期する。サーバーから変えるときも同期の時刻と通し番号を進めて書く。
 *   作るときは JAN の確保と1つの batch で書くため直接 INSERT、変える・消すときは同期の仕組み〈syncOps〉）
 * - 日用品の詳細（個数か3段階か・段階・買い足す目安・保管場所・通販の URL）は kondate_item_details（同期しない。通信が要る）
 * - 一覧に出すのは、売り場が「日用品」の行と、詳細を持つ行
 * - 残り少なくなったら、買い物リスト（いつでも用）に1行だけ足す（未購入の行がすでにあれば足さない）
 * - 日用品は家族の共有の物（こんだてと同じ）。家族のだれでも見て変えられる
 */
export const items = new Hono<AppEnv>()

type C = Context<AppEnv>
const apiError = (c: Context, status: 400 | 404 | 409, code: string, message: string) =>
  c.json({ error: { code, message } }, status)
const notFound = (c: C) => apiError(c, 404, 'not_found', '見つかりません')
const conflict = (c: C) =>
  apiError(c, 409, 'conflict', 'ほかの人が先に変えました。読み直してから、もう一度してください')

function validJson<T extends z.ZodType>(schema: T) {
  return zValidator('json', schema, (r, c) => {
    if (!r.success) return apiError(c, 400, 'bad_request', '送った内容が正しくありません')
  })
}

export type ItemMode = 'count' | 'level'
export type ItemLevel = 'enough' | 'low' | 'out'

export type StockItem = {
  id: string
  name: string
  /** 個数（3段階のときは使わない） */
  quantity: number
  unit: string
  mode: ItemMode
  level: ItemLevel | null
  reorderPoint: number | null
  location: string | null
  shopUrl: string | null
  /** 詳細の版。詳細がまだ無い（こんだてで足した「家にあるもの」）ときは null */
  version: number | null
  /** 買い物リストに未購入の行がある */
  inList: boolean
  /** 残り少ない（買い物リストに足す条件） */
  low: boolean
  /** 購入の取消のときに在庫が変わっていた（「在庫を確かめてください」） */
  needsCheck: boolean
}

export type Purchase = {
  id: string
  quantity: number
  mode: ItemMode
  purchasedAt: number
  purchasedBy: string | null
  undoneAt: number | null
}

type Row = {
  id: string
  name: string
  quantity: number | null
  unit: string
  mode: ItemMode | null
  level: ItemLevel | null
  reorderPoint: number | null
  location: string | null
  shopUrl: string | null
  version: number | null
  inList: number
  needsCheck: number
}

/** 残り少ないか（SQL の LOW_SQL と同じ決まり） */
export function isLow(i: {
  mode: ItemMode
  quantity: number | null
  level: ItemLevel | null
  reorderPoint: number | null
}) {
  if (i.mode === 'level') return i.level === 'low' || i.level === 'out'
  return i.reorderPoint !== null && (i.quantity ?? 0) <= i.reorderPoint
}

const LOW_SQL = `((d.mode = 'count' AND d.reorder_point IS NOT NULL AND COALESCE(h.quantity, 0) <= d.reorder_point)
  OR (d.mode = 'level' AND d.level IN ('low', 'out')))`

const OPEN_SQL = `SELECT 1 FROM kondate_shopping_items b
  WHERE b.family_id = h.family_id AND b.stock_item_id = h.id AND b.list = 'buy'
    AND b.checked = 0 AND b.deleted_at_ms IS NULL`

const SELECT = `SELECT h.id, h.name, h.quantity, h.unit, d.mode, d.level, d.reorder_point AS reorderPoint,
    d.location, d.shop_url AS shopUrl, d.version, EXISTS (${OPEN_SQL}) AS inList,
    EXISTS (SELECT 1 FROM kondate_purchases p
             WHERE p.family_id = h.family_id AND p.item_id = h.id AND p.needs_check = 1) AS needsCheck
  FROM kondate_shopping_items h
  LEFT JOIN kondate_item_details d ON d.family_id = h.family_id AND d.item_id = h.id
  WHERE h.family_id = ? AND h.list = 'home' AND h.deleted_at_ms IS NULL
    AND (h.section = 'household' OR d.item_id IS NOT NULL)`

function toItem(r: Row): StockItem {
  const mode = r.mode ?? 'count'
  const item = {
    id: r.id,
    name: r.name,
    quantity: r.quantity ?? 0,
    unit: r.unit,
    mode,
    level: r.level,
    reorderPoint: r.reorderPoint,
    location: r.location,
    shopUrl: r.shopUrl,
    version: r.version,
    inList: Boolean(r.inList),
    needsCheck: Boolean(r.needsCheck),
  }
  return { ...item, low: isLow({ ...item, quantity: r.quantity }) }
}

async function loadItem(db: D1Database, familyId: string, id: string) {
  const r = await db.prepare(`${SELECT} AND h.id = ?`).bind(familyId, id).first<Row>()
  return r ? toItem(r) : null
}

/**
 * 残り少ない日用品を、買い物リスト（いつでも用）に1行ずつ足す。未購入の行がすでにあれば足さない。
 * 条件の確かめと追加を1つの文で行う（D1 は書き込みを1つずつ流すので、同時に呼ばれても2行にならない）
 */
export async function autoAddLow(db: D1Database, familyId: string, itemIds: string[]) {
  if (itemIds.length === 0) return
  await db.batch([
    db
      .prepare("INSERT OR IGNORE INTO kondate_counters (family_id, k, v) VALUES (?, 'shop', 0)")
      .bind(familyId),
    ...autoAddStatements(db, familyId, itemIds),
  ])
}

/** 自動の追加の文（通し番号を進める文と、条件つきの追加の文）。品目の作成の batch にも入れる */
function autoAddStatements(db: D1Database, familyId: string, itemIds: string[]) {
  const now = Date.now()
  const seq = `(SELECT v FROM kondate_counters WHERE family_id = ? AND k = 'shop')`
  return itemIds.flatMap((id) => [
    db
      .prepare("UPDATE kondate_counters SET v = v + 1 WHERE family_id = ? AND k = 'shop'")
      .bind(familyId),
    db
      .prepare(
        `INSERT INTO kondate_shopping_items
           (family_id, id, list, name, quantity, unit, section, for_recipes, manual, checked,
            checked_by_member_id, checked_at_ms, created_at_ms, check_clock_ms, fields_clock_ms,
            deleted_at_ms, seq, stock_item_id)
         SELECT h.family_id, ?, 'buy', h.name, 1, h.unit, h.section, '[]', 1, 0,
                NULL, NULL, ?, ?, ?, NULL, ${seq}, h.id
           FROM kondate_shopping_items h
           JOIN kondate_item_details d ON d.family_id = h.family_id AND d.item_id = h.id
          WHERE h.family_id = ? AND h.id = ? AND h.list = 'home' AND h.deleted_at_ms IS NULL
            AND ${LOW_SQL} AND NOT EXISTS (${OPEN_SQL})`,
      )
      .bind(crypto.randomUUID(), now, now, now, familyId, familyId, id),
  ])
}

/** サーバーから「家にあるもの」の行を変える（端末と同じ同期の仕組みで書く） */
function op(itemId: string, kind: ShoppingOp['kind'], payload: Record<string, unknown>) {
  return { opId: crypto.randomUUID(), itemId, kind, payload, createdAt: Date.now() }
}

items.get('/items', async (c) => {
  const { results } = await c.env.DB.prepare(`${SELECT} ORDER BY h.name`)
    .bind(c.get('me').familyId)
    .all<Row>()
  return c.json({ items: results.map(toItem) })
})

items.get('/items/:id', async (c) => {
  const { familyId } = c.get('me')
  const item = await loadItem(c.env.DB, familyId, c.req.param('id'))
  if (!item) return notFound(c)
  // 購入の履歴（新しい順に30件。店舗・価格は持たない）
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.quantity, p.mode, p.purchased_at AS purchasedAt, m.display_name AS purchasedBy,
            p.undone_at AS undoneAt
       FROM kondate_purchases p LEFT JOIN members m ON m.id = p.purchased_by_member_id AND m.family_id = p.family_id
      WHERE p.family_id = ? AND p.item_id = ? ORDER BY p.purchased_at DESC LIMIT 30`,
  )
    .bind(familyId, item.id)
    .all<Purchase>()
  const barcodes = await c.env.DB.prepare(
    'SELECT jan FROM kondate_item_barcodes WHERE family_id = ? AND item_id = ? ORDER BY created_at',
  )
    .bind(familyId, item.id)
    .all<{ jan: string }>()
  return c.json({ item, purchases: results, barcodes: barcodes.results.map((b) => b.jan) })
})

/*
 * バーコード（5-3）。1つの JAN は家族の中で1つの日用品。読み取りは品目を開く・紐づけるだけで、在庫は変えない
 */
const Jan = z.string().refine(isValidJan, 'バーコードの数字を確かめてください')

/** その JAN が紐づいている、今もある日用品 */
async function linkedItem(db: D1Database, familyId: string, jan: string) {
  const r = await db
    .prepare('SELECT item_id AS itemId FROM kondate_item_barcodes WHERE family_id = ? AND jan = ?')
    .bind(familyId, jan)
    .first<{ itemId: string }>()
  return r ? loadItem(db, familyId, r.itemId) : null
}

/**
 * JAN を品目に紐づける文。確かめと書き込みを1つの文で行う（同時に別の品目へ紐づけても、先の紐づけを上書きしない）。
 * 既存の紐づけ先が同じ品目か、消えた品目のときだけ付け替える
 */
function upsertBarcode(db: D1Database, familyId: string, jan: string, itemId: string) {
  return db
    .prepare(
      `INSERT INTO kondate_item_barcodes (family_id, jan, item_id, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (family_id, jan) DO UPDATE
         SET item_id = excluded.item_id, created_at = excluded.created_at
       WHERE kondate_item_barcodes.item_id = excluded.item_id
          OR NOT EXISTS (
            SELECT 1 FROM kondate_shopping_items h
              LEFT JOIN kondate_item_details d ON d.family_id = h.family_id AND d.item_id = h.id
             WHERE h.family_id = kondate_item_barcodes.family_id AND h.id = kondate_item_barcodes.item_id
               AND h.list = 'home' AND h.deleted_at_ms IS NULL
               AND (h.section = 'household' OR d.item_id IS NOT NULL))`,
    )
    .bind(familyId, jan, itemId, nowSec())
}

async function barcodeTaken(c: C, familyId: string, jan: string) {
  const other = await linkedItem(c.env.DB, familyId, jan)
  return apiError(
    c,
    409,
    'barcode_taken',
    other
      ? `このバーコードは「${other.name}」に紐づいています`
      : 'このバーコードは、ほかの日用品に紐づいています',
  )
}

/** 紐づける。ほかの今もある日用品に紐づいていれば断る（消えた品目の紐づけは付け替える） */
async function link(c: C, familyId: string, itemId: string, jan: string) {
  const res = await upsertBarcode(c.env.DB, familyId, jan, itemId).run()
  return res.meta.changes === 0 ? barcodeTaken(c, familyId, jan) : null
}

items.get('/items/barcode/:jan', async (c) => {
  const jan = c.req.param('jan')
  if (!isValidJan(jan)) return apiError(c, 400, 'bad_request', 'バーコードの数字を確かめてください')
  const item = await linkedItem(c.env.DB, c.get('me').familyId, jan)
  if (!item) return apiError(c, 404, 'unknown_barcode', 'まだ登録されていない商品です')
  return c.json({ item })
})

items.post('/items/:id/barcodes', validJson(z.object({ jan: Jan })), async (c) => {
  const { familyId } = c.get('me')
  const id = c.req.param('id')
  if (!(await loadItem(c.env.DB, familyId, id))) return notFound(c)
  const refused = await link(c, familyId, id, c.req.valid('json').jan)
  if (refused) return refused
  return c.json({ ok: true })
})

items.delete('/items/:id/barcodes/:jan', async (c) => {
  await c.env.DB.prepare(
    'DELETE FROM kondate_item_barcodes WHERE family_id = ? AND item_id = ? AND jan = ?',
  )
    .bind(c.get('me').familyId, c.req.param('id'), c.req.param('jan'))
    .run()
  return c.json({ ok: true })
})

/** 「在庫を確かめてください」を、確かめたとして消す */
items.post('/items/:id/confirm', async (c) => {
  const db = c.env.DB
  const { familyId } = c.get('me')
  const id = c.req.param('id')
  if (!(await loadItem(db, familyId, id))) return notFound(c)
  await clearNeedsCheck(db, familyId, id)
  return c.json({ item: await loadItem(db, familyId, id) })
})

const Name = z.string().trim().min(1).max(60)
const Count = z.number().int().min(0).max(9999)
const Level = z.enum(['enough', 'low', 'out'])
const Text = z.string().trim().max(60).nullable()
const Url = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https?:\/\//.test(v), 'URL は http か https で始めてください')
  .nullable()
const empty = (v: string | null | undefined) => (v ? v : null)

items.post(
  '/items',
  validJson(
    z.object({
      name: Name,
      mode: z.enum(['count', 'level']),
      quantity: Count.optional(),
      level: Level.optional(),
      reorderPoint: Count.nullable().optional(),
      location: Text.optional(),
      shopUrl: Url.optional(),
      /** バーコードから作るとき（5-3） */
      jan: Jan.optional(),
    }),
  ),
  async (c) => {
    const db = c.env.DB
    const { familyId } = c.get('me')
    const b = c.req.valid('json')
    const id = crypto.randomUUID()
    // 品目（家にあるものの行と詳細）と JAN の確保を、1つの batch（1つのトランザクション）で書く。
    // JAN があるときは、確保できたときだけ品目を作る（行の作成をその確保に条件づける）。
    // 途中で別の要求が割り込めないので、競合に負けても品目・在庫・詳細は1つも残らない
    const now = Date.now()
    const gate = b.jan
      ? 'EXISTS (SELECT 1 FROM kondate_item_barcodes WHERE family_id = ? AND jan = ? AND item_id = ?)'
      : '1 = 1'
    const gateArgs = b.jan ? [familyId, b.jan, id] : []
    // 家にあるものの行の INSERT の位置（0:数の行、1:JAN〈あるとき〉、次:数を進める、次:行）
    const rowIndex = b.jan ? 3 : 2
    const results = await db.batch([
      db
        .prepare("INSERT OR IGNORE INTO kondate_counters (family_id, k, v) VALUES (?, 'shop', 0)")
        .bind(familyId),
      ...(b.jan ? [upsertBarcode(db, familyId, b.jan, id)] : []),
      db
        .prepare(
          `UPDATE kondate_counters SET v = v + 1 WHERE family_id = ? AND k = 'shop' AND ${gate}`,
        )
        .bind(familyId, ...gateArgs),
      db
        .prepare(
          `INSERT INTO kondate_shopping_items
             (family_id, id, list, name, quantity, unit, section, for_recipes, manual, checked,
              checked_by_member_id, checked_at_ms, created_at_ms, check_clock_ms, fields_clock_ms,
              deleted_at_ms, seq)
           SELECT ?, ?, 'home', ?, ?, '個', 'household', '[]', 1, 0, NULL, NULL, ?, ?, ?, NULL,
                  (SELECT v FROM kondate_counters WHERE family_id = ? AND k = 'shop')
            WHERE ${gate}`,
        )
        .bind(
          familyId,
          id,
          b.name,
          b.mode === 'count' ? (b.quantity ?? 0) : null,
          now,
          now,
          now,
          familyId,
          ...gateArgs,
        ),
      db
        .prepare(
          `INSERT INTO kondate_item_details
             (family_id, item_id, mode, level, reorder_point, location, shop_url, version, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, 1, ?
            WHERE ${gate}`,
        )
        .bind(
          familyId,
          id,
          b.mode,
          b.mode === 'level' ? (b.level ?? 'enough') : null,
          b.mode === 'count' ? (b.reorderPoint ?? null) : null,
          empty(b.location),
          empty(b.shopUrl),
          nowSec(),
          ...gateArgs,
        ),
      // 残り少なければ買い物リストにも足す（作成と同じトランザクション。作れなかったときは元の行が無いので何も足さない）
      ...autoAddStatements(db, familyId, [id]),
    ])
    const created = results[rowIndex]?.meta.changes
    if (!created) return barcodeTaken(c, familyId, b.jan ?? '')
    return c.json({ item: await loadItem(db, familyId, id) }, 201)
  },
)

/** 名前と詳細を変える。version は読んだ時の版（詳細がまだ無い品目は null） */
items.patch(
  '/items/:id',
  validJson(
    z.object({
      version: z.number().int().nullable(),
      name: Name.optional(),
      mode: z.enum(['count', 'level']).optional(),
      level: Level.optional(),
      reorderPoint: Count.nullable().optional(),
      location: Text.optional(),
      shopUrl: Url.optional(),
    }),
  ),
  async (c) => {
    const db = c.env.DB
    const { familyId } = c.get('me')
    const id = c.req.param('id')
    const b = c.req.valid('json')
    const cur = await loadItem(db, familyId, id)
    if (!cur) return notFound(c)
    if (cur.version !== b.version) return conflict(c)

    const mode = b.mode ?? cur.mode
    const next = {
      mode,
      level: mode === 'level' ? (b.level ?? cur.level ?? 'enough') : null,
      reorderPoint:
        mode === 'count'
          ? b.reorderPoint !== undefined
            ? b.reorderPoint
            : cur.reorderPoint
          : null,
      location: b.location !== undefined ? empty(b.location) : cur.location,
      shopUrl: b.shopUrl !== undefined ? empty(b.shopUrl) : cur.shopUrl,
    }
    const vals = [next.mode, next.level, next.reorderPoint, next.location, next.shopUrl, nowSec()]
    const res =
      b.version === null
        ? await db
            .prepare(
              `INSERT INTO kondate_item_details
                 (mode, level, reorder_point, location, shop_url, updated_at, version, family_id, item_id)
               VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT (family_id, item_id) DO NOTHING`,
            )
            .bind(...vals, familyId, id)
            .run()
        : await db
            .prepare(
              `UPDATE kondate_item_details
                  SET mode = ?, level = ?, reorder_point = ?, location = ?, shop_url = ?, updated_at = ?,
                      version = version + 1
                WHERE family_id = ? AND item_id = ? AND version = ?`,
            )
            .bind(...vals, familyId, id, b.version)
            .run()
    if (!res.meta.changes) return conflict(c)
    if (b.level !== undefined) await clearNeedsCheck(db, familyId, id)
    if (b.name !== undefined && b.name !== cur.name) {
      await syncOps(db, familyId, [op(id, 'update', { name: b.name })])
    }
    // 3段階から個数に変えたときは、個数を 0 からにせず、今の個数のまま（家にあるものの数）
    await autoAddLow(db, familyId, [id])
    return c.json({ item: await loadItem(db, familyId, id) })
  },
)

/** 個数を増やす・減らす（家にあるものの＋−と同じ）。0 より下にしない */
items.post(
  '/items/:id/count',
  validJson(z.object({ delta: z.number().int().min(-99).max(99) })),
  async (c) => {
    const db = c.env.DB
    const { familyId } = c.get('me')
    const id = c.req.param('id')
    const cur = await loadItem(db, familyId, id)
    if (!cur) return notFound(c)
    const { delta } = c.req.valid('json')
    // 読んだ個数に絶対値を書くと、同時の増減が失われる。増減は SQL の中で最新の値に対して行い、
    // 端末の同期の時計（fields_clock_ms）と並びの番号（seq）も同じ文の組で進める
    const now = Date.now()
    await db.batch([
      db
        .prepare("INSERT OR IGNORE INTO kondate_counters (family_id, k, v) VALUES (?, 'shop', 0)")
        .bind(familyId),
      db
        .prepare("UPDATE kondate_counters SET v = v + 1 WHERE family_id = ? AND k = 'shop'")
        .bind(familyId),
      db
        .prepare(
          `UPDATE kondate_shopping_items
              SET quantity = MIN(9999, MAX(0, COALESCE(quantity, 0) + ?)),
                  fields_clock_ms = MAX(?, fields_clock_ms + 1),
                  seq = (SELECT v FROM kondate_counters WHERE family_id = ? AND k = 'shop')
            WHERE family_id = ? AND id = ? AND list = 'home' AND deleted_at_ms IS NULL`,
        )
        .bind(delta, now, familyId, familyId, id),
    ])
    await clearNeedsCheck(db, familyId, id)
    await autoAddLow(db, familyId, [id])
    return c.json({ item: await loadItem(db, familyId, id) })
  },
)

items.delete('/items/:id', async (c) => {
  const db = c.env.DB
  const { familyId } = c.get('me')
  const id = c.req.param('id')
  const rows = await loadRows(db, familyId, [id])
  const row = rows.get(id)
  if (row?.list !== 'home' || row.deletedAt !== null) return notFound(c)
  await syncOps(db, familyId, [op(id, 'delete', {})])
  await db
    .prepare('DELETE FROM kondate_item_details WHERE family_id = ? AND item_id = ?')
    .bind(familyId, id)
    .run()
  return c.json({ ok: true })
})
