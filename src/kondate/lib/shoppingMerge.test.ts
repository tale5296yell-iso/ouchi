import type { ShoppingOp } from '@/kondate/api/schema'
import { applyShoppingOp, type SyncedShoppingItem } from './shoppingMerge'

const now = 10_000

function op(kind: ShoppingOp['kind'], createdAt: number, payload: Record<string, unknown> = {}) {
  return { opId: `op-${kind}-${createdAt}`, itemId: 's-1', kind, payload, createdAt }
}

const added = applyShoppingOp(
  null,
  op('add', 100, {
    name: 'にんじん',
    quantity: 2,
    unit: '本',
    section: 'produce',
    manual: true,
    checked: false,
  }),
  now,
) as SyncedShoppingItem

describe('買い物リストの「新しい方を残す」', () => {
  it('追加すると品目ができる', () => {
    expect(added).toMatchObject({ name: 'にんじん', checked: false, deletedAt: null })
  })

  it('チェックとチェックを外すは、新しい方が残る（届く順が逆でも同じ結果）', () => {
    const check = op('check', 300, { checkedBy: 'm-1', checkedAt: 300 })
    const uncheck = op('uncheck', 200)
    const inOrder = applyShoppingOp(applyShoppingOp(added, uncheck, now), check, now)
    const reversed = applyShoppingOp(applyShoppingOp(added, check, now), uncheck, now)
    expect(inOrder).toMatchObject({ checked: true, checkedBy: 'm-1' })
    expect(reversed).toEqual(inOrder)
  })

  it('チェックを外したあとの古いチェックは負ける（チェックを外すと checkedAt が消えても比べられる）', () => {
    const checked = applyShoppingOp(added, op('check', 200, { checkedBy: 'm-1' }), now)
    const unchecked = applyShoppingOp(checked, op('uncheck', 400), now)
    const late = applyShoppingOp(unchecked, op('check', 300, { checkedBy: 'm-2' }), now)
    expect(late).toMatchObject({ checked: false, checkedBy: null })
  })

  it('品名の変更とチェックは、別々に新しい方が残る', () => {
    const renamed = applyShoppingOp(added, op('update', 500, { name: '人参' }), now)
    const checked = applyShoppingOp(renamed, op('check', 400, { checkedBy: 'm-1' }), now)
    expect(checked).toMatchObject({ name: '人参', checked: true })
  })

  it('消したあとは、それより古い変更では生き返らない。新しい add（元に戻す）なら生き返る', () => {
    const deleted = applyShoppingOp(added, op('delete', 600), now) as SyncedShoppingItem
    expect(deleted.deletedAt).toBe(600)
    expect(applyShoppingOp(deleted, op('check', 700), now)).toBe(deleted)
    expect(applyShoppingOp(deleted, op('add', 500, { name: 'にんじん' }), now)).toBe(deleted)
    const restored = applyShoppingOp(deleted, op('add', 800, { name: 'にんじん' }), now)
    expect(restored?.deletedAt).toBeNull()
  })

  it('消すより新しい変更があれば、消す方が負ける', () => {
    const renamed = applyShoppingOp(added, op('update', 900, { quantity: 3 }), now)
    expect(applyShoppingOp(renamed, op('delete', 800), now)?.deletedAt).toBeNull()
  })

  it('端末の時計が進みすぎていても、サーバーの今で抑える', () => {
    const future = applyShoppingOp(added, op('check', 99_999_999), now) as SyncedShoppingItem
    expect(future.checkClock).toBe(now)
  })

  it('同じ変更を2回当てても結果は変わらない', () => {
    const check = op('check', 300, { checkedBy: 'm-1', checkedAt: 300 })
    const once = applyShoppingOp(added, check, now)
    expect(applyShoppingOp(once, check, now)).toBe(once)
  })
})
