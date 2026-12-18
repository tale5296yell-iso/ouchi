import { MEMBER_COLORS, memberInk } from './colors'

export type ProfileValue = {
  displayName: string
  shortLabel: string
  color: string
  avatarKey?: string | null
}

/** 名前・1文字・色の入力。イラストがない場合は1文字と色を使う */
export function ProfileFields({
  value,
  onChange,
  idPrefix,
}: {
  value: ProfileValue
  onChange: (v: ProfileValue) => void
  idPrefix: string
}) {
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="font-bold">名前</span>
        <input
          className="min-h-11 rounded-xl border border-input bg-card px-3"
          value={value.displayName}
          maxLength={20}
          onChange={(e) => onChange({ ...value, displayName: e.target.value })}
        />
      </label>
      {!value.avatarKey && (
        <label className="flex flex-col gap-1">
          <span className="font-bold">1文字</span>
          <input
            className="min-h-11 w-20 rounded-xl border border-input bg-card px-3 text-center"
            value={value.shortLabel}
            maxLength={4}
            onChange={(e) => onChange({ ...value, shortLabel: e.target.value })}
          />
        </label>
      )}
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-bold">色</legend>
        <div className="flex flex-wrap gap-2">
          {MEMBER_COLORS.map((c) => (
            <label key={c.value} className="cursor-pointer">
              <input
                type="radio"
                name={`${idPrefix}-color`}
                value={c.value}
                checked={value.color === c.value}
                onChange={() => onChange({ ...value, color: c.value })}
                className="peer sr-only"
              />
              <span
                className="flex size-11 items-center justify-center rounded-full font-bold ring-offset-2 ring-offset-card peer-checked:ring-3 peer-checked:ring-ink peer-focus-visible:ring-3 peer-focus-visible:ring-ink/50"
                style={{ background: c.value, color: memberInk(c.value) }}
              >
                {value.color === c.value ? (value.avatarKey ? '✓' : value.shortLabel || '✓') : ''}
                <span className="sr-only">{c.label}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
