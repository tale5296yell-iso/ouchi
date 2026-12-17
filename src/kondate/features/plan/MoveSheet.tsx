import type { PlanSlot, WeekPlan } from '@/kondate/api'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/kondate/components/ui/sheet'
import { SlotGrid } from './SlotGrid'
import { type DishRef, dishTitle, isFull, slotName } from './usePlanActions'

/*
 * 「別の日へ移動」「別の枠へコピー」の行き先を選ぶシート。7日×昼夜の表から選ぶ。
 * 行き先には足す（いっぱいの枠は選べない）。
 */
type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  week: WeekPlan
  source: DishRef | null
  mode?: 'move' | 'copy'
  onPick: (target: PlanSlot) => void
}

export function MoveSheet({ open, onOpenChange, week, source, mode = 'move', onPick }: Props) {
  if (!source) return null
  const sourceTitle = dishTitle(source.slot, source.index)
  const copy = mode === 'copy'
  const here = (t: PlanSlot) => t.date === source.slot.date && t.slot === source.slot.slot

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="max-h-[90dvh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{copy ? 'コピー先を選ぶ' : '移動先を選ぶ'}</SheetTitle>
          <SheetDescription>
            「{sourceTitle}」（{slotName(source.slot.date, source.slot.slot)}
            {copy ? '）をコピーします。' : '）を動かします。'}
            選んだ枠に足します（4品入っている枠には入れられません）。
          </SheetDescription>
        </SheetHeader>
        <SlotGrid
          week={week}
          filledAction="足す"
          disabledLabel={(t) => (!copy && here(t) ? 'いまここ' : isFull(t) ? 'いっぱい' : null)}
          onPick={(target) => {
            onPick(target)
            onOpenChange(false)
          }}
        />
      </SheetContent>
    </Sheet>
  )
}
