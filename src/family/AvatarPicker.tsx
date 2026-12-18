import { Check } from 'lucide-react'
import { useState } from 'react'
import { MemberAvatar } from '@/home/MemberAvatar'
import { avatarGroups, avatarNames, isAvatarKey } from './avatarCatalog'
import type { ProfileValue } from './ProfileFields'

export function AvatarPicker({
  value,
  others,
  onSelect,
}: {
  value: ProfileValue
  others: ProfileValue[]
  onSelect: (key: string | null) => void
}) {
  const chosen = isAvatarKey(value.avatarKey) ? value.avatarKey : null
  const groups = Object.entries(avatarGroups)
  const [category, setCategory] = useState(() =>
    Math.max(
      0,
      groups.findIndex(([, items]) => chosen && Object.hasOwn(items, chosen)),
    ),
  )
  return (
    <fieldset className="@container min-w-0">
      <legend className="font-bold">家族アイコン</legend>
      <div className="my-2 flex items-center gap-2">
        <MemberAvatar member={value} size="preview" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2">
          <span aria-live="polite" className="font-bold text-sm">
            {chosen ? avatarNames[chosen] : '1文字で表示'}
          </span>
          {chosen && (
            <button
              type="button"
              className="min-h-11 text-sm underline underline-offset-4"
              onClick={() => onSelect(null)}
            >
              1文字に戻す
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-[0.7fr_1fr_1.25fr] rounded-2xl bg-card p-1">
        {groups.map(([name], i) => (
          <button
            key={name}
            type="button"
            aria-pressed={i === category}
            onClick={() => setCategory(i)}
            className="min-h-11 rounded-xl font-bold text-sm aria-pressed:bg-(--tab-strong) aria-pressed:text-on-strong"
          >
            {name}
          </button>
        ))}
      </div>
      <div className="my-3 grid grid-cols-4 gap-1.5 @max-[208px]:gap-1">
        {Object.entries(groups[category][1]).map(([key, label]) => {
          const owner = others.find((m) => m.avatarKey === key)
          const selected = chosen === key && !owner
          return (
            <button
              type="button"
              key={key}
              aria-label={owner ? `${label}（${owner.displayName}が使用中）` : label}
              aria-pressed={selected}
              disabled={!!owner}
              onClick={() => onSelect(key)}
              className="relative grid min-h-[52px] place-items-center rounded-2xl bg-card aria-pressed:ring-2 aria-pressed:ring-(--tab-strong)"
            >
              <MemberAvatar member={{ ...value, avatarKey: key }} size="choice" />
              {selected && (
                <span className="absolute right-0 bottom-0 rounded-full bg-(--tab-strong) p-0.5 text-on-strong">
                  <Check aria-hidden size={14} strokeWidth={3} />
                </span>
              )}
              {owner && (
                <span className="absolute inset-x-0 bottom-0 rounded-b-xl bg-ink/90 py-0.5 font-bold text-[11px] text-card">
                  使用中
                </span>
              )}
            </button>
          )
        })}
      </div>
      <p className="text-ink/75 text-sm">
        家族が使用中の絵は選べません。絵を選ばない場合は、色付きの1文字を表示します。
      </p>
    </fieldset>
  )
}
