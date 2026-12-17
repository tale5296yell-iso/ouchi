/* 日用品の品目（段階5の 5-1）。形は server/kondate/items.ts の StockItem と同じ */

export type ItemMode = 'count' | 'level'
export type ItemLevel = 'enough' | 'low' | 'out'

export type StockItem = {
  id: string
  name: string
  quantity: number
  unit: string
  mode: ItemMode
  level: ItemLevel | null
  reorderPoint: number | null
  location: string | null
  shopUrl: string | null
  version: number | null
  inList: boolean
  low: boolean
}

export const LEVELS: { id: ItemLevel; label: string }[] = [
  { id: 'enough', label: '十分' },
  { id: 'low', label: '残り少ない' },
  { id: 'out', label: '在庫なし' },
]

export const levelLabel = (l: ItemLevel | null) => LEVELS.find((x) => x.id === l)?.label ?? '十分'

/** 一覧の右に出す在庫の文字 */
export function stockText(i: StockItem) {
  if (i.mode === 'level') return levelLabel(i.level)
  return `${i.quantity}${i.unit || '個'}`
}

/** 残り少ない物を先に、あとは名前の順 */
export function sortItems(list: StockItem[]) {
  return [...list].sort(
    (a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name, 'ja'),
  )
}
