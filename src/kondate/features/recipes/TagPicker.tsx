import { Check, Plus, Star } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '@/kondate/components/ui/button'
import { Input } from '@/kondate/components/ui/input'
import { FAVORITE_TAG, presetTags, tagGroups } from '@/kondate/lib/recipeTags'
import { cn } from '@/kondate/lib/utils'

/*
 * タグを選ぶ（レシピの取り込みの確認画面と、レシピの編集で共通）。
 * よく使うタグ（src/lib/recipeTags.ts）を分けて並べ、ないものは自由に足せる。
 * タグは、レシピ一覧と献立のレシピ選びの絞り込みに使われる。「お気に入り」もここで付け外しできる（家族で共有）。
 */
export function TagPicker({
  value,
  onChange,
}: {
  value: string[]
  onChange: (tags: string[]) => void
}) {
  const [custom, setCustom] = useState('')
  const inputId = useId()
  const toggle = (t: string) =>
    onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t])
  const extra = value.filter((t) => !presetTags.includes(t) && t !== FAVORITE_TAG)
  const favorite = value.includes(FAVORITE_TAG)

  function addCustom() {
    const t = custom.trim()
    if (t && !value.includes(t)) onChange([...value, t])
    setCustom('')
  }

  const chip = (t: string) => (
    <button
      key={t}
      type="button"
      aria-pressed={value.includes(t)}
      onClick={() => toggle(t)}
      className={cn(
        'flex min-h-12 min-w-12 items-center justify-center gap-1 rounded-full border px-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        value.includes(t) ? 'border-primary bg-accent font-bold' : 'border-input bg-card',
      )}
    >
      {value.includes(t) && <Check aria-hidden className="size-4" />}
      {t}
    </button>
  )

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-bold">タグ</legend>
      <p className="text-sm text-muted-foreground">
        レシピの絞り込みや、献立を探すときに使います。
      </p>
      <button
        type="button"
        aria-pressed={favorite}
        onClick={() => toggle(FAVORITE_TAG)}
        className={cn(
          'flex min-h-12 items-center gap-2 self-start rounded-full border px-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
          favorite ? 'border-primary bg-accent font-bold' : 'border-input bg-card',
        )}
      >
        <Star aria-hidden className={cn('size-5', favorite && 'fill-current text-primary')} />
        {FAVORITE_TAG}
      </button>
      {tagGroups.map((g) => (
        <div key={g.label} className="flex flex-col gap-2">
          <p className="text-sm font-bold">{g.label}</p>
          <div className="flex flex-wrap gap-2">{g.tags.map(chip)}</div>
        </div>
      ))}
      {extra.length > 0 && <div className="flex flex-wrap gap-2">{extra.map(chip)}</div>}
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <label htmlFor={inputId} className="text-sm font-bold">
            ほかのタグを足す
          </label>
          <Input
            id={inputId}
            value={custom}
            maxLength={12}
            placeholder="例: 鍋、パーティー"
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addCustom()
              }
            }}
          />
        </div>
        <Button variant="secondary" disabled={!custom.trim()} onClick={addCustom}>
          <Plus aria-hidden />
          足す
        </Button>
      </div>
    </fieldset>
  )
}

/** 絵文字の選択肢（取り込み・編集で共通） */
export const recipeEmojis = ['🍳', '🍲', '🍛', '🥗', '🍝', '🐟', '🍖', '🍜', '🍙', '🥘', '🍱', '🍰']
