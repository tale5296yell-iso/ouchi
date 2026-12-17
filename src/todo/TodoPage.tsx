import {
  CalendarDays,
  Check,
  History,
  ListChecks,
  Lock,
  Plus,
  Repeat as RepeatIcon,
  User,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { ApiError, api } from '@/lib/api'
import type { Member } from '@/schedule/types'
import { dueLabel, GROUP_LABELS, type Groups, groupTodos } from './group'
import { TodoForm } from './TodoForm'
import { TodoHistory } from './TodoHistory'
import { PRIORITIES, REPEAT_LABELS, type Todo } from './types'

/*
 * Todo のタブ（PR 3-2）。一覧（期限ごと）、追加・編集、完了のアニメーション、完了履歴。
 * 家族の個人用の Todo はサーバーが出さない（server/todos/share.ts）。
 */

type Data =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; todos: Todo[]; members: Member[] }

type View = { kind: 'list' } | { kind: 'form'; todo?: Todo } | { kind: 'history' }

const nowSec = () => Math.floor(Date.now() / 1000)

export function TodoPage() {
  const [data, setData] = useState<Data>({ status: 'loading' })
  const [view, setView] = useState<View>({ kind: 'list' })
  const [reload, setReload] = useState(0)
  const [popped, setPopped] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    void reload
    let alive = true
    Promise.all([api<{ todos: Todo[] }>('/todos'), api<{ members: Member[] }>('/family')])
      .then(([t, f]) => alive && setData({ status: 'ok', todos: t.todos, members: f.members }))
      .catch(
        (e: unknown) =>
          alive &&
          setData({
            status: 'error',
            message: e instanceof ApiError ? e.message : 'うまくいきませんでした',
          }),
      )
    return () => {
      alive = false
    }
  }, [reload])

  // 画面に戻ったとき（翌朝の PWA など）は、回が変わっているかもしれないので取り直す
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setReload((n) => n + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const members = data.status === 'ok' ? data.members : []
  const back = () => {
    setView({ kind: 'list' })
    setReload((n) => n + 1)
  }

  if (view.kind === 'form') {
    return (
      <TodoForm
        todo={view.todo}
        members={members}
        onDone={back}
        onCancel={() => setView({ kind: 'list' })}
      />
    )
  }
  if (view.kind === 'history') {
    return <TodoHistory members={members} onBack={() => setView({ kind: 'list' })} />
  }

  const toggle = async (t: Todo) => {
    setError('')
    if (!t.done) setPopped(t.id)
    try {
      // 保存の前に最新の回を確かめる（古い回のキーで、前日の完了を書き換えないため）
      const latest = await api<{ todos: Todo[] }>('/todos')
      const cur = latest.todos.find((x) => x.id === t.id)
      if (!cur || cur.occurrenceKey !== t.occurrenceKey || Boolean(cur.done) !== Boolean(t.done)) {
        setPopped(null)
        setReload((n) => n + 1)
        setError('やることが更新されていました。もう一度確かめてください。')
        return
      }
      await api(`/todos/${t.id}/${t.done ? 'undo' : 'complete'}`, {
        method: 'POST',
        body: { key: t.occurrenceKey },
      })
      // チェックが弾んでから、完了の所へ移す
      setTimeout(() => {
        setPopped(null)
        setReload((n) => n + 1)
      }, 450)
    } catch (e) {
      setPopped(null)
      setError(
        e instanceof ApiError && e.status === 0
          ? '通信がありません。通信が戻ったら、もう一度押してください。'
          : e instanceof ApiError
            ? e.message
            : 'うまくいきませんでした',
      )
    }
  }

  const groups = data.status === 'ok' ? groupTodos(data.todos, nowSec()) : null

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setView({ kind: 'form' })}
          disabled={data.status !== 'ok'}
          className="inline-flex min-h-11 items-center gap-1 px-1 font-bold text-todo-strong disabled:opacity-40"
        >
          <Plus aria-hidden className="size-5" />
          やることを追加
        </button>
        <button
          type="button"
          onClick={() => setView({ kind: 'history' })}
          className="inline-flex min-h-11 items-center gap-1 px-1 text-todo-strong"
        >
          <History aria-hidden className="size-5" />
          完了履歴
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-todo/10 p-3">
          {error}
        </p>
      )}
      {data.status === 'loading' && <p className="text-ink/70">読み込んでいます…</p>}
      {data.status === 'error' && (
        <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
          <p role="alert">やることを読み込めませんでした。{data.message}</p>
          <button
            type="button"
            onClick={() => setReload((n) => n + 1)}
            className="min-h-11 self-start rounded-xl border border-ink/20 px-4 font-bold"
          >
            もう一度
          </button>
        </div>
      )}
      {groups && data.status === 'ok' && data.todos.length === 0 && (
        <p className="rounded-2xl bg-white p-4 text-ink/70 shadow-sm">やることはありません。</p>
      )}
      {groups &&
        (Object.keys(GROUP_LABELS) as (keyof Groups)[])
          .filter((k) => groups[k].length > 0)
          .map((k) => (
            <section key={k} aria-labelledby={`todo-${k}`} className="flex flex-col gap-2">
              <h2
                id={`todo-${k}`}
                className={`text-lg ${k === 'overdue' ? 'text-todo-strong' : ''}`}
              >
                {GROUP_LABELS[k]}（{groups[k].length}）
              </h2>
              <ul className="flex flex-col gap-2">
                {groups[k].map((t) => (
                  <li key={t.id}>
                    <TodoRow
                      todo={t}
                      members={members}
                      popped={popped === t.id}
                      onToggle={() => void toggle(t)}
                      onOpen={() => setView({ kind: 'form', todo: t })}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
    </>
  )
}

function TodoRow({
  todo: t,
  members,
  popped,
  onToggle,
  onOpen,
}: {
  todo: Todo
  members: Member[]
  popped: boolean
  onToggle: () => void
  onOpen: () => void
}) {
  const done = Boolean(t.done) || popped
  const assignee = members.find((m) => m.id === t.assigneeMemberId)
  const doneBy = members.find((m) => m.id === t.done?.by)
  const sub = t.items.length ? `${t.items.filter((i) => i.done).length}/${t.items.length}` : ''
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-white p-3 shadow-sm">
      <button
        type="button"
        onClick={onToggle}
        aria-label={t.done ? `「${t.title}」の完了を取り消す` : `「${t.title}」を完了にする`}
        aria-pressed={Boolean(t.done)}
        className="grid size-11 shrink-0 place-items-center"
      >
        <span
          className={`grid size-7 place-items-center rounded-full border-2 transition-colors ${
            done ? 'border-todo-strong bg-todo-strong text-white' : 'border-ink/30'
          } ${popped ? 'todo-pop' : ''}`}
        >
          {done && <Check aria-hidden className="size-5" strokeWidth={3} />}
        </span>
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-1 text-left">
        <p
          className={`line-clamp-2 break-words font-bold transition-colors ${
            done ? 'text-ink/50 line-through' : ''
          }`}
        >
          {t.priority >= 2 && (
            <span
              className={`mr-1 rounded px-1.5 text-xs ${
                t.priority === 3
                  ? 'bg-todo-strong text-white'
                  : 'border border-todo-strong text-todo-strong'
              }`}
            >
              {PRIORITIES[t.priority]}
            </span>
          )}
          {t.title}
        </p>
        <p className="flex flex-wrap items-center gap-x-2 text-ink/70 text-sm">
          {t.dueAt !== null && <span>{dueLabel(t.dueAt)}</span>}
          {t.repeat && (
            <span className="inline-flex items-center gap-0.5">
              <RepeatIcon aria-hidden className="size-3" />
              {REPEAT_LABELS[t.repeat]}
            </span>
          )}
          {t.kind === 'personal' && (
            <span className="inline-flex items-center gap-0.5">
              <Lock aria-hidden className="size-3" />
              自分だけ
            </span>
          )}
          {assignee && (
            <span className="inline-flex items-center gap-0.5">
              <User aria-hidden className="size-3" />
              {assignee.displayName}
            </span>
          )}
          {sub && (
            <span className="inline-flex items-center gap-0.5">
              <ListChecks aria-hidden className="size-3" />
              {sub}
            </span>
          )}
          {t.eventTitle && (
            <span className="inline-flex min-w-0 items-center gap-0.5">
              <CalendarDays aria-hidden className="size-3 shrink-0" />
              <span className="truncate">予定：{t.eventTitle}</span>
            </span>
          )}
          {t.done && doneBy && <span>{doneBy.displayName}が完了</span>}
        </p>
      </button>
    </div>
  )
}
