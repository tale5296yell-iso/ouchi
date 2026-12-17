import { useEffect, useId, useState } from 'react'

import { api } from '@/lib/api'
import { reminderOptions } from './reminder'

const field = 'min-h-11 rounded-xl border border-ink/20 bg-white px-3'

/** 通知の時間を選ぶ（値は親が持つ） */
export function ReminderSelect({
  allDay,
  value,
  onChange,
  disabled,
}: {
  allDay: boolean
  value: number | null
  onChange: (v: number | null) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-bold">
        自分への通知
      </label>
      <select
        id={id}
        className={field}
        disabled={disabled}
        value={value === null ? '' : String(value)}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      >
        {reminderOptions(allDay, value).map((o) => (
          <option key={String(o.value)} value={o.value === null ? '' : String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="text-ink/70 text-sm">
        通知の文には件名を出しません。繰り返しの予定は毎回届きます。
      </span>
    </div>
  )
}

/** 家族の予定の詳細で、自分の分の通知を決める（選ぶとすぐ保存） */
export function ReminderPicker({ eventId, allDay }: { eventId: string; allDay: boolean }) {
  const [value, setValue] = useState<number | null | undefined>(undefined)
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    api<{ minutesBefore: number | null }>(`/notify/reminders/${eventId}`)
      .then((r) => live && setValue(r.minutesBefore))
      .catch(() => live && setMessage('通知の設定を読めませんでした'))
    return () => {
      live = false
    }
  }, [eventId])
  if (value === undefined) return message ? <p className="text-sm">{message}</p> : null
  return (
    <div className="flex flex-col gap-1">
      <ReminderSelect
        allDay={allDay}
        value={value}
        onChange={async (v) => {
          const before = value
          setValue(v)
          setMessage(null)
          try {
            await api(`/notify/reminders/${eventId}`, { method: 'PUT', body: { minutesBefore: v } })
            setMessage('保存しました')
          } catch (e) {
            setValue(before)
            setMessage(`保存できませんでした（${(e as Error).message}）`)
          }
        }}
      />
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  )
}
