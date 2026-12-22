import { Backpack, Check, Luggage, Music, Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ApiError, api } from '@/lib/api'
import { dateInput, dayLabel, ymdOf } from '@/schedule/date'
import type { DetailedEvent } from '@/schedule/types'
import { Button, Note } from '@/ui/ui'
import { type PrepTarget, prepHeaders } from './formPrep'
import { usePackingScope } from './PackingScope'

const kits = [
  { name: 'お出かけ', icon: Backpack, items: ['水筒', 'タオル', 'お弁当', '帽子', 'おやつ'] },
  { name: '旅行', icon: Luggage, items: ['着替え', 'パジャマ', '歯ブラシ', '充電器', '常備薬'] },
  { name: '習い事', icon: Music, items: ['水筒', 'タオル', '着替え', '連絡帳', '上履き'] },
]

type Item = PrepTarget & {
  id: string
  kind: 'item' | 'lunch' | 'submit'
  memberId: string | null
  title: string
  checked: boolean
}

type List = {
  events: (PrepTarget & { ambiguous: boolean; title: string; allDay: boolean })[]
  items: Item[]
}
type Selection = { target: PrepTarget; items: Item[] }

type Props = { event: DetailedEvent; canEdit: boolean }

type Scope = NonNullable<ReturnType<typeof usePackingScope>>
// 所属が変わったら、開いているすべての予定から品物を消す。
const listeners = new Set<(viewer: string) => void>()

function scopeChanged(e: unknown) {
  // 所属変更・権限の変更・セッション切れはいずれも再確認する。
  return e instanceof ApiError && (e.status === 401 || e.status === 403)
}

export function EventPacking({ event, canEdit }: Props) {
  const scope = usePackingScope()
  // 登録者本人の非公開の予定からも、家族向けの準備を出さない。
  if (event.visibility !== 'full') return null
  if (!scope) return <p role="alert">ログイン状態を確認してください。</p>
  const viewer = JSON.stringify([scope.userId, scope.memberId, scope.familyId])
  return (
    <Packing
      key={JSON.stringify([viewer, event.id, event.startAt, event.title, event.allDay, canEdit])}
      viewer={viewer}
      scope={scope}
      event={event}
      canEdit={canEdit}
    />
  )
}

function Packing({ event, canEdit, scope, viewer }: Props & { scope: Scope; viewer: string }) {
  const { userId, memberId, familyId, onMismatch } = scope
  const headers = useMemo(
    () => prepHeaders({ userId, memberId, familyId }),
    [userId, memberId, familyId],
  )
  const [denied, setDenied] = useState(false)
  const date = dateInput(event.startAt)
  const [selection, setSelection] = useState<Selection>()
  const request = useRef(0)
  const [readError, setReadError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // 共有済みの件名に応じて開くセットだけを変える。追加する品は必ず本人が選ぶ。
  const [kit, setKit] = useState(() => {
    if (/中止|延期|キャンセル/.test(event.title)) return 0
    if (/旅行|帰省|お泊まり/.test(event.title)) return 1
    return /習い事|レッスン|スイミング|ピアノ教室/.test(event.title) ? 2 : 0
  })
  const [picked, setPicked] = useState<string[]>([])
  const [custom, setCustom] = useState('')
  const [adding, setAdding] = useState<boolean | null>(null)
  useEffect(() => {
    const clear = (source: string) => {
      if (source !== viewer) return
      request.current++
      setDenied(true)
      setSelection(undefined)
      setPicked([])
      setCustom('')
    }
    listeners.add(clear)
    return () => {
      listeners.delete(clear)
      request.current++
    }
  }, [viewer])

  const deny = useCallback(() => {
    for (const listener of listeners) listener(viewer)
    onMismatch?.()
  }, [viewer, onMismatch])

  const { id: eventId, startAt, title, allDay } = event
  const show = useCallback(
    ({ events, items }: List) => {
      const matches = events.filter((e) => e.eventId === eventId && e.startAt === startAt)
      const current = matches[0]
      if (matches.length > 1 || current?.ambiguous) {
        setSelection(undefined)
        setReadError('同じ予定の開始時刻が重なっています。時刻をずらしてから準備してください。')
        return
      }
      if (!current?.token || current.title !== title || current.allDay !== allDay) {
        setSelection(undefined)
        setReadError('対象の回を確認できません。予定を読み直してください。')
        return
      }
      const common = items.filter(
        (i) =>
          i.eventId === eventId &&
          i.startAt === startAt &&
          i.memberId === null &&
          i.kind !== 'submit',
      )
      setSelection({ target: { eventId, startAt, token: current.token }, items: common })
      setPicked((prev) => prev.filter((name) => !common.some((i) => i.title === name)))
      setAdding((prev) => prev ?? common.length === 0)
    },
    [eventId, startAt, title, allDay],
  )

  const load = useCallback(async () => {
    const id = ++request.current
    setBusy(false)
    setSelection(undefined)
    setReadError(navigator.onLine ? '' : '通信が戻ったらもう一度お試しください。')
    if (denied || document.hidden || !navigator.onLine) return
    try {
      const response = await api<List>(`/prep/event-items?date=${date}`, { headers })
      if (id === request.current) show(response)
    } catch (e) {
      if (id !== request.current) return
      if (scopeChanged(e)) return deny()
      setReadError('持ち物を読み込めませんでした。')
    }
  }, [denied, date, headers, show, deny])

  useEffect(() => {
    const clear = () => {
      request.current++
      setSelection(undefined)
      setError('')
      setReadError('通信が戻ったらもう一度お試しください。')
    }
    const resume = () => (document.hidden ? clear() : void load())
    void load()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('offline', clear)
    window.addEventListener('online', load)
    return () => {
      request.current++
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('offline', clear)
      window.removeEventListener('online', load)
    }
  }, [load])

  if (denied) return <p role="alert">ログイン状態を確認してください。</p>
  if (!selection)
    return readError ? (
      <div className="flex flex-col gap-2">
        <p role="alert">{readError}</p>
        <Button variant="soft" onClick={load}>
          もう一度読み込む
        </Button>
      </div>
    ) : (
      <Note>持ち物を読み込んでいます…</Note>
    )

  const { items, target } = selection
  const existing = new Set(items.map((i) => i.title))
  const manual = custom.trim()
  const duplicate = existing.has(manual) || picked.includes(manual)
  const pending = manual && !duplicate ? [...picked, manual] : picked
  const candidates = Array.from(new Set([...kits[kit].items, ...picked])).filter(
    (t) => !existing.has(t),
  )

  async function save(item?: Item) {
    if (busy || document.hidden || !navigator.onLine) return
    if (!item && (!canEdit || !pending.length)) return
    const id = ++request.current
    setBusy(true)
    setError('')
    try {
      if (item) {
        const checked = !item.checked
        await api(`/prep/event-items/${item.id}`, {
          method: 'PATCH',
          headers,
          body: { checked, token: item.token },
        })
        if (id !== request.current) return
        setSelection({
          target,
          items: items.map((i) => (i.id === item.id ? { ...i, checked } : i)),
        })
      } else {
        const response = await api<List>('/prep/event-items', {
          method: 'POST',
          headers,
          body: { date, titles: pending, target },
        })
        if (id !== request.current) return
        show(response)
        setPicked([])
        setCustom('')
        setAdding(false)
      }
    } catch (e) {
      if (id !== request.current) return
      if (scopeChanged(e)) return deny()
      const invalid = e instanceof ApiError && e.status === 400
      setError(invalid ? e.message : '変更を確認できません。最新の内容をご確認ください。')
      if (!invalid) void load()
    } finally {
      if (id === request.current) setBusy(false)
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 className="font-bold">
          {date !== dateInput(event.endAt - 1) && '初日・'}
          {dayLabel(ymdOf(event.startAt))}の持ち物
        </h3>
        <Note>この回の家族共通の品です。予定日を変えると持ち物も移ります。</Note>
      </div>
      {items.length > 0 ? (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li key={item.id}>
              <label className="flex min-h-11 items-center gap-2 py-1">
                <input
                  type="checkbox"
                  className="ui-check"
                  checked={item.checked}
                  disabled={busy}
                  onChange={() => save(item)}
                />
                <span
                  className={`min-w-0 break-words ${item.checked ? 'text-muted-foreground line-through' : ''}`}
                >
                  {item.title}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        !canEdit && <Note>まだ持ち物はありません。</Note>
      )}
      {canEdit &&
        (!adding ? (
          <Button variant="soft" block onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            持ち物を追加
          </Button>
        ) : (
          <fieldset className="flex min-w-0 flex-col gap-3" disabled={busy}>
            <legend className="mb-2 font-bold">持っていくものを選ぶ</legend>
            <div className="flex flex-wrap gap-1 rounded-2xl bg-(--tab-selected) p-1">
              {kits.map(({ name, icon: Icon }, index) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={kit === index}
                  onClick={() => setKit(index)}
                  className="inline-flex min-h-11 grow items-center justify-center gap-1 rounded-xl px-1 text-sm aria-pressed:bg-card aria-pressed:font-bold aria-pressed:text-schedule-strong"
                >
                  <Icon className="size-4" aria-hidden />
                  {name}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {candidates.length ? (
                candidates.map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={picked.includes(name)}
                    onClick={() =>
                      setPicked((prev) =>
                        prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name],
                      )
                    }
                    className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border px-3 text-sm aria-pressed:border-schedule-strong aria-pressed:bg-(--tab-selected) aria-pressed:text-schedule-strong"
                  >
                    {picked.includes(name) ? (
                      <Check aria-hidden className="size-4" />
                    ) : (
                      <Plus aria-hidden className="size-4" />
                    )}
                    {name}
                  </button>
                ))
              ) : (
                <Note>このセットの品はすべて追加済みです。</Note>
              )}
            </div>
            <input
              aria-label="ほかの持ち物"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="ほかの持ち物を入力"
              maxLength={60}
              className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3"
            />
            {duplicate && <Note>同じ持ち物は1つにまとめます。</Note>}
            <Button block onClick={() => save()} disabled={!pending.length || busy}>
              {busy
                ? '保存中…'
                : pending.length
                  ? `${pending.length}点をこの予定に追加`
                  : 'この予定に追加'}
            </Button>
            {items.length > 0 && (
              <Button
                block
                variant="plain"
                onClick={() => {
                  setPicked([])
                  setCustom('')
                  setAdding(false)
                  setError('')
                }}
              >
                追加をやめる
              </Button>
            )}
          </fieldset>
        ))}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  )
}
