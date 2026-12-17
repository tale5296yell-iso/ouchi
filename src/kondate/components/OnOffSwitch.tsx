import { Check } from 'lucide-react'
import { useId } from 'react'

import { cn } from '@/kondate/lib/utils'

/* オン／オフの切り替え。状態は色だけでなく「オン」「オフ」の文字とチェックの印で示す。行全体を押せる（48px 以上） */
export function OnOffSwitch({
  label,
  checked,
  onChange,
  disabled,
  describedBy,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  describedBy?: string
}) {
  const labelId = useId()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-12 items-center justify-between gap-3 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60"
    >
      <span id={labelId} className="font-bold">
        {label}
      </span>
      <span
        aria-hidden
        className={cn(
          'inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full border px-4 font-bold',
          checked
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-input bg-muted text-muted-foreground',
        )}
      >
        {checked && <Check className="size-4" />}
        {checked ? 'オン' : 'オフ'}
      </span>
    </button>
  )
}
