import { useDraggable, useDroppable } from '@dnd-kit/core'
import {
  ArrowLeftRight,
  CalendarArrowUp,
  Clock,
  Copy,
  MoreHorizontal,
  NotebookPen,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { useRef } from 'react'

import { MAX_DISHES, type PlanDish, type PlanSlot } from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { Button } from '@/kondate/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/kondate/components/ui/dropdown-menu'
import { slotLabels } from '@/kondate/features/home/MealCard'
import { hasAllergy } from '@/kondate/lib/allergen'
import { cn } from '@/kondate/lib/utils'

export const slotKey = (s: Pick<PlanSlot, 'date' | 'slot'>) => `${s.date}|${s.slot}`

/** ドラッグで運んでいるもの。move は料理そのもの（行き先に足す）、copy は右のコピーの持ち手（行き先に足す） */
export type DragMode = 'move' | 'copy'

/*
 * 週間ボードの1枠（昼・夜）。料理は最大4品（MAX_DISHES）を、1品1行で並べる（ユーザーの確認、2026-11-29）。
 * 行が大きい（56px 以上）ので、長押しで運ぶ・コピーするのもしやすい。
 * 料理を押すと中身を見る（レシピの詳細。メモならメモのシート）。変えるのは「⋯」メニューから
 * （献立を変える・別の日へ移動・別の枠へコピー・昼と夜を入れ替え・外す）。
 * 長押し（PC はドラッグ）で別の枠へ動かすのは近道。行の右のコピーの持ち手を長押しで運ぶとコピー
 * （持ち手のタップはコピー先を表から選ぶ）。行き先には足す（いっぱいなら入れない）。
 * 空いていれば下に「＋ 決める」「＋ もう1品足す」。
 */
type Props = {
  slot: PlanSlot
  /** PC の1日1行など、絵文字を少し小さく */
  compact?: boolean
  onOpen: (index: number) => void
  /** 料理を足す（空の枠の「決める」と「もう1品足す」） */
  onAdd: () => void
  onReplace: (index: number) => void
  onMove: (index: number) => void
  /** コピー先を表から選ぶ（コピーの持ち手のタップと「⋯」メニュー） */
  onCopy: (index: number) => void
  onSwapLunchDinner: () => void
  onRemove: (index: number) => void
}

export function MealSlotCard({
  slot,
  compact,
  onOpen,
  onAdd,
  onReplace,
  onMove,
  onCopy,
  onSwapLunchDinner,
  onRemove,
}: Props) {
  const label = slotLabels[slot.slot]
  const drop = useDroppable({ id: slotKey(slot), data: { slot } })
  const titles = slot.dishes.map((d) => d.recipe?.name ?? d.entry.freeText ?? '')
  const empty = slot.dishes.length === 0

  return (
    <article
      ref={drop.setNodeRef}
      aria-label={empty ? `${label}（空）` : `${label}: ${titles.join('・')}`}
      className={cn(
        'flex flex-col rounded-lg border bg-card shadow-sm transition-shadow dark:shadow-none',
        empty && 'border-dashed shadow-none',
        drop.isOver && 'ring-[3px] ring-primary',
      )}
    >
      {empty ? (
        <button
          type="button"
          onClick={onAdd}
          className="flex min-h-16 w-full items-center gap-3 rounded-lg p-3 text-left text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          aria-label={`${label}の献立を決める`}
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-input">
            <Plus aria-hidden className="size-5" />
          </span>
          <span className="flex flex-col">
            <span className="text-sm">{label}</span>
            <span className="font-bold text-foreground">決める</span>
          </span>
        </button>
      ) : (
        <>
          <p className="flex items-center justify-between px-3 pt-2 text-sm text-muted-foreground">
            <span className="font-bold">{label}</span>
            <span className="tabular-nums">
              {slot.dishes.length}/{MAX_DISHES}品
            </span>
          </p>
          <ul className="flex flex-col gap-1 p-1">
            {slot.dishes.map((dish, i) => (
              <DishRow
                key={`${dish.position}-${dish.entry.recipeId ?? dish.entry.freeText}`}
                slot={slot}
                dish={dish}
                index={i}
                compact={compact}
                onOpen={() => onOpen(i)}
                onReplace={() => onReplace(i)}
                onMove={() => onMove(i)}
                onCopy={() => onCopy(i)}
                onSwapLunchDinner={onSwapLunchDinner}
                onRemove={() => onRemove(i)}
              />
            ))}
          </ul>
          {slot.dishes.length < MAX_DISHES && (
            <button
              type="button"
              onClick={onAdd}
              aria-label={`${label}にもう1品足す`}
              className="mx-1 mb-1 flex min-h-12 items-center gap-2 rounded-md px-3 text-muted-foreground outline-none hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Plus aria-hidden className="size-5" />
              もう1品足す
            </button>
          )}
        </>
      )}
    </article>
  )
}

function DishRow({
  slot,
  dish,
  index,
  compact,
  onOpen,
  onReplace,
  onMove,
  onCopy,
  onSwapLunchDinner,
  onRemove,
}: {
  slot: PlanSlot
  dish: PlanDish
  index: number
  compact?: boolean
  onOpen: () => void
  onReplace: () => void
  onMove: () => void
  onCopy: () => void
  onSwapLunchDinner: () => void
  onRemove: () => void
}) {
  const label = slotLabels[slot.slot]
  const title = dish.recipe?.name ?? dish.entry.freeText ?? ''
  const allergy = hasAllergy(dish.ngMatches)
  const id = `${slotKey(slot)}|${index}`
  const row = useRef<HTMLLIElement>(null)
  const drag = useDraggable({ id: `dish|${id}`, data: { slot, index, mode: 'move' } })
  // アレルギーに当たる料理は、ほかの枠へ増やせない。持ち手は運べないだけで、タップするとお知らせが出る
  // （ドラッグ用の属性は付けない。付けると aria-disabled になり、タップもできなくなる）
  const copyDrag = useDraggable({
    id: `copy|${id}`,
    // card: 運んでいる間の表示を、持ち手（48px）ではなく行と同じ幅で出すため
    data: { slot, index, mode: 'copy', card: row },
    disabled: allergy,
  })
  const copyDragProps = allergy ? {} : { ...copyDrag.listeners, ...copyDrag.attributes }

  return (
    <li
      ref={row}
      className={cn(
        'flex flex-col rounded-md border bg-card',
        allergy && 'border-2 border-destructive',
        drag.isDragging && 'opacity-40',
      )}
    >
      <div className="flex items-center">
        <button
          ref={drag.setNodeRef}
          type="button"
          onClick={onOpen}
          {...drag.listeners}
          {...drag.attributes}
          // 長押しでのドラッグ中にテキスト選択や iOS のメニューが出ないようにする
          style={{ WebkitTouchCallout: 'none' }}
          className="flex min-h-14 min-w-0 flex-1 touch-manipulation items-center gap-3 rounded-md py-2 pl-3 text-left outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          aria-label={`${label}の献立を見る: ${title}`}
        >
          <span aria-hidden className={cn('leading-none', compact ? 'text-2xl' : 'text-3xl')}>
            {dish.recipe?.emoji ?? '📝'}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="line-clamp-2 font-bold break-words">{title}</span>
            <span className="flex items-center gap-1 text-sm text-muted-foreground">
              {dish.recipe ? (
                <>
                  <Clock aria-hidden className="size-4" />
                  <span className="tabular-nums">{dish.recipe.minutes}分</span>
                </>
              ) : (
                <>
                  <NotebookPen aria-hidden className="size-4" />
                  メモ
                </>
              )}
            </span>
          </span>
        </button>
        <Button
          ref={copyDrag.setNodeRef}
          variant="ghost"
          size="icon"
          onClick={onCopy}
          {...copyDragProps}
          aria-label={`${label}の「${title}」をコピー`}
          style={{ WebkitTouchCallout: 'none' }}
          className="shrink-0 touch-manipulation text-muted-foreground select-none"
        >
          <Copy />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${label}の「${title}」のメニュー`}
              className="shrink-0"
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onReplace}>
              <RefreshCw aria-hidden />
              献立を変える
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onMove}>
              <CalendarArrowUp aria-hidden />
              別の日へ移動
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onCopy}>
              <Copy aria-hidden />
              別の枠へコピー
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onSwapLunchDinner}>
              <ArrowLeftRight aria-hidden />
              昼と夜を入れ替え
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onRemove}>
              <Trash2 aria-hidden />
              外す
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {dish.ngMatches.length > 0 && (
        <div className="px-3 pb-2">
          <AllergenBadges matches={dish.ngMatches} />
        </div>
      )}
    </li>
  )
}
