import { useState } from 'react'

import { type PlanSlot, type RecipeWithNg, useWeekPlan } from '@/kondate/api'
import { AllergenConfirmDialog } from '@/kondate/components/AllergenConfirmDialog'
import { QueryBoundary } from '@/kondate/components/QueryBoundary'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/kondate/components/ui/sheet'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { SlotGrid } from '@/kondate/features/plan/SlotGrid'
import { isFull, usePlanActions } from '@/kondate/features/plan/usePlanActions'
import { hasAllergy } from '@/kondate/lib/allergen'
import { addDays, startOfWeek, today } from '@/kondate/lib/date'
import { cn } from '@/kondate/lib/utils'

/*
 * レシピ詳細の「献立に追加」。週を選び、7日×昼夜の表から枠を選ぶ。入っている枠には足す（4品まで）。
 * アレルギーに当たる料理は、食材名を書いた確認ダイアログを通す（プラン「NG食材の安全設計」）。
 */
type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  recipe: RecipeWithNg
}

export function AddToPlanSheet({ open, onOpenChange, recipe }: Props) {
  const thisWeek = startOfWeek(today())
  const [weekStart, setWeekStart] = useState(thisWeek)
  const [pending, setPending] = useState<PlanSlot | null>(null)
  const week = useWeekPlan(weekStart)
  const actions = usePlanActions()

  function put(slot: PlanSlot) {
    void actions.add(slot, [{ recipeId: recipe.id, freeText: null, title: recipe.name }])
    onOpenChange(false)
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="max-h-[90dvh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>献立に追加</SheetTitle>
            <SheetDescription>
              「{recipe.name}」を入れる枠を選びます。料理が入っている枠には足します（4品まで）。
            </SheetDescription>
          </SheetHeader>
          <div
            role="tablist"
            aria-label="週の切り替え"
            className="mb-2 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
          >
            {(
              [
                [thisWeek, '今週'],
                [addDays(thisWeek, 7), '来週'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={weekStart === value}
                onClick={() => setWeekStart(value)}
                className={cn(
                  'h-12 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  weekStart === value ? 'bg-card font-bold shadow-sm' : 'text-muted-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <QueryBoundary query={week} loading={<Skeleton className="h-96" />}>
            {(data) => (
              <SlotGrid
                week={data}
                filledAction="足す"
                disabledLabel={(s) => (isFull(s) ? 'いっぱい' : null)}
                onPick={(slot) => (hasAllergy(recipe.ngMatches) ? setPending(slot) : put(slot))}
              />
            )}
          </QueryBoundary>
        </SheetContent>
      </Sheet>
      <AllergenConfirmDialog
        open={pending !== null}
        recipeName={recipe.name}
        matches={recipe.ngMatches}
        onCancel={() => setPending(null)}
        onConfirm={() => {
          if (pending) put(pending)
          setPending(null)
        }}
      />
    </>
  )
}
