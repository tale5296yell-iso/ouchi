import { nowSec } from '../lib/crypto'

/*
 * 日用品の購入の反映（段階5の 5-2。architecture.md 3.8・kondate-merge.md 4.11・決定 10-A）。
 * 買い物の同期で書いた後に、自動で足した買い物の行（stock_item_id あり）の「今の状態」を見て合わせる。
 * - チェックが付いていて、有効な購入が無い → 在庫に1回だけ反映し、購入を1行足す
 * - チェックが外れていて、有効な購入が10分以内 → 取り消す（在庫を戻す）。
 *   その間に在庫が変わっていたら戻さず、手動の確認（needs_check）にする。購入した数を一律に引かない
 * どの端末のどの順の操作でも、チェックの最後の状態（時刻の新しい方）だけで決まるので、
 * 取消の後に届いた古いチェックは同期の段階で負け、再び足されない。
 * 二重の反映は、有効な購入の部分 UNIQUE と、在庫の更新を「この呼び出しで足した購入があるとき」に限ることで防ぐ
 * （同じ batch〈1つのトランザクション〉で書く）。
 */

export const UNDO_SEC = 600

type Target = {
  id: string
  itemId: string
  checked: number
  quantity: number | null
  by: string | null
  purchaseId: string | null
  purchasedAt: number | null
  deleted: number
}

const COUNTER = (db: D1Database, familyId: string) => [
  db
    .prepare("INSERT OR IGNORE INTO kondate_counters (family_id, k, v) VALUES (?, 'shop', 0)")
    .bind(familyId),
  db
    .prepare("UPDATE kondate_counters SET v = v + 1 WHERE family_id = ? AND k = 'shop'")
    .bind(familyId),
]
const SEQ = `(SELECT v FROM kondate_counters WHERE family_id = kondate_shopping_items.family_id AND k = 'shop')`

export async function reconcilePurchases(db: D1Database, familyId: string, ids: string[]) {
  if (ids.length === 0) return []
  const targets: Target[] = []
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90)
    const { results } = await db
      .prepare(
        `SELECT b.id, b.stock_item_id AS itemId, b.checked, b.quantity, b.checked_by_member_id AS by,
                b.deleted_at_ms IS NOT NULL AS deleted,
                p.id AS purchaseId, p.purchased_at AS purchasedAt
           FROM kondate_shopping_items b
           LEFT JOIN kondate_purchases p
             ON p.family_id = b.family_id AND p.shopping_item_id = b.id AND p.undone_at IS NULL
          WHERE b.family_id = ? AND b.list = 'buy' AND b.stock_item_id IS NOT NULL
            AND b.id IN (${part.map(() => '?').join(',')})`,
      )
      .bind(familyId, ...part)
      .all<Target>()
    targets.push(...results)
  }
  const now = nowSec()
  const touched: string[] = []
  for (const t of targets) {
    if (t.checked && !t.purchaseId) {
      await purchase(db, familyId, t, now)
      touched.push(t.itemId)
    } else if (
      !t.deleted &&
      !t.checked &&
      t.purchaseId &&
      t.purchasedAt !== null &&
      now - t.purchasedAt <= UNDO_SEC
    ) {
      await undo(db, familyId, t.purchaseId, t.id, t.itemId, now)
      touched.push(t.itemId)
    }
  }
  return touched
}

async function purchase(db: D1Database, familyId: string, t: Target, now: number) {
  const id = crypto.randomUUID()
  const qty = t.quantity && t.quantity > 0 ? t.quantity : 1
  const nowMs = Date.now()
  await db.batch([
    ...COUNTER(db, familyId),
    db
      .prepare(
        `INSERT INTO kondate_purchases
           (id, family_id, item_id, shopping_item_id, mode, quantity, prev_quantity, prev_level,
            purchased_by_member_id, purchased_at)
         SELECT ?, h.family_id, h.id, ?, d.mode, ?, h.quantity, d.level, ?, ?
           FROM kondate_shopping_items h
           JOIN kondate_item_details d ON d.family_id = h.family_id AND d.item_id = h.id
          WHERE h.family_id = ? AND h.id = ? AND h.list = 'home' AND h.deleted_at_ms IS NULL
            AND EXISTS (SELECT 1 FROM kondate_shopping_items b
                         WHERE b.family_id = h.family_id AND b.id = ? AND b.checked = 1)
         ON CONFLICT DO NOTHING`,
      )
      .bind(id, t.id, qty, t.by, now, familyId, t.itemId, t.id),
    // 個数：足す。同期の時刻と通し番号を進め、端末に届ける
    db
      .prepare(
        `UPDATE kondate_shopping_items
            SET quantity = COALESCE(quantity, 0) + ?, fields_clock_ms = MAX(fields_clock_ms + 1, ?), seq = ${SEQ}
          WHERE family_id = ? AND id = ?
            AND EXISTS (SELECT 1 FROM kondate_purchases WHERE id = ? AND mode = 'count')`,
      )
      .bind(qty, nowMs, familyId, t.itemId, id),
    // 3段階：十分にする
    db
      .prepare(
        `UPDATE kondate_item_details SET level = 'enough', version = version + 1, updated_at = ?
          WHERE family_id = ? AND item_id = ?
            AND EXISTS (SELECT 1 FROM kondate_purchases WHERE id = ? AND mode = 'level')`,
      )
      .bind(now, familyId, t.itemId, id),
    // 反映した後の版を覚える（取消のときに、その後だれも変えていないかを見る）
    db
      .prepare(
        `UPDATE kondate_purchases
            SET after_clock = (SELECT fields_clock_ms FROM kondate_shopping_items WHERE family_id = ? AND id = ?),
                after_version = (SELECT version FROM kondate_item_details WHERE family_id = ? AND item_id = ?)
          WHERE id = ?`,
      )
      .bind(familyId, t.itemId, familyId, t.itemId, id),
  ])
}

async function undo(
  db: D1Database,
  familyId: string,
  purchaseId: string,
  shoppingId: string,
  itemId: string,
  now: number,
) {
  const nowMs = Date.now()
  await db.batch([
    db
      .prepare(
        `UPDATE kondate_purchases SET undone_at = ?
          WHERE id = ? AND family_id = ? AND undone_at IS NULL
            AND EXISTS (SELECT 1 FROM kondate_shopping_items b
                         WHERE b.family_id = ? AND b.id = ? AND b.checked = 0)`,
      )
      .bind(now, purchaseId, familyId, familyId, shoppingId),
    // 反映の後に在庫が変わっていたら、戻さずに手動の確認にする（決定 10-A）
    db
      .prepare(
        `UPDATE kondate_purchases SET needs_check = 1
          WHERE id = ? AND undone_at = ? AND (
            (mode = 'count' AND after_clock IS NOT
              (SELECT fields_clock_ms FROM kondate_shopping_items WHERE family_id = ? AND id = ? AND deleted_at_ms IS NULL))
            OR (mode = 'level' AND after_version IS NOT
              (SELECT version FROM kondate_item_details WHERE family_id = ? AND item_id = ?)))`,
      )
      .bind(purchaseId, now, familyId, itemId, familyId, itemId),
    ...COUNTER(db, familyId),
    db
      .prepare(
        `UPDATE kondate_shopping_items
            SET quantity = (SELECT prev_quantity FROM kondate_purchases WHERE id = ?),
                fields_clock_ms = MAX(fields_clock_ms + 1, ?), seq = ${SEQ}
          WHERE family_id = ? AND id = ?
            AND EXISTS (SELECT 1 FROM kondate_purchases p
                         WHERE p.id = ? AND p.undone_at = ? AND p.needs_check = 0 AND p.mode = 'count'
                           AND p.after_clock = kondate_shopping_items.fields_clock_ms)`,
      )
      .bind(purchaseId, nowMs, familyId, itemId, purchaseId, now),
    db
      .prepare(
        `UPDATE kondate_item_details
            SET level = (SELECT prev_level FROM kondate_purchases WHERE id = ?), version = version + 1, updated_at = ?
          WHERE family_id = ? AND item_id = ?
            AND EXISTS (SELECT 1 FROM kondate_purchases p
                         WHERE p.id = ? AND p.undone_at = ? AND p.needs_check = 0 AND p.mode = 'level'
                           AND p.after_version = kondate_item_details.version)`,
      )
      .bind(purchaseId, now, familyId, itemId, purchaseId, now),
    // 購入の間に自動で足された同じ日用品の未購入の行があれば、そちらを残し（編集内容を失わない）、
    // 取り消した行を消す（未購入を1行だけ残す）
    db
      .prepare(
        `UPDATE kondate_shopping_items
            SET deleted_at_ms = ?, fields_clock_ms = MAX(fields_clock_ms + 1, ?), seq = ${SEQ}
          WHERE family_id = ? AND id = ? AND checked = 0 AND deleted_at_ms IS NULL
            AND EXISTS (SELECT 1 FROM kondate_purchases WHERE id = ? AND undone_at = ?)
            AND EXISTS (SELECT 1 FROM kondate_shopping_items o
                         WHERE o.family_id = ? AND o.stock_item_id = ? AND o.list = 'buy'
                           AND o.checked = 0 AND o.deleted_at_ms IS NULL AND o.id != ?)`,
      )
      .bind(nowMs, nowMs, familyId, shoppingId, purchaseId, now, familyId, itemId, shoppingId),
  ])
}

/** 人が在庫を確かめた・変えたら、手動の確認の印を消す */
export async function clearNeedsCheck(db: D1Database, familyId: string, itemId: string) {
  await db
    .prepare(
      'UPDATE kondate_purchases SET needs_check = 0 WHERE family_id = ? AND item_id = ? AND needs_check = 1',
    )
    .bind(familyId, itemId)
    .run()
}
