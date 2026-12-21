import { ChevronDown, ShoppingBasket } from 'lucide-react'
import { useId, useState } from 'react'

import type { Member, NgFood } from '@/kondate/api'
import type { ShoppingItem } from '@/kondate/db'
import { findNgMatches } from '@/kondate/lib/allergen'
import { normalizeFoodName } from '@/kondate/lib/foodCatalog'
import { sectionById } from '@/kondate/lib/sections'
import { cn } from '@/kondate/lib/utils'
import { ShoppingRow } from './ShoppingRow'

/*
 * 売り場ごとのまとまり。見出しで折りたためる。
 * 購入済みは「購入済み(n)」の中にまとめ、ふだんは閉じておく（買う物だけが並ぶ）。
 * settling は「チェックした直後でまだまとめていない」品目。指の下で行が動かないよう、約1秒そのまま残す。
 */
/** 来週用の行には「毎週」の印が付く */
type RowItem = ShoppingItem & { weekly?: boolean }

type Props = {
  /** 売り場を指定しない場合は、両週のリストに並ぶ手動・毎週品目のまとまり */
  sectionId?: ShoppingItem['section']
  items: RowItem[]
  settling: ReadonlySet<string>
  members: Map<string, Member>
  ngFoods: NgFood[]
  /** 家にあるもの（数が1以上）の名前をならしたもの。合う品目に「在庫あり」を付ける */
  pantryKeys: ReadonlySet<string>
  onToggle: (item: ShoppingItem) => void
  /** なければ「⋯」メニューを出さない（来週用の品目） */
  onEdit?: (item: ShoppingItem) => void
  onDelete?: (item: ShoppingItem) => void
  /** 編集・削除できる品目か（来週用は手で足した品目だけ）。なければすべて */
  canEdit?: (item: ShoppingItem) => boolean
  /** 手で足した品目に「手動追加」、毎週買うものに「毎週」と出す（来週用） */
  showManual?: boolean
}

export function CategorySection({
  sectionId,
  items,
  settling,
  members,
  ngFoods,
  pantryKeys,
  onToggle,
  onEdit,
  onDelete,
  canEdit,
  showManual = false,
}: Props) {
  const [open, setOpen] = useState(true)
  const [doneOpen, setDoneOpen] = useState(false)
  const listId = useId()
  const doneId = useId()
  const section = sectionId ? sectionById[sectionId] : { label: '毎週・手動追加', emoji: null }

  // チェック直後の品目は、端末への保存が終わる前から「チェック済み」として見せる（楽観的な表示）
  const shown = items.map((i) => (settling.has(i.id) && !i.checked ? { ...i, checked: true } : i))
  const active = shown.filter((i) => !i.checked || settling.has(i.id))
  const done = shown.filter((i) => i.checked && !settling.has(i.id))
  const remaining = shown.filter((i) => !i.checked).length

  const row = (item: RowItem) => {
    const editable = canEdit ? canEdit(item) : true
    return (
      <li key={item.id} className="border-t first:border-t-0">
        <ShoppingRow
          item={item}
          checker={item.checkedBy ? members.get(item.checkedBy) : undefined}
          ngMatches={findNgMatches([item], ngFoods)}
          inStock={pantryKeys.has(normalizeFoodName(item.name))}
          manualLabel={showManual && item.manual ? (item.weekly ? 'weekly' : 'manual') : undefined}
          onToggle={() => onToggle(item)}
          onEdit={editable && onEdit ? () => onEdit(item) : undefined}
          onDelete={editable && onDelete ? () => onDelete(item) : undefined}
        />
      </li>
    )
  }

  return (
    <section
      aria-label={section.label}
      className="overflow-hidden rounded-2xl border bg-card shadow-sm dark:shadow-none"
    >
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
          className="flex min-h-12 w-full items-center gap-3 px-4 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span aria-hidden className="text-2xl">
            {section.emoji ?? <ShoppingBasket className="size-5 text-kondate-strong" />}
          </span>
          <span className="flex-1 font-heading text-base font-bold">{section.label}</span>
          <span className="text-sm text-muted-foreground tabular-nums">
            {remaining === 0 ? 'そろった' : `残り ${remaining}`}
          </span>
          <ChevronDown
            aria-hidden
            className={cn(
              'size-5 text-muted-foreground transition-transform',
              !open && '-rotate-90',
            )}
          />
        </button>
      </h2>

      {open && (
        <div id={listId} className="border-t px-1 pb-1">
          {!sectionId ? <ul>{shown.map(row)}</ul> : active.length > 0 && <ul>{active.map(row)}</ul>}
          {sectionId && done.length > 0 && (
            <div className={cn(active.length > 0 && 'border-t')}>
              <button
                type="button"
                aria-expanded={doneOpen}
                aria-controls={doneId}
                onClick={() => setDoneOpen(!doneOpen)}
                className="flex min-h-12 w-full items-center gap-2 px-3 text-sm text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <ChevronDown
                  aria-hidden
                  className={cn('size-4 transition-transform', !doneOpen && '-rotate-90')}
                />
                購入済み（{done.length}）
              </button>
              {doneOpen && (
                <ul id={doneId} className="pb-1">
                  {done.map(row)}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
