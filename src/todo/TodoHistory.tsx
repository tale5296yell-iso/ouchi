import { ChevronRight, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { ApiError, api } from '@/lib/api'
import { DAY, dayLabel, hhmm, parseDate, startOfDay, ymdOf } from '@/schedule/date'
import type { Member } from '@/schedule/types'
import type { HistoryRow, Todo } from './types'

/** 完了履歴（PR 3-2）。件名と日付で探す。個人用は本人の物だけ（サーバーが絞る） */
export function TodoHistory({
  members,
  onBack,
  todos,
  isChild,
  reload,
  onRestore,
  restoring,
  onOpen,
}: {
  members: Member[]
  onBack: () => void
  todos: Todo[]
  isChild: boolean
  reload: number
  onRestore: (row: HistoryRow) => void
  restoring: boolean
  onOpen: (todo: Todo) => void
}) {
  const [q, setQ] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [rows, setRows] = useState<HistoryRow[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    void reload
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
  }, [q, from, to, reload])

  // 過去の回は記録だけを残す。編集・取り消しは現在の回の完了と一致したときだけ。
  const current = new Map(
    todos
      .filter((t) => t.done && (t.kind === 'personal' ? t.mine : !isChild))
      .map((t) => [t.id, t]),
  )
  const name = (id: string | null) => members.find((m) => m.id === id)?.displayName ?? ''

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl text-todo-strong">完了履歴</h2>
      <label className="flex flex-col gap-1">
        <span className="font-bold">件名で探す</span>
        <input
          type="search"
          className="min-h-11 min-w-0 max-w-full rounded-xl border border-input bg-card px-3"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm">この日から</span>
          <input
            type="date"
            className="min-h-11 min-w-0 max-w-full rounded-xl border border-input bg-card px-3"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">この日まで</span>
          <input
            type="date"
            className="min-h-11 min-w-0 max-w-full rounded-xl border border-input bg-card px-3"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>
      {error && <p role="alert">履歴を読み込めませんでした。{error}</p>}
      {rows && rows.length === 0 && (
        <p className="rounded-2xl bg-card p-4 text-ink/70 shadow-sm">見つかりませんでした。</p>
      )}
      {rows && rows.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => {
            const t = current.get(r.todoId)
            const canRestore =
              t &&
              t.occurrenceKey === r.occurrenceKey &&
              t.done?.at === r.completedAt &&
              t.done.by === r.completedBy
            return (
              <li key={`${r.todoId}:${r.occurrenceKey}`} className="ui-card p-4">
                {canRestore ? (
                  <button
                    type="button"
                    onClick={() => onOpen(t)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 text-left font-bold"
                  >
                    <span className="wrap-anywhere">{r.title}</span>
                    <ChevronRight aria-hidden className="size-4 shrink-0" />
                  </button>
                ) : (
                  <p className="wrap-anywhere font-bold">{r.title}</p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <p className="wrap-anywhere text-ink/70 text-sm">
                    {dayLabel(ymdOf(r.completedAt))} {hhmm(r.completedAt)} {name(r.completedBy)}
                  </p>
                  {canRestore && (
                    <button
                      type="button"
                      aria-label={`「${r.title}」を未完了に戻す`}
                      disabled={restoring}
                      onClick={() => onRestore(r)}
                      className="ml-auto flex min-h-11 items-center gap-1 text-sm font-semibold text-todo-strong disabled:opacity-50"
                    >
                      <Undo2 aria-hidden size={16} />
                      未完了に戻す
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <button
        type="button"
        onClick={onBack}
        className="min-h-11 rounded-xl border border-input font-bold"
      >
        もどる
      </button>
    </section>
  )
}
