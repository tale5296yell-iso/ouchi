import { Backpack, Check, Luggage, Music, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { ApiError, api } from '@/lib/api'
import { dateInput, dayLabel, ymdOf } from '@/schedule/date'
import type { DetailedEvent } from '@/schedule/types'
import { Button, Note } from '@/ui/ui'

const kits = [
  { name: 'お出かけ', icon: Backpack, items: ['水筒', 'タオル', 'お弁当', '帽子', 'おやつ'] },
  { name: '旅行', icon: Luggage, items: ['着替え', 'パジャマ', '歯ブラシ', '充電器', '常備薬'] },
  { name: '習い事', icon: Music, items: ['水筒', 'タオル', '着替え', '連絡帳', '上履き'] },
]

type Item = {
  id: string
  kind: 'item' | 'lunch' | 'submit'
  memberId: string | null
  title: string
  checked: boolean
}

type Props = { event: DetailedEvent; canEdit: boolean }

export function EventPacking({ event, canEdit }: Props) {
  // 登録者本人の非公開の予定からも、家族向けの準備を出さない。
  if (event.visibility !== 'full') return null
  return <Packing key={`${event.id}:${event.startAt}:${canEdit}`} event={event} canEdit={canEdit} />
}

function Packing({ event, canEdit }: Props) {
  const date = dateInput(event.startAt)
  const [items, setItems] = useState<Item[] | null>(null)
  const [reload, setReload] = useState(0)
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
  const mounted = useRef(false)
  useEffect(() => {
    void reload
    mounted.current = true
    let live = true
    api<{ items: Item[] }>(`/prep/items?date=${date}`)
      .then(({ items }) => {
        if (!live) return
        const common = items.filter((i) => i.memberId === null && i.kind !== 'submit')
        setItems(common)
        setPicked((prev) => prev.filter((name) => !common.some((i) => i.title === name)))
        setAdding((prev) => prev ?? common.length === 0)
      })
      .catch(() => {
        if (live) setError('持ち物を読み込めませんでした。')
      })
    return () => {
      live = false
      mounted.current = false
    }
  }, [date, reload])

  if (!items)
    return error ? (
      <div className="flex flex-col gap-2">
        <p role="alert">{error}</p>
        <Button
          variant="soft"
          onClick={() => {
            setError('')
            setReload((n) => n + 1)
          }}
        >
          もう一度読み込む
        </Button>
      </div>
    ) : (
      <Note>持ち物を読み込んでいます…</Note>
    )

  const existing = new Set(items.map((i) => i.title))
  const manual = custom.trim()
  const duplicate = existing.has(manual) || picked.includes(manual)
  const pending = manual && !duplicate ? [...picked, manual] : picked
  const candidates = Array.from(new Set([...kits[kit].items, ...picked])).filter(
    (t) => !existing.has(t),
  )

  async function save() {
    if (busy || !pending.length) return
    setBusy(true)
    setError('')
    let refresh = false
    try {
      // 1件ずつ確定。途中で止まったら、登録済みのものを除いて再試行する。
      for (const title of pending) {
        if (!mounted.current) return
        const body = {
          date,
          memberId: null,
          kind: title === 'お弁当' ? 'lunch' : 'item',
          title,
          suggested: true,
        } as const
        try {
          const { id } = await api<{ id: string }>('/prep/items', { method: 'POST', body })
          setItems((prev) => [...(prev ?? []), { id, ...body, checked: false }])
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e
          refresh = true
        }
        setPicked((prev) => prev.filter((name) => name !== title))
      }
      setCustom('')
      setAdding(false)
    } catch (e) {
      setError(`${(e as Error).message} 残りの品をもう一度追加してください。`)
    } finally {
      if (refresh) {
        setItems(null)
        setReload((n) => n + 1)
      }
      setBusy(false)
    }
  }
  async function toggle(item: Item) {
    setBusy(true)
    setError('')
    const checked = !item.checked
    try {
      await api(`/prep/items/${item.id}`, { method: 'PATCH', body: { checked } })
      setItems((prev) => prev?.map((i) => (i.id === item.id ? { ...i, checked } : i)) ?? null)
    } catch (e) {
      setError((e as Error).message)
      if (e instanceof ApiError && e.status === 404)
        setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? null)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 className="font-bold">{dayLabel(ymdOf(event.startAt))}の家族共通の持ち物</h3>
        <Note>この日のほかの予定と共通です。予定日を変えても持ち物は移動しません。</Note>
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
                  onChange={() => toggle(item)}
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
            <Button block onClick={save} disabled={!pending.length || busy}>
              {busy
                ? '保存中…'
                : pending.length
                  ? `${pending.length}点を家族の持ち物に追加`
                  : '家族の持ち物に追加'}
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
