import {
  CalendarDays,
  Check,
  CircleCheck,
  ListChecks,
  Lock,
  Plus,
  Repeat as RepeatIcon,
  Undo2,
} from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import { cameFromHome, useSearch } from '@/app/usePath'
import { MemberAvatar } from '@/home/MemberAvatar'
import { ApiError, api } from '@/lib/api'
import { DAY, startOfDay, ymdOf } from '@/schedule/date'
import type { Member } from '@/schedule/types'
import { Sheet } from '@/ui/Sheet'
import { dueLabel, GROUP_LABELS, type Groups, groupTodos } from './group'
import { Postpone } from './Postpone'
import { TodayProgress } from './TodayProgress'
import { TodoForm } from './TodoForm'
import { TodoHistory } from './TodoHistory'
import { type HistoryRow, PRIORITIES, REPEAT_LABELS, type Todo } from './types'

/*
 * Todo のタブ（PR 3-2）。一覧（期限ごと）、追加・編集、完了のアニメーション、完了履歴。
 * 家族の個人用の Todo はサーバーが出さない（server/todos/share.ts）。
 */

type Data =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; todos: Todo[]; members: Member[]; today: number }

type View =
  | { kind: 'list' }
  | { kind: 'form'; todo?: Todo; fromHome?: boolean }
  | { kind: 'history' }

const nowSec = () => Math.floor(Date.now() / 1000)

export function TodoPage({ isChild = false }: { isChild?: boolean }) {
  const titleId = useId()
  const [data, setData] = useState<Data>({ status: 'loading' })
  const [view, setView] = useState<View>({ kind: 'list' })
  const [reload, setReload] = useState(0)
  const [pending, setPending] = useState<string[]>([])
  const [recent, setRecent] = useState<HistoryRow | null>(null)
  const [restoring, setRestoring] = useState(false)
  useEffect(() => {
    if (!recent) return
    const id = setTimeout(() => setRecent(null), 8000)
    return () => clearTimeout(id)
  }, [recent])
  const [error, setError] = useState('')

  const search = useSearch()
  useEffect(() => {
    if (new URLSearchParams(search).get('new') !== '1') return
    setView({ kind: 'form', fromHome: cameFromHome() })
    // ホームから来た印は残し、再読み込みで追加画面が開き直さないようにする。
    window.history.replaceState(window.history.state, '', '/todo')
  }, [search])

  useEffect(() => {
    void reload
    const today = startOfDay(ymdOf(nowSec()))
    let alive = true
    Promise.all([api<{ todos: Todo[] }>('/todos'), api<{ members: Member[] }>('/family')])
      .then(
        ([t, f]) => alive && setData({ status: 'ok', today, todos: t.todos, members: f.members }),
      )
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

  // 開いたまま日本の深夜を越えたときも、前の回を達成率に使わない。
  useEffect(() => {
    if (data.status !== 'ok') return
    const timer = setTimeout(
      () => {
        setData({ status: 'loading' })
        setReload((n) => n + 1)
      },
      Math.max(0, (data.today + DAY) * 1000 - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [data])

  // 画面に戻ったとき（翌朝の PWA など）は、回が変わっているかもしれないので取り直す
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setReload((n) => n + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const members = data.status === 'ok' ? data.members : []
  const closeForm = () => setView({ kind: 'list' })
  const back = () => {
    closeForm()
    setReload((n) => n + 1)
  }

  const restore = async (row: HistoryRow) => {
    if (restoring) return
    setRestoring(true)
    setError('')
    try {
      await api(`/todos/${row.todoId}/undo`, {
        method: 'POST',
        body: {
          key: row.occurrenceKey,
          completedAt: row.completedAt,
          completedBy: row.completedBy,
        },
      })
      setRecent((current) => (current === row ? null : current))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '未完了に戻せませんでした。')
      if (e instanceof ApiError && e.status === 409)
        setRecent((current) => (current === row ? null : current))
    } finally {
      setReload((n) => n + 1)
      setRestoring(false)
    }
  }

  if (view.kind === 'form' && view.todo) {
    return <TodoForm todo={view.todo} members={members} onDone={back} onCancel={closeForm} />
  }
  if (view.kind === 'history') {
    return (
      <>
        <ViewSwitch view="history" onChange={(v) => v === 'list' && back()} />
        {error && (
          <p role="alert" className="rounded-xl bg-todo/10 p-3">
            {error}
          </p>
        )}
        <TodoHistory
          members={members}
          onBack={back}
          reload={reload}
          todos={data.status === 'ok' ? data.todos : []}
          isChild={isChild}
          restoring={restoring}
          onRestore={restore}
          onOpen={(todo) => setView({ kind: 'form', todo })}
        />
      </>
    )
  }

  const complete = async (t: Todo) => {
    if (pending.includes(t.id)) return
    setError('')
    setPending((ids) => [...ids, t.id])
    try {
      // 保存の前に最新の回を確かめる（古い回のキーで、前日の完了を書き換えないため）
      const latest = await api<{ todos: Todo[] }>('/todos')
      const cur = latest.todos.find((x) => x.id === t.id)
      if (!cur || cur.occurrenceKey !== t.occurrenceKey || cur.done || cur.version !== t.version) {
        setReload((n) => n + 1)
        setError('やることが更新されていました。もう一度確かめてください。')
        return
      }
      const result = await api<{ already: boolean; completedAt: number; completedBy: string }>(
        `/todos/${t.id}/complete`,
        {
          method: 'POST',
          body: { key: t.occurrenceKey },
        },
      )
      // 保存の成功後に短いチェックの動きを終え、最後に自分が完了した分だけ取り消せるようにする。
      await new Promise((resolve) => setTimeout(resolve, 450))
      if (!result.already && result.completedAt) {
        setRecent({
          todoId: t.id,
          title: t.title,
          kind: t.kind,
          occurrenceKey: t.occurrenceKey,
          completedAt: result.completedAt,
          completedBy: result.completedBy,
        })
        setData((prev) =>
          prev.status !== 'ok'
            ? prev
            : {
                ...prev,
                todos: prev.todos.map((row) =>
                  row.id === t.id && row.occurrenceKey === t.occurrenceKey && !row.done
                    ? { ...row, done: { at: result.completedAt, by: result.completedBy } }
                    : row,
                ),
              },
        )
      }
      setReload((n) => n + 1)
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 0
          ? '通信がありません。通信が戻ったら、もう一度押してください。'
          : e instanceof ApiError
            ? e.message
            : 'うまくいきませんでした',
      )
    } finally {
      setPending((ids) => ids.filter((id) => id !== t.id))
    }
  }

  const groups = data.status === 'ok' ? groupTodos(data.todos, nowSec()) : null

  return (
    <>
      <ViewSwitch
        view="list"
        onChange={(v) => {
          if (v === 'history') {
            setError('')
            setRecent(null)
            setReload((n) => n + 1)
            setView({ kind: 'history' })
          }
        }}
      />

      {data.status === 'ok' && <TodayProgress todos={data.todos} start={data.today} />}
      {error && (
        <p role="alert" className="rounded-xl bg-todo/10 p-3">
          {error}
        </p>
      )}
      {data.status === 'loading' && <p className="text-ink/70">読み込んでいます…</p>}
      {data.status === 'error' && (
        <div className="flex flex-col gap-2 ui-card p-4">
          <p role="alert">やることを読み込めませんでした。{data.message}</p>
          <button
            type="button"
            onClick={() => setReload((n) => n + 1)}
            className="min-h-11 self-start rounded-xl border border-input px-4 font-bold"
          >
            もう一度
          </button>
        </div>
      )}
      {groups && data.status === 'ok' && groups.done.length === data.todos.length && (
        <p className="ui-card p-4 text-ink/70">
          {data.todos.length ? '未完了のやることはありません。' : 'やることはありません。'}
        </p>
      )}
      {groups &&
        data.status === 'ok' &&
        (Object.keys(GROUP_LABELS) as (keyof Groups)[])
          .filter((k) => k !== 'done' && groups[k].length > 0)
          .map((k) => (
            <section key={k} aria-labelledby={`todo-${k}`} className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <h2
                  id={`todo-${k}`}
                  className={`text-[1.1875rem] tracking-wide ${k === 'overdue' ? 'text-todo-strong' : ''}`}
                >
                  {GROUP_LABELS[k]}
                </h2>
                <span className="font-semibold text-sm text-todo-strong">{groups[k].length}件</span>
              </div>
              <ul className="ui-card">
                {groups[k].map((t) => (
                  <li key={t.id}>
                    <TodoRow
                      todo={t}
                      today={data.today}
                      isChild={isChild}
                      onReload={(message) => {
                        setError(message ?? '')
                        setReload((n) => n + 1)
                      }}
                      members={members}
                      popped={pending.includes(t.id)}
                      onToggle={() => void complete(t)}
                      onOpen={() => setView({ kind: 'form', todo: t })}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
      <div className="todo-add flex flex-col gap-2">
        {recent && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-2xl border border-border bg-card px-3 py-1 text-sm shadow-md"
          >
            <CircleCheck aria-hidden size={18} className="shrink-0 text-home-strong" />
            <span className="min-w-0 flex-1 truncate">{recent.title}</span>
            <span className="sr-only">を完了しました</span>
            <button
              type="button"
              className="flex min-h-11 shrink-0 items-center gap-1 font-bold text-todo-strong"
              disabled={restoring}
              onClick={() => void restore(recent)}
            >
              <Undo2 size={16} aria-hidden />
              元に戻す
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={() => setView({ kind: 'form' })}
          disabled={data.status !== 'ok'}
          className="inline-flex min-h-14 items-center justify-center gap-1.5 rounded-[0.9375rem] ui-todo-add font-bold text-on-strong shadow-sm disabled:opacity-40"
        >
          <Plus aria-hidden className="size-5" />
          やることを追加
        </button>
      </div>
      {view.kind === 'form' && (
        <Sheet
          open
          stickyActions
          reuseHistoryEntry={view.fromHome}
          labelledBy={titleId}
          tone="todo-sheet"
          onClose={closeForm}
        >
          <TodoForm
            titleId={titleId}
            members={members}
            onDone={view.fromHome ? closeForm : back}
            onCancel={closeForm}
          />
        </Sheet>
      )}
    </>
  )
}

function TodoRow({
  todo: t,
  members,
  popped,
  today,
  isChild,
  onReload,
  onToggle,
  onOpen,
}: {
  todo: Todo
  members: Member[]
  popped: boolean
  today: number
  isChild: boolean
  onReload: (message?: string) => void
  onToggle: () => void
  onOpen: () => void
}) {
  const editable = t.kind === 'personal' ? t.mine : !isChild
  const assignee = members.find((m) => m.id === t.assigneeMemberId)
  const sub = t.items.length ? `${t.items.filter((i) => i.done).length}/${t.items.length}` : ''
  return (
    <Postpone todo={t} today={today} isChild={isChild} checking={popped} onReload={onReload}>
      {(saving) => (
        <>
          <button
            type="button"
            onClick={onToggle}
            disabled={saving || popped || !editable}
            aria-label={`「${t.title}」を完了にする`}
            aria-pressed={popped}
            className="grid size-11 shrink-0 place-items-center"
          >
            <span
              className={`grid size-[1.4rem] place-items-center rounded-full border-[1.5px] transition-colors ${
                popped ? 'border-todo-strong bg-todo-strong text-on-strong' : 'border-input'
              } ${popped ? 'todo-pop' : ''}`}
            >
              {popped && <Check aria-hidden className="size-3.5" strokeWidth={3} />}
            </span>
          </button>
          <button
            type="button"
            onClick={onOpen}
            disabled={saving || popped}
            className="todo-title flex min-h-11 min-w-0 flex-1 items-start gap-2 py-2 text-left"
          >
            <span className="w-full min-w-0 flex-1">
              <p
                className={`line-clamp-2 wrap-anywhere transition-colors ${
                  popped ? 'text-muted-foreground line-through' : ''
                }`}
              >
                {t.priority >= 2 && (
                  <span
                    className={`mr-1 rounded px-1.5 text-xs ${
                      t.priority === 3
                        ? 'bg-todo-strong text-on-strong'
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
              </p>
            </span>
            <span className="todo-assignee inline-flex min-w-0 items-center gap-1 text-muted-foreground text-sm">
              {assignee ? (
                <>
                  <MemberAvatar member={assignee} />
                  <span className="wrap-anywhere">{assignee.displayName}</span>
                </>
              ) : t.kind === 'personal' ? (
                ''
              ) : (
                '家族'
              )}
            </span>
          </button>
        </>
      )}
    </Postpone>
  )
}

/** 未完了と完了履歴の切り替え（見本 03） */
function ViewSwitch({
  view,
  onChange,
}: {
  view: 'list' | 'history'
  onChange: (v: 'list' | 'history') => void
}) {
  return (
    <fieldset className="grid grid-cols-2 gap-1 rounded-[0.9rem] bg-(--tab-selected) p-1">
      <legend className="sr-only">表示</legend>
      {(
        [
          ['list', '未完了'],
          ['history', '完了履歴'],
        ] as const
      ).map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => onChange(v)}
          className={`min-h-10 rounded-[0.7rem] text-sm transition ${
            view === v
              ? 'bg-card font-bold text-todo-strong inset-ring inset-ring-current'
              : 'text-muted-foreground'
          }`}
        >
          {label}
        </button>
      ))}
    </fieldset>
  )
}
