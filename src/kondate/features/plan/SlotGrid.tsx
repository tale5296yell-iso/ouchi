import type { PlanSlot, WeekPlan } from '@/kondate/api'
import { slotLabels } from '@/kondate/features/home/MealCard'
import { dayParts } from '@/kondate/lib/date'
import { cn } from '@/kondate/lib/utils'
import { slotName } from './usePlanActions'

/*
 * 7日×昼夜の表から枠を1つ選ぶ。「別の日へ移動」「別の枠へコピー」「レシピを献立に追加」で使う。
 * 入っている料理の名前を出し、選ぶと何が起きるか（足す・空き）を読み上げに含める。
 */
type Props = {
  week: WeekPlan
  /** 選べない枠（移動元など）。表示する文字を返す */
  disabledLabel?: (slot: PlanSlot) => string | null
  /** 献立が入っている枠を選んだときの動き（「足す」） */
  filledAction: string
  onPick: (slot: PlanSlot) => void
}

export function SlotGrid({ week, disabledLabel, filledAction, onPick }: Props) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-1">
      <thead>
        <tr>
          <th className="w-16" />
          <th scope="col" className="text-sm text-muted-foreground">
            {slotLabels.lunch}
          </th>
          <th scope="col" className="text-sm text-muted-foreground">
            {slotLabels.dinner}
          </th>
        </tr>
      </thead>
      <tbody>
        {week.days.map((day) => {
          const { weekday, day: d } = dayParts(day.date)
          return (
            <tr key={day.date}>
              <th scope="row" className="text-left font-bold tabular-nums">
                {d}日（{weekday}）
              </th>
              {([day.lunch, day.dinner] as const).map((target) => {
                const locked = disabledLabel?.(target) ?? null
                const name =
                  target.dishes.map((d) => d.recipe?.name ?? d.entry.freeText).join('・') ||
                  undefined
                return (
                  <td key={target.slot}>
                    <button
                      type="button"
                      disabled={locked !== null}
                      onClick={() => onPick(target)}
                      aria-label={`${slotName(target.date, target.slot)}${locked ? `（${locked}）` : name ? `（${name}に${filledAction}）` : '（空き）'}`}
                      className={cn(
                        'flex min-h-12 w-full items-center justify-center rounded-md border px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                        locked !== null
                          ? 'border-primary bg-accent font-bold'
                          : name
                            ? 'bg-card'
                            : 'border-dashed bg-card text-muted-foreground',
                      )}
                    >
                      <span className="line-clamp-2 break-all">{locked ?? name ?? '空き'}</span>
                    </button>
                  </td>
                )
              })}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
