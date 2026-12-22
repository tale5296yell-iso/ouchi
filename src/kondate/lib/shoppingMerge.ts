import type { ShoppingOp, ShoppingSectionId } from '@/kondate/api/schema'

/*
 * 買い物リストの「どの変更を残すか」の決まり（docs/PLAN.md「オフライン設計」）。サーバーで使う純粋関数。
 * 品目ごとに3つの時刻を持ち、変更の種類ごとに「新しい方を残す」。
 * - チェック／チェックを外す: checkClock
 * - 品名・数量などの変更: fieldsClock
 * - 削除: deletedAt（消した印。ほかの端末に「消えた」と伝えるため行は残す）
 * 同じ変更を2回適用しても結果は変わらない（時刻が「より新しい」ときだけ書くため）。
 * おうちでは時刻をミリ秒のまま持つ（D1 の列は *_ms。kondate-merge.md の 4.7）。
 * 家にあるもの（在庫）も同じ仕組みで同期する（list='home'。チェックは使わない）。list は作ったあと変わらない。
 */

/** buy=買い物リスト（いつでも用）、home=家にあるもの、next=来週用のチェックの記録 */
export type ShoppingList = 'buy' | 'home' | 'next'

export type SyncedShoppingItem = {
  id: string
  list: ShoppingList
  name: string
  quantity: number | null
  unit: string
  section: ShoppingSectionId
  forRecipes: string[]
  manual: boolean
  checked: boolean
  checkedBy: string | null
  checkedAt: number | null
  createdAt: number
  checkClock: number
  fieldsClock: number
  deletedAt: number | null
}

type Fields = Pick<SyncedShoppingItem, 'name' | 'quantity' | 'unit' | 'section' | 'forRecipes'>
const fieldKeys = ['name', 'quantity', 'unit', 'section', 'forRecipes'] as const

function pickFields(payload: Record<string, unknown>): Partial<Fields> {
  const out: Partial<Fields> = {}
  for (const k of fieldKeys) {
    if (k in payload) (out as Record<string, unknown>)[k] = payload[k]
  }
  return out
}

/** 端末の時計が進みすぎていても勝ち続けないよう、サーバーの今で抑える */
export function opTime(op: Pick<ShoppingOp, 'createdAt'>, serverNow: number): number {
  return Math.min(op.createdAt, serverNow)
}

/**
 * 変更1件を品目に当てる。戻り値は新しい品目（変わらなければ同じ参照、品目がなく作れないなら null）。
 */
export function applyShoppingOp(
  row: SyncedShoppingItem | null,
  op: ShoppingOp,
  serverNow: number,
): SyncedShoppingItem | null {
  const t = opTime(op, serverNow)
  const p = op.payload

  if (op.kind === 'add') {
    const base: SyncedShoppingItem = {
      id: op.itemId,
      list: p.list === 'home' || p.list === 'next' ? p.list : 'buy',
      name: String(p.name ?? ''),
      quantity: typeof p.quantity === 'number' ? p.quantity : null,
      unit: String(p.unit ?? ''),
      section: (p.section as ShoppingSectionId) ?? 'household',
      forRecipes: Array.isArray(p.forRecipes) ? (p.forRecipes as string[]) : [],
      manual: Boolean(p.manual),
      checked: Boolean(p.checked),
      checkedBy: typeof p.checkedBy === 'string' ? p.checkedBy : null,
      checkedAt: typeof p.checkedAt === 'number' ? p.checkedAt : null,
      createdAt: typeof p.createdAt === 'number' ? p.createdAt : t,
      checkClock: t,
      fieldsClock: t,
      deletedAt: null,
    }
    if (!row) return base
    // 消した品目の「元に戻す」: 消したときより新しければ生き返らせる
    if (row.deletedAt !== null) return t > row.deletedAt ? { ...base, list: row.list } : row
    // すでにある品目への add（来週用のチェックの記録・再送）は、チェックの状態だけを当てる。
    // 品名・数量は古い画面の値かもしれないので書かない（kondate-merge.md の 4.13。変えるのは update だけ）
    let next = row
    if (t > row.checkClock) {
      next = {
        ...next,
        checked: base.checked,
        checkedBy: base.checkedBy,
        checkedAt: base.checkedAt,
        checkClock: t,
      }
    }
    return next
  }

  if (!row || row.deletedAt !== null) return row

  switch (op.kind) {
    case 'check':
    case 'uncheck': {
      if (t <= row.checkClock) return row
      const checked = op.kind === 'check'
      return {
        ...row,
        checked,
        checkedBy: checked && typeof p.checkedBy === 'string' ? p.checkedBy : null,
        checkedAt: checked ? (typeof p.checkedAt === 'number' ? p.checkedAt : t) : null,
        checkClock: t,
      }
    }
    case 'update':
      if (t <= row.fieldsClock) return row
      return { ...row, ...pickFields(p), fieldsClock: t }
    case 'delete':
      if (t <= Math.max(row.checkClock, row.fieldsClock)) return row
      return { ...row, deletedAt: t }
  }
}
