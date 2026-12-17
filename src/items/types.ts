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
  needsCheck: boolean
}

export type Purchase = {
  id: string
  quantity: number
  mode: ItemMode
  /** 秒 */
  purchasedAt: number
  purchasedBy: string | null
  undoneAt: number | null
}

/** 買った日時（日本時間。例：12月19日 10:05） */
export function purchaseDate(sec: number) {
  const d = new Date((sec + 9 * 3600) * 1000)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${hh}:${mm}`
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
