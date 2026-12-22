import { ChevronDown } from 'lucide-react'
import { useId } from 'react'
import type { AisleId } from '@/kondate/api/schema'
import { aisles, shoppingAisles } from '@/kondate/lib/aisles'
import { cn } from '@/kondate/lib/utils'

/** 長い売り場名も折り返して表示し、選択には端末の標準操作を使う。 */
export function RecipeAisleSelect({
  value,
  onChange,
  ingredient,
}: {
  value: AisleId
  onChange: (aisle: AisleId) => void
  /** 取り込みの確認欄は材料名と一緒に読み上げ、ラベルを横に置く。 */
  ingredient?: string
}) {
  const id = useId()
  const selected = aisles[value]
  return (
    <div
      className={cn(
        'flex min-w-0',
        ingredient ? 'flex-wrap items-center gap-x-2 gap-y-1' : 'flex-col gap-1',
      )}
    >
      <label htmlFor={id} className="shrink-0 text-sm">
        売り場
        {ingredient && <span className="sr-only">（{ingredient}）</span>}
      </label>
      <div
        className={cn(
          'relative flex min-h-12 min-w-0 grow items-center gap-2 rounded-md border border-input bg-card px-3 py-2 focus-within:ring-[3px] focus-within:ring-ring/50',
          ingredient && 'basis-[12rem]',
        )}
      >
        <span aria-hidden>{selected.emoji}</span>
        <span aria-hidden className="min-w-0 flex-1 text-balance text-base">
          {selected.label}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0" />
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value as AisleId)}
          className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
        >
          {shoppingAisles.map((s) => (
            <option key={s.id} value={s.id}>
              {s.emoji} {s.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
