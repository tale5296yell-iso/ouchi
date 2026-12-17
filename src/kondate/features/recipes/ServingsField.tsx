import { Minus, Plus } from 'lucide-react'
import { type ReactNode, useId } from 'react'

import { MAX_SERVINGS } from '@/kondate/api'
import { Button } from '@/kondate/components/ui/button'
import { Input } from '@/kondate/components/ui/input'
import { parseServingsInput } from '@/kondate/lib/servings'

/*
 * 「何人前」の入力（編集画面と取り込みの確認画面）。必須。
 * 数字を直接入れても、−／＋でも変えられる。空のときは −／＋ を押すと家族の人数から始める。
 */
export function ServingsField({
  value,
  onChange,
  start,
  hint,
}: {
  value: string
  onChange: (value: string) => void
  /** 空のときに −／＋ を押したら入れる数（家族の人数） */
  start: number
  /** 入力欄の下の説明（AI の推定のときの注意など） */
  hint?: ReactNode
}) {
  const id = useId()
  const hintId = useId()
  const n = parseServingsInput(value)
  const step = (d: number) => {
    const next = n === null ? start : Math.min(Math.max(n + d, 1), MAX_SERVINGS)
    onChange(String(next))
  }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-bold">
        何人前（必須）
      </label>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="1人前減らす"
          disabled={n !== null && n <= 1}
          onClick={() => step(-1)}
        >
          <Minus aria-hidden />
        </Button>
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_SERVINGS}
          value={value}
          aria-invalid={n === null}
          aria-describedby={hint ? hintId : undefined}
          onChange={(e) => onChange(e.target.value)}
          className="w-20 text-center"
        />
        <span aria-hidden>人前</span>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="1人前増やす"
          disabled={n !== null && n >= MAX_SERVINGS}
          onClick={() => step(1)}
        >
          <Plus aria-hidden />
        </Button>
      </div>
      {hint && (
        <div id={hintId} className="text-sm">
          {hint}
        </div>
      )}
    </div>
  )
}
