import { ChevronDown, CircleCheck, Link2, Plus } from 'lucide-react'
import { useRef, useState } from 'react'

import { newId } from '@/kondate/lib/id'
import { formatQuantity } from '@/kondate/lib/quantity'
import type { DetailedEvent } from '@/schedule/types'
import { Note } from '@/ui/ui'

export type ShoppingChoice = {
  itemId: string
  name: string
  quantity?: number | null
  unit?: string
}
function itemLabel(item: ShoppingChoice) {
  const qty = formatQuantity({ quantity: item.quantity ?? null, unit: item.unit ?? '' })
  return qty ? `${item.name} ${qty}` : item.name
}

export type ShoppingOperation = { action: 'add' | 'link' | 'unlink'; itemId: string; name: string }
type Props = {
  event: DetailedEvent
  links: (ShoppingChoice & { checked: boolean })[]
  choices: ShoppingChoice[]
  onChange: (operation: ShoppingOperation) => Promise<void>
}

export function EventShopping(props: Props) {
  if (props.event.visibility !== 'full') return null
  // 日付や回が変わったら入力途中の品名と再送用の ID を引き継がない。
  return <ShoppingPanel key={`${props.event.id}:${props.event.startAt}`} {...props} />
}

function ShoppingPanel({ links, choices, onChange }: Props) {
  const [input, setInput] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sending = useRef(false)
  const retry = useRef<Pick<ShoppingChoice, 'itemId' | 'name'> | null>(null)

  const name = input.trim()
  const linked = new Set(links.map((item) => item.itemId))
  const available = choices.filter((item) => !linked.has(item.itemId))
  const matches = available.filter((item) => item.name === name)
  const duplicate = links.some((item) => item.name === name)
  const candidates = matches.length || !expanded ? matches : available
  const pending = links.filter((item) => !item.checked)
  const bought = links.filter((item) => item.checked)

  async function change(operation: ShoppingOperation) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      await onChange(operation)
      if (operation.action === 'add' || matches.some((m) => m.itemId === operation.itemId)) {
        setInput('')
        retry.current = null
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : '保存できませんでした。もう一度お試しください。',
      )
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  function add() {
    if (!name || duplicate || matches.length || sending.current) return
    // 成功後に通信だけが切れた場合も、再送で別の品を作らない。
    if (retry.current?.name !== name) retry.current = { name, itemId: newId('s') }
    void change({ action: 'add', ...retry.current })
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 className="font-bold" aria-live="polite">
          {links.length
            ? pending.length
              ? `あと${pending.length}品`
              : 'すべて購入済み'
            : 'この予定で買うもの'}
        </h3>
        <Note>
          家族の「いつでも」に追加します。購入のチェックは「こんだて」の買い物リストでできます。
        </Note>
      </div>
      {links.length > 0 && (
        <div>
          <ul className="divide-y divide-border">
            {[...pending, ...bought].map((item) => (
              <li key={item.itemId} className="flex min-h-11 items-center gap-2">
                {item.checked ? (
                  <CircleCheck className="size-4 shrink-0 text-home-strong" aria-hidden />
                ) : (
                  <span
                    aria-hidden
                    className="mx-1 size-2 shrink-0 rounded-full bg-kondate-strong"
                  />
                )}
                <span className="sr-only">{item.checked ? '購入済み' : '未購入'}</span>
                <span
                  className={`min-w-0 flex-1 break-words ${item.checked ? 'text-muted-foreground line-through' : ''}`}
                >
                  {itemLabel(item)}
                </span>
                <button
                  type="button"
                  className="min-h-11 min-w-11 shrink-0 text-sm text-muted-foreground"
                  aria-label={`${itemLabel(item)}を予定から外す`}
                  disabled={busy}
                  onClick={() => change({ action: 'unlink', itemId: item.itemId, name: item.name })}
                >
                  外す
                </button>
              </li>
            ))}
          </ul>
          <Note>予定から外しても買い物リストに残ります。</Note>
        </div>
      )}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input
          aria-label="買うもの"
          placeholder="買うものを入力"
          maxLength={60}
          disabled={busy}
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-input bg-card px-3"
          value={input}
          onChange={(e) => {
            setError('')
            setInput(e.target.value)
          }}
        />
        <button
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-xl bg-kondate-strong px-3 font-bold text-on-strong disabled:opacity-45"
          type="submit"
          disabled={busy || !name || duplicate || matches.length > 0}
        >
          <Plus aria-hidden className="size-4" />
          追加
        </button>
      </form>
      {busy && <Note>保存しています…</Note>}
      {error && (
        <p role="alert" className="break-words text-sm text-destructive">
          {error}
        </p>
      )}
      {duplicate && <Note>この予定に同じ名前の品があります。</Note>}
      {available.length > 0 && (
        <div>
          {matches.length > 0 ? (
            <Note>「いつでも」にある同じ名前の品を選べます。</Note>
          ) : (
            <button
              type="button"
              aria-expanded={expanded}
              disabled={busy}
              className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-bold text-kondate-strong"
              onClick={() => setExpanded(!expanded)}
            >
              <Link2 aria-hidden className="size-4 shrink-0" />
              「いつでも」から選ぶ
              <ChevronDown
                aria-hidden
                className={
                  expanded ? 'ml-auto size-4 shrink-0 rotate-180' : 'ml-auto size-4 shrink-0'
                }
              />
            </button>
          )}
          {candidates.length > 0 && (
            <div className="mt-1 flex max-h-56 flex-wrap gap-2 overflow-y-auto">
              {candidates.map((item) => (
                <button
                  type="button"
                  key={item.itemId}
                  disabled={busy}
                  className="flex min-h-11 min-w-0 max-w-full items-center gap-1 rounded-2xl border border-kondate-strong px-3 text-sm text-kondate-strong"
                  onClick={() => change({ action: 'link', itemId: item.itemId, name: item.name })}
                >
                  <Plus aria-hidden className="size-4 shrink-0" />
                  <span className="min-w-0 break-words">{itemLabel(item)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
