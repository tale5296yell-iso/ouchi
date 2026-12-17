import { useEffect, useState } from 'react'

import { ApiError, api } from '@/lib/api'
import { DAY, dayLabel, hhmm, parseDate, startOfDay, ymdOf } from '@/schedule/date'
import type { Member } from '@/schedule/types'
import type { HistoryRow } from './types'

/** 完了履歴（PR 3-2）。件名と日付で探す。個人用は本人の物だけ（サーバーが絞る） */
export function TodoHistory({ members, onBack }: { members: Member[]; onBack: () => void }) {
  const [q, setQ] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [rows, setRows] = useState<HistoryRow[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    const params = new URLSearchParams()
    if (q.trim()) params.set('q', q.trim())
    const f = parseDate(from)
    const t = parseDate(to)
    if (f) params.set('from', String(startOfDay(f)))
    if (t) params.set('to', String(startOfDay(t) + DAY))
    const timer = setTimeout(() => {
      api<{ history: HistoryRow[] }>(`/todos/history?${params}`)
        .then((r) => {
          if (!alive) return
          setRows(r.history)
          setError('')
        })
        .catch((e: unknown) => {
          if (!alive) return
          setError(e instanceof ApiError ? e.message : 'うまくいきませんでした')
        })
    }, 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [q, from, to])

  const name = (id: string | null) => members.find((m) => m.id === id)?.displayName ?? ''

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl text-todo-strong">完了履歴</h2>
      <label className="flex flex-col gap-1">
        <span className="font-bold">件名で探す</span>
        <input
          type="search"
          className="min-h-11 rounded-xl border border-ink/20 bg-white px-3"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm">この日から</span>
          <input
            type="date"
            className="min-h-11 rounded-xl border border-ink/20 bg-white px-3"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">この日まで</span>
          <input
            type="date"
            className="min-h-11 rounded-xl border border-ink/20 bg-white px-3"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>
      {error && <p role="alert">履歴を読み込めませんでした。{error}</p>}
      {rows && rows.length === 0 && (
        <p className="rounded-2xl bg-white p-4 text-ink/70 shadow-sm">見つかりませんでした。</p>
      )}
      {rows && rows.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li
              key={`${r.todoId}:${r.occurrenceKey}`}
              className="rounded-2xl bg-white p-3 shadow-sm"
            >
              <p className="break-words font-bold">{r.title}</p>
              <p className="text-ink/70 text-sm">
                {dayLabel(ymdOf(r.completedAt))} {hhmm(r.completedAt)} {name(r.completedBy)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={onBack}
        className="min-h-11 rounded-xl border border-ink/20 font-bold"
      >
        もどる
      </button>
    </section>
  )
}
