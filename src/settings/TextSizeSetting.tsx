import { type TextSize, useTextSize } from './textSize'

const OPTIONS: { value: TextSize; label: string; note: string }[] = [
  { value: '16', label: '標準（16px）', note: 'デザインの見本と同じ' },
  { value: '17', label: '大きめ（17px）', note: '企画書の基準' },
]

/** 文字の大きさの比べ。選ぶとすぐ全体に当たる */
export function TextSizeSetting() {
  const [size, setSize] = useTextSize()
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 font-bold">文字の大きさ</legend>
      {OPTIONS.map((o) => (
        <label
          key={o.value}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-ink/15 bg-white px-4 py-2 has-checked:border-(--tab-strong) has-checked:bg-(--tab-selected)"
        >
          <input
            type="radio"
            name="text-size"
            value={o.value}
            checked={size === o.value}
            onChange={() => setSize(o.value)}
            className="size-5 accent-(--tab-strong)"
          />
          <span className="flex flex-col">
            <span className="font-bold">{o.label}</span>
            <span className="text-sm text-ink/70">{o.note}</span>
          </span>
        </label>
      ))}
      <p className="text-sm text-ink/70">
        端末の設定で文字を大きくしても、画面はそれに合わせて広がります。
      </p>
    </fieldset>
  )
}
