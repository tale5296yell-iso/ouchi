import { CalendarDays, ListTodo, RotateCcw, TriangleAlert, UtensilsCrossed } from 'lucide-react'

import { Button } from '@/ui/ui'
import { resetDisplay, setDisplay, useDisplay } from './display'

const sections = [
  { value: 'schedule', label: '今日の予定', icon: CalendarDays, color: 'text-schedule-strong' },
  { value: 'todo', label: 'やること', icon: ListTodo, color: 'text-todo-strong' },
  { value: 'dinner', label: '今日のこんだて', icon: UtensilsCrossed, color: 'text-kondate-strong' },
] as const

const sizes = [
  { value: 'normal', label: 'いつもどおり', note: '先頭の5件と自分宛てのお願いを表示します。' },
  {
    value: 'small',
    label: '少なめ',
    note: '通常のやることは2件まで。緊急・期限切れ・自分宛てのお願いはすべて表示します。',
  },
] as const

const row =
  'flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-input px-3 py-2 has-checked:border-(--tab-strong) has-checked:bg-(--tab-selected)'

export function DisplaySetting() {
  const { first, size, theme, unsaved } = useDisplay()
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-lg">この端末の表示</h2>
        <p className="mt-1 text-sm text-ink/75">
          保存した設定は同じブラウザーで共有され、ログアウト後も残ります。
        </p>
      </div>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-2 font-bold">ホームで先に見る欄</legend>
        {sections.map(({ value, label, icon: Icon, color }) => (
          <label key={value} className={row}>
            <input
              type="radio"
              name="home-first"
              className="size-5 shrink-0"
              value={value}
              checked={first === value}
              onChange={() => setDisplay('first', value)}
            />
            <span className="min-w-0 flex-1 font-semibold">{label}</span>
            <Icon aria-hidden className={`size-5 shrink-0 ${color}`} />
          </label>
        ))}
      </fieldset>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-2 font-bold">やることの量</legend>
        {sizes.map(({ value, label, note }) => (
          <label key={value} className={row}>
            <input
              type="radio"
              name="todo-size"
              className="size-5 shrink-0"
              value={value}
              checked={size === value}
              aria-labelledby={`todo-size-label-${value}`}
              aria-describedby={`todo-size-${value}`}
              onChange={() => setDisplay('size', value)}
            />
            <span className="min-w-0">
              <span id={`todo-size-label-${value}`} className="block font-semibold">
                {label}
              </span>
              <span id={`todo-size-${value}`} className="block text-sm text-ink/75">
                {note}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-2 font-bold">配色</legend>
        {(
          [
            ['light', '明るい'],
            ['dark', '暗い'],
            ['system', '端末に合わせる'],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className={row}>
            <input
              type="radio"
              name="theme"
              value={value}
              className="size-5 shrink-0"
              checked={theme === value}
              onChange={() => setDisplay('theme', value)}
            />
            <span className="min-w-0 font-semibold">{label}</span>
          </label>
        ))}
      </fieldset>
      {unsaved && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-caution px-3 py-2 text-caution-foreground text-sm"
        >
          <TriangleAlert aria-hidden className="size-5 shrink-0" />
          一部の設定を保存できません。このタブを閉じるか、再読み込みするまで有効です。
        </p>
      )}
      <Button variant="soft" onClick={resetDisplay}>
        <RotateCcw aria-hidden className="size-4 shrink-0" />
        表示を元に戻す
      </Button>
    </div>
  )
}
