import { Trash2 } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Photos } from '@/attach/Photos'
import { MemberAvatar } from '@/home/MemberAvatar'
import { ApiError, api } from '@/lib/api'
import {
  DAY,
  dateInput,
  fromInputs,
  hhmm,
  parseDate,
  startOfDay,
  timeInput,
  ymdOf,
} from '@/schedule/date'
import type { Member } from '@/schedule/types'
import { type EventView, isDetailed } from '@/schedule/types'
import { END_OF_DAY } from './group'
import {
  KIND_LABELS,
  PRIORITIES,
  REPEAT_LABELS,
  type Repeat,
  type Todo,
  type TodoKind,
} from './types'

/*
 * Todo の追加・編集（PR 3-2）。
 * - 通信が無いときは保存せず、入力を残す。サーバーのエラーも入力を保ってもう一度
 * - 版の不一致（409）は上書きせず、最新で編集し直せる
 * - 期限は日付だけでもよい（その日の 23:59 として持つ）
 */

type Draft = {
  title: string
  kind: TodoKind
  assigneeMemberId: string
  priority: number
  dueDate: string
  dueTime: string
  repeat: Repeat | ''
  memo: string
  showOnCalendar: boolean
  items: { id?: string; title: string; done: boolean }[]
  eventId: string
}

function draftOf(t?: Todo): Draft {
  if (!t) {
    return {
      title: '',
      kind: 'shared',
      assigneeMemberId: '',
      priority: 1,
      dueDate: '',
      dueTime: '',
      repeat: '',
      memo: '',
      showOnCalendar: false,
      items: [],
      eventId: '',
    }
  }
  const dayStart = t.dueAt !== null ? startOfDay(ymdOf(t.dueAt)) : 0
  return {
    title: t.title,
    kind: t.kind,
    assigneeMemberId: t.assigneeMemberId ?? '',
    priority: t.priority,
    dueDate: t.dueAt !== null ? dateInput(t.dueAt) : '',
    dueTime: t.dueAt !== null && t.dueAt - dayStart !== END_OF_DAY ? timeInput(t.dueAt) : '',
    repeat: t.repeat ?? '',
    memo: t.memo ?? '',
    showOnCalendar: t.showOnCalendar,
    items: t.items.map((i) => ({ ...i })),
    eventId: t.eventId ?? '',
  }
}

function toBody(d: Draft, original?: Todo): Record<string, unknown> | string {
  if (!d.title.trim()) return '件名を入れてください'
  if (d.kind === 'assigned' && !d.assigneeMemberId) return '担当者を選んでください'
  let dueAt: number | null = null
  if (d.dueDate) {
    dueAt = fromInputs(d.dueDate, d.dueTime || '23:59')
    if (dueAt === null) return '期限を確かめてください'
  } else if (d.dueTime) {
    return '期限の日付も入れてください'
  }
  if (d.showOnCalendar && dueAt === null) return 'カレンダーに出すには、期限の日付を入れてください'
  const items = d.items.filter((i) => i.title.trim())
  return {
    title: d.title.trim(),
    kind: d.kind,
    assigneeMemberId: d.kind === 'assigned' ? d.assigneeMemberId : null,
    priority: d.priority,
    dueAt,
    repeat: d.repeat || null,
    memo: d.memo.trim() || null,
    showOnCalendar: d.showOnCalendar,
    items: items.map((i) => ({ ...i, title: i.title.trim() })),
    // 紐づけは変えたときだけ送る（自分に見えない紐づけを、家族の編集で外さない）
    ...((d.eventId || null) !== (original?.eventId ?? null) ? { eventId: d.eventId || null } : {}),
  }
}

const field = 'ui-field'

export function TodoForm({
  todo,
  titleId,
  members,
  onDone,
  onCancel,
}: {
  todo?: Todo
  titleId?: string
  members: Member[]
  onDone: () => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(() => draftOf(todo))
  const [version, setVersion] = useState(todo?.version)
  const [error, setError] = useState('')
  const [latest, setLatest] = useState<Todo | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const id = useId()
  const assignee = members.find((m) => m.id === draft.assigneeMemberId)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  // 種類を変えられるのは作った本人だけ（サーバーも断る）
  const kindLocked = Boolean(todo && !todo.mine)

  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.status === 409) {
      setLatest((e.data.todo as Todo | undefined) ?? null)
      setError('ほかの端末で先に変わりました。上書きしていません。')
    } else if (e instanceof ApiError && e.status === 0) {
      setError('通信がありません。入力は残してあります。通信が戻ったら保存してください。')
    } else {
      const why = e instanceof ApiError ? e.message : 'うまくいきませんでした'
      setError(`保存できませんでした（${why}）。もう一度押してください。`)
    }
  }

  const save = async () => {
    const body = toBody(draft, todo)
    if (typeof body === 'string') {
      setError(body)
      return
    }
    setBusy(true)
    setError('')
    try {
      if (todo) {
        await api(`/todos/${todo.id}`, { method: 'PATCH', body: { ...body, version } })
      } else {
        await api('/todos', { method: 'POST', body })
      }
      onDone()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!todo) return
    setBusy(true)
    try {
      await api(`/todos/${todo.id}?version=${version}`, { method: 'DELETE' })
      onDone()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="todo-form flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <h2 id={titleId} className="text-xl text-todo-strong">
        {todo ? 'やることを変える' : 'やることを追加'}
      </h2>

      <label className="flex flex-col gap-1">
        <span className="font-bold">件名</span>
        <input
          className={field}
          value={draft.title}
          maxLength={100}
          onChange={(e) => set('title', e.target.value)}
        />
      </label>

      <fieldset className="flex flex-col gap-1" disabled={kindLocked}>
        <legend className="mb-1 font-bold">だれのやることか</legend>
        {(['shared', 'assigned', 'personal'] as const).map((k) => (
          <label key={k} className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name={`${id}-kind`}
              className="size-5"
              checked={draft.kind === k}
              onChange={() => set('kind', k)}
            />
            {KIND_LABELS[k]}
          </label>
        ))}
        {draft.kind === 'personal' && (
          <p className="text-ink/70 text-sm">家族には見えません（件数にも入りません）。</p>
        )}
        {kindLocked && (
          <p className="text-ink/70 text-sm">種類を変えられるのは、作った人だけです。</p>
        )}
      </fieldset>

      {draft.kind === 'assigned' && (
        <label className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-2 font-bold">
            担当者{assignee && <MemberAvatar member={assignee} />}
          </span>
          <select
            className={field}
            value={draft.assigneeMemberId}
            onChange={(e) => set('assigneeMemberId', e.target.value)}
          >
            <option value="">選んでください</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </select>
        </label>
      )}

      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-bold">優先度</legend>
        <div className="grid grid-cols-4 gap-1">
          {PRIORITIES.map((p, i) => (
            <label
              key={p}
              className={`grid min-h-11 place-items-center rounded-xl border ${
                draft.priority === i
                  ? 'border-todo-strong bg-todo-strong font-bold text-on-strong'
                  : 'border-input'
              }`}
            >
              <input
                type="radio"
                name={`${id}-priority`}
                className="sr-only"
                checked={draft.priority === i}
                onChange={() => set('priority', i)}
              />
              {p}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="todo-due grid grid-cols-2 gap-2">
        <legend className="mb-1 font-bold">期限（なくてもよい）</legend>
        <input
          type="date"
          aria-label="期限の日"
          className={field}
          value={draft.dueDate}
          onChange={(e) => set('dueDate', e.target.value)}
        />
        <input
          type="time"
          aria-label="期限の時刻"
          className={field}
          value={draft.dueTime}
          onChange={(e) => set('dueTime', e.target.value)}
        />
      </fieldset>

      <label className="flex flex-col gap-1">
        <span className="font-bold">繰り返し</span>
        <select
          className={field}
          value={draft.repeat}
          onChange={(e) => set('repeat', e.target.value as Repeat | '')}
        >
          <option value="">なし</option>
          {(Object.keys(REPEAT_LABELS) as Repeat[]).map((r) => (
            <option key={r} value={r}>
              {REPEAT_LABELS[r]}
            </option>
          ))}
        </select>
      </label>

      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="size-5"
          checked={draft.showOnCalendar}
          onChange={(e) => set('showOnCalendar', e.target.checked)}
        />
        カレンダーに出す（期限の日）
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-bold">サブタスク</legend>
        {draft.items.map((it, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: まだ ID の無い新しい行も並ぶ。並び替えはしない
          <div key={i} className="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label={`${it.title || 'サブタスク'}を済みにする`}
              className="size-5"
              checked={it.done}
              onChange={(e) =>
                set(
                  'items',
                  draft.items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)),
                )
              }
            />
            <input
              aria-label={`サブタスク${i + 1}`}
              className={field}
              value={it.title}
              maxLength={100}
              onChange={(e) =>
                set(
                  'items',
                  draft.items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)),
                )
              }
            />
            <button
              type="button"
              aria-label={`サブタスク${i + 1}を消す`}
              className="grid size-11 shrink-0 place-items-center text-muted-foreground"
              onClick={() =>
                set(
                  'items',
                  draft.items.filter((_, j) => j !== i),
                )
              }
            >
              <Trash2 aria-hidden className="size-5" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => set('items', [...draft.items, { title: '', done: false }])}
          className="min-h-11 self-start rounded-xl border border-input px-4"
        >
          サブタスクを足す
        </button>
      </fieldset>

      <EventPicker draft={draft} todo={todo} onChange={(v) => set('eventId', v)} />

      <label className="flex flex-col gap-1">
        <span className="font-bold">メモ</span>
        <textarea
          className={`${field} min-h-24 py-2`}
          value={draft.memo}
          maxLength={1000}
          onChange={(e) => set('memo', e.target.value)}
        />
      </label>

      {todo && draft.kind !== todo.kind ? (
        <p className="text-ink/70 text-sm">
          共有範囲を変えました。写真は、保存した後に開き直すと足せます。
        </p>
      ) : todo ? (
        <Photos parentType="todo" parentId={todo.id} />
      ) : (
        <p className="text-ink/70 text-sm">写真は、保存した後に開き直すと足せます。</p>
      )}

      <div className="todo-save flex flex-col gap-2">
        {error && (
          <div role="alert" className="flex flex-col gap-2 rounded-xl bg-todo/10 p-3">
            <p>{error}</p>
            {latest && (
              <button
                type="button"
                className="min-h-11 self-start rounded-xl border border-input bg-card px-4 font-bold"
                onClick={() => {
                  setDraft(draftOf(latest))
                  setVersion(latest.version)
                  setLatest(null)
                  setError('')
                }}
              >
                最新の内容で編集し直す
              </button>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || latest !== null}
          className="min-h-12 rounded-xl bg-todo-strong font-bold text-on-strong disabled:opacity-50"
        >
          {busy ? '保存しています…' : '保存する'}
        </button>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={onCancel}
        className="min-h-11 rounded-xl border border-input font-bold"
      >
        やめる
      </button>
      {todo &&
        (confirmDelete ? (
          <div className="flex flex-col gap-2 rounded-xl border border-todo/40 p-3">
            <p>このやることを消しますか？</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void remove()}
                className="min-h-11 rounded-xl bg-todo-strong px-4 font-bold text-on-strong"
              >
                消す
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-11 rounded-xl border border-input px-4"
              >
                消さない
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="min-h-11 self-start px-1 text-todo-strong underline"
          >
            このやることを消す
          </button>
        ))}
    </form>
  )
}

/** 「予定に紐づける」：期限の日（無ければ今日）の、内容まで見える予定から選ぶ */
function EventPicker({
  draft,
  todo,
  onChange,
}: {
  draft: Draft
  todo?: Todo
  onChange: (eventId: string) => void
}) {
  const day = parseDate(draft.dueDate) ?? ymdOf(Math.floor(Date.now() / 1000))
  const from = startOfDay(day)
  const [events, setEvents] = useState<{ id: string; label: string }[]>([])
  useEffect(() => {
    let alive = true
    api<{ events: EventView[] }>(`/events?from=${from}&to=${from + DAY}`)
      .then((r) => {
        if (!alive) return
        const seen = new Set<string>()
        setEvents(
          r.events
            .filter(isDetailed)
            .filter((e) => {
              if (seen.has(e.id)) return false
              seen.add(e.id)
              return true
            })
            .map((e) => ({ id: e.id, label: `${e.allDay ? '終日' : hhmm(e.startAt)} ${e.title}` })),
        )
      })
      .catch(() => alive && setEvents([]))
    return () => {
      alive = false
    }
  }, [from])
  const current =
    todo?.eventId && !events.some((e) => e.id === todo.eventId)
      ? [{ id: todo.eventId, label: todo.eventTitle ?? '今の予定' }]
      : []
  return (
    <label className="flex flex-col gap-1">
      <span className="font-bold">予定に紐づける</span>
      <select className={field} value={draft.eventId} onChange={(e) => onChange(e.target.value)}>
        <option value="">紐づけない</option>
        {[...current, ...events].map((e) => (
          <option key={e.id} value={e.id}>
            {e.label}
          </option>
        ))}
      </select>
      <span className="text-ink/70 text-sm">
        {dateInput(from).replaceAll('-', '/')} の予定から選べます（期限の日を変えると変わります）。
      </span>
    </label>
  )
}
