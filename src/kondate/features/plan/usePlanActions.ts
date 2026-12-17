import {
  MAX_DISHES,
  type MealChange,
  type MealDish,
  type MealSlot,
  type PlanSlot,
  useApplyMealChanges,
} from '@/kondate/api'
import { showUndoToast, toast } from '@/kondate/components/ui/sonner'
import { slotLabels } from '@/kondate/features/home/MealCard'
import { dayParts } from '@/kondate/lib/date'
import { dishOf } from '@/kondate/lib/planSlots'

/*
 * 献立の操作。1つの枠には料理が最大4品（MAX_DISHES）入る。
 * すべて「枠ごとの料理の並び（MealChange.dishes）」に直して送り、
 * 戻ってきた変更前の中身で「取り消す」を作る（プラン「主要フローと Undo」）。
 * 移動・コピーは行き先に「足す」。行き先がいっぱい（4品）なら入れない（ユーザーの確認、2026-11-29）。
 */

export function slotName(date: string, slot: MealSlot): string {
  const { month, day, weekday } = dayParts(date)
  return `${month}/${day}（${weekday}）の${slotLabels[slot]}`
}

/** 枠の中の料理1品の指し方 */
export type DishRef = { slot: PlanSlot; index: number }

export const dishesOf = (slot: PlanSlot): MealDish[] => slot.dishes.map((d) => dishOf(d.entry))

export const dishTitle = (slot: PlanSlot, index: number): string => {
  const d = slot.dishes[index]
  return d?.recipe?.name ?? d?.entry.freeText ?? ''
}

export const isFull = (slot: PlanSlot) => slot.dishes.length >= MAX_DISHES

const change = (slot: PlanSlot, dishes: MealDish[]): MealChange => ({
  date: slot.date,
  slot: slot.slot,
  dishes,
  base: dishesOf(slot),
})

function names(titles: string[]): string {
  if (titles.length <= 1) return `「${titles[0] ?? ''}」`
  return `「${titles[0]}」ほか${titles.length - 1}品`
}

export function usePlanActions() {
  const mutation = useApplyMealChanges()

  async function apply(changes: MealChange[], message: string) {
    try {
      const { previous } = await mutation.mutateAsync(changes)
      showUndoToast(message, () => {
        void mutation.mutateAsync(previous).then(() => toast('元に戻しました'))
      })
    } catch (e) {
      // アレルギー・NG 未確認・ほかの端末の変更は、サーバーの文をそのまま出す（4.7）
      toast(
        e instanceof Error && e.message
          ? e.message
          : '変更できませんでした。もう一度お試しください',
      )
    }
  }

  function fullToast(slot: PlanSlot) {
    toast(`${slotName(slot.date, slot.slot)}は、もう${MAX_DISHES}品入っています`)
  }

  return {
    isPending: mutation.isPending,

    /** 料理を足す（入りきらない分は足さない） */
    add(slot: PlanSlot, dishes: Array<MealDish & { title: string }>) {
      const room = MAX_DISHES - slot.dishes.length
      if (room <= 0) {
        fullToast(slot)
        return Promise.resolve()
      }
      const added = dishes.slice(0, room)
      return apply(
        [change(slot, [...dishesOf(slot), ...added.map(({ title: _t, ...d }) => d)])],
        `${slotName(slot.date, slot.slot)}に${names(added.map((d) => d.title))}を入れました`,
      )
    },

    /** 1品を別の料理に変える */
    replace(ref: DishRef, dish: MealDish & { title: string }) {
      const { title, ...value } = dish
      const next = dishesOf(ref.slot).map((d, i) => (i === ref.index ? value : d))
      return apply(
        [change(ref.slot, next)],
        `${slotName(ref.slot.date, ref.slot.slot)}の「${dishTitle(ref.slot, ref.index)}」を「${title}」にしました`,
      )
    },

    /** 1品を外す */
    remove(ref: DishRef) {
      return apply(
        [
          change(
            ref.slot,
            dishesOf(ref.slot).filter((_, i) => i !== ref.index),
          ),
        ],
        `${slotName(ref.slot.date, ref.slot.slot)}から「${dishTitle(ref.slot, ref.index)}」を外しました`,
      )
    },

    /** 移動。行き先に足す（行き先がいっぱいなら入れない） */
    move(from: DishRef, to: PlanSlot) {
      const same = from.slot.date === to.date && from.slot.slot === to.slot
      if (same) return Promise.resolve()
      if (isFull(to)) {
        fullToast(to)
        return Promise.resolve()
      }
      const dish = dishesOf(from.slot)[from.index]
      if (!dish) return Promise.resolve()
      return apply(
        [
          change(
            from.slot,
            dishesOf(from.slot).filter((_, i) => i !== from.index),
          ),
          change(to, [...dishesOf(to), dish]),
        ],
        `「${dishTitle(from.slot, from.index)}」を${slotName(to.date, to.slot)}へ移動しました`,
      )
    },

    /** コピー。行き先に足す（行き先がいっぱいなら入れない） */
    copy(from: DishRef, to: PlanSlot) {
      if (isFull(to)) {
        fullToast(to)
        return Promise.resolve()
      }
      const dish = dishesOf(from.slot)[from.index]
      if (!dish) return Promise.resolve()
      return apply(
        [change(to, [...dishesOf(to), dish])],
        `「${dishTitle(from.slot, from.index)}」を${slotName(to.date, to.slot)}にコピーしました`,
      )
    },

    /** 昼と夜の料理をまるごと入れ替える */
    swap(a: PlanSlot, b: PlanSlot) {
      return apply(
        [change(a, dishesOf(b)), change(b, dishesOf(a))],
        `${slotName(a.date, a.slot)}と${slotName(b.date, b.slot)}を入れ替えました`,
      )
    },
  }
}
