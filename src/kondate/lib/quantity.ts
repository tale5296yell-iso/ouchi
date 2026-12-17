import type { Ingredient } from '@/kondate/api/schema'

/** 数量と単位の表示（旧 kondate-ui の ShoppingRow の formatQuantity。買い物は K-3 でここを使う） */
export function formatQuantity(item: Pick<Ingredient, 'quantity' | 'unit'>): string {
  if (item.quantity === null) return item.unit || ''
  return `${item.quantity}${item.unit ? ` ${item.unit}` : ''}`
}
