import { Check, House, PenLine, Repeat } from 'lucide-react'
import { useId, useState } from 'react'

import type { Member, NgMatch } from '@/kondate/api'
import { AllergenBadge } from '@/kondate/components/AllergenBadge'
import { FamilyAvatar } from '@/kondate/components/FamilyAvatar'
import type { ShoppingItem } from '@/kondate/db'
import { useLongPress } from '@/kondate/lib/useLongPress'
import { cn } from '@/kondate/lib/utils'
import { ItemMenu } from './ItemMenu'

export function formatQuantity(item: Pick<ShoppingItem, 'quantity' | 'unit'>): string {
  if (item.quantity === null) return item.unit || ''
  return `${item.quantity}${item.unit ? ` ${item.unit}` : ''}`
}

/*
 * 買い物リストの1行。チェックできるのは左の〇（反応する範囲は 48px 四方）だけ。
 * 品名などを押しても何も起きない（2026-12-13。行全体で反応すると、誤タップで購入済みになりやすかった）。
 * 購入済みは色だけでなく、チェックアイコン・取り消し線・補助文字色で示し、チェックした人の頭文字を出す。
 * 右の「⋯」から編集・削除。行の長押し（PC は右クリック）でも同じメニューが開く（近道）。
 * 来週用のうち献立から自動で並ぶ品目は編集・削除がないので「⋯」を出さない。
 * 来週用に手で足した品目は、料理名の代わりに「手動追加」か「毎週」と出す（献立の材料と見分けるため）。
 * 「家にあるもの」にある品目には「在庫あり」を付ける（家に足りるか、買う前に確かめられるように）。
 */
type Props = {
  item: ShoppingItem
  checker: Member | undefined
  ngMatches: NgMatch[]
  /** 「家にあるもの」にある（数が1以上） */
  inStock?: boolean
  /** 料理名の場所に「手動追加」か「毎週」と出す（来週用に手で足した品目） */
  manualLabel?: 'manual' | 'weekly'
  onToggle: () => void
  /** なければ「⋯」メニューを出さない（来週用の品目） */
  onEdit?: () => void
  onDelete?: () => void
}

export function ShoppingRow({
  item,
  checker,
  ngMatches,
  inStock = false,
  manualLabel,
  onToggle,
  onEdit,
  onDelete,
}: Props) {
  const qty = formatQuantity(item)
  const [menuOpen, setMenuOpen] = useState(false)
  const textId = useId()
  const hasMenu = Boolean(onEdit && onDelete)
  const longPress = useLongPress(() => hasMenu && setMenuOpen(true))
  return (
    <div className="flex min-h-14 items-stretch">
      <div
        {...longPress}
        style={{ WebkitTouchCallout: 'none' }}
        className="flex min-w-0 flex-1 select-none items-center"
      >
        {/* 〇のまわり 48px 四方だけを覆う透明なチェックボックス。読み上げの名前は右の文字から取る */}
        <span className="relative flex size-12 shrink-0 items-center justify-center rounded-full active:bg-accent/60 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50">
          <input
            type="checkbox"
            checked={item.checked}
            onChange={onToggle}
            aria-labelledby={textId}
            className="absolute inset-0 z-10 size-full cursor-pointer appearance-none rounded-full opacity-0"
          />
          <span
            aria-hidden
            className={cn(
              'flex size-7 items-center justify-center rounded-full border-2 transition-colors',
              item.checked
                ? 'border-success bg-success text-success-foreground'
                : 'border-input bg-card',
            )}
          >
            {item.checked && (
              <Check
                className="size-4 motion-safe:animate-in motion-safe:zoom-in-50"
                strokeWidth={3}
              />
            )}
          </span>
        </span>
        <div
          id={textId}
          className="flex min-w-0 flex-1 items-center gap-3 max-[340px]:flex-wrap max-[340px]:gap-x-3 max-[340px]:gap-y-0 py-2 pr-2 pl-1"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              className={cn(
                'break-words',
                item.checked ? 'text-muted-foreground line-through' : 'font-bold',
              )}
            >
              {item.name}
            </span>
            {(ngMatches.length > 0 || item.forRecipes.length > 0 || inStock || manualLabel) &&
              (!item.checked || manualLabel) && (
                <span className="flex flex-wrap items-center gap-1.5 pt-1">
                  {ngMatches.map((m) => (
                    <AllergenBadge key={m.ngFoodId} match={m} />
                  ))}
                  {inStock && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-sm font-bold text-success">
                      <House aria-hidden className="size-3.5" />
                      在庫あり
                    </span>
                  )}
                  {manualLabel && (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 text-xs',
                        manualLabel === 'weekly' ? 'text-schedule-strong' : 'text-todo-strong',
                      )}
                    >
                      {manualLabel === 'weekly' ? (
                        <Repeat aria-hidden className="size-3.5" />
                      ) : (
                        <PenLine aria-hidden className="size-3.5" />
                      )}
                      {manualLabel === 'weekly' ? '毎週・週ごとにチェック' : '手動追加・両週で共通'}
                    </span>
                  )}
                  {item.forRecipes.length > 0 && (
                    <span className="text-sm text-muted-foreground">
                      {item.forRecipes.length === 1
                        ? item.forRecipes[0]
                        : `${item.forRecipes[0]} ほか${item.forRecipes.length - 1}品`}
                    </span>
                  )}
                </span>
              )}
          </span>
          {qty && (
            <span
              className={cn(
                'shrink-0 tabular-nums max-[340px]:basis-full',
                item.checked ? 'text-muted-foreground' : 'text-foreground',
              )}
            >
              {qty}
            </span>
          )}
          {item.checked && checker && (
            <span className="flex shrink-0 items-center">
              <FamilyAvatar member={checker} size="sm" />
              <span className="sr-only">{checker.name}がチェック</span>
            </span>
          )}
        </div>
      </div>
      {onEdit && onDelete && (
        <ItemMenu
          name={item.name}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      )}
    </div>
  )
}
