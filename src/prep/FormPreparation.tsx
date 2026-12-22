import { Backpack, ChevronDown, Link2, Plus, ShoppingBasket, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { newId } from '@/kondate/lib/id'
import { formatQuantity } from '@/kondate/lib/quantity'
import { api } from '@/lib/api'
import { DAY, dayLabel, parseDate, startOfDay, ymdOf } from '@/schedule/date'
import { Note } from '@/ui/ui'
import type { ShoppingChoice } from './EventShopping'
import type { PrepDraft, PrepScope } from './formPrep'

type Props = {
  draft: PrepDraft
  onChange: (draft: PrepDraft) => void
  day: string
  repeat: boolean
  scope: PrepScope
  existing?: { eventId: string; startAt: number }
  disabled: boolean
}

const suggestions = ['水筒', 'タオル', 'お弁当', '帽子', '着替え']
const chip = 'inline-flex min-h-11 min-w-0 max-w-full items-center gap-1 rounded-2xl px-3 text-sm'
const more = `${chip} border border-input`

export function FormPreparation(props: Props) {
  const { draft, disabled, scope, existing } = props
  const [retry, setRetry] = useState(0)
  const [open, setOpen] = useState(false)
  const [buy, setBuy] = useState(false)
  const count = draft.packing.length + draft.shopping.length
  const typing = draft.packingInput.trim() || draft.shoppingInput.trim()
  return (
    <fieldset className="ui-card min-w-0 px-3 py-1" disabled={disabled}>
      <button
        type="button"
        aria-expanded={open}
        className="flex min-h-12 w-full flex-wrap items-center gap-2 text-left font-bold"
        onClick={() => {
          if (!open && typing) setBuy(!draft.packingInput.trim())
          setOpen(!open)
        }}
      >
        <Backpack aria-hidden className="size-5 text-life-strong" />
        <span>持ち物・買い物</span>
        {!open && (count > 0 || typing) && (
          <span className="rounded-full bg-schedule/15 px-2 py-0.5 text-sm text-schedule-strong">
            {typing
              ? '入力中'
              : draft.shopping.some((i) => i.action === 'unlink')
                ? '変更あり'
                : `${count}点`}
          </span>
        )}
        <ChevronDown
          aria-hidden
          className={open ? 'ml-auto size-5 rotate-180' : 'ml-auto size-5'}
        />
      </button>
      {open && (
        <div className="flex flex-col gap-3 py-2">
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
            {[false, true].map((b) => {
              const Icon = b ? ShoppingBasket : Backpack
              return (
                <button
                  key={String(b)}
                  type="button"
                  aria-pressed={buy === b}
                  className={`flex min-h-11 flex-wrap items-center justify-center gap-1 rounded-xl aria-pressed:bg-card aria-pressed:font-bold ${b ? 'aria-pressed:text-kondate-strong' : 'aria-pressed:text-life-strong'}`}
                  onClick={() => setBuy(b)}
                >
                  <Icon aria-hidden className="size-4" />
                  {b ? '買い物' : '持ち物'}
                  {(b ? draft.shoppingInput : draft.packingInput).trim() ? (
                    <span className="text-xs">入力中</span>
                  ) : (b ? draft.shopping : draft.packing).length > 0 ? (
                    <span className="text-sm">{(b ? draft.shopping : draft.packing).length}</span>
                  ) : null}
                </button>
              )
            })}
          </div>
          {buy ? (
            <Shopping
              key={JSON.stringify([
                retry,
                scope.userId,
                scope.memberId,
                scope.familyId,
                existing?.eventId,
                existing?.startAt,
              ])}
              retry={() => setRetry(retry + 1)}
              {...props}
            />
          ) : (
            <Packing {...props} />
          )}
        </div>
      )}
    </fieldset>
  )
}

function Entry({
  buy = false,
  value,
  set,
  add,
  blocked,
}: {
  buy?: boolean
  value: string
  set: (value: string) => void
  add: () => void
  blocked: boolean
}) {
  const disabled = blocked || !value.trim()
  return (
    <div className="flex items-center gap-2">
      <input
        aria-label={buy ? '買うもの' : '持ち物の名前'}
        placeholder={buy ? '買うもの' : '持ち物'}
        maxLength={60}
        className="min-h-11 min-w-0 flex-1 rounded-xl border border-input bg-card px-3"
        value={value}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
          e.preventDefault()
          if (!disabled) add()
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={add}
        className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl px-3 font-bold text-on-strong disabled:opacity-45 ${buy ? 'bg-kondate-strong' : 'bg-life-strong'}`}
      >
        <Plus className="size-4" aria-hidden />
        追加
      </button>
    </div>
  )
}

function Packing({ draft, day, repeat, onChange }: Props) {
  const date = parseDate(day)
  const { packing, packingInput } = draft
  const name = packingInput.trim()
  const add = (title: string) =>
    onChange({
      ...draft,
      packing: [...packing, title],
      packingInput: name === title ? '' : packingInput,
    })
  return (
    <>
      <Note>
        {repeat && '初回のみ。'}
        {date ? dayLabel(date) : '開始日'}に始まるこの予定の持ち物を家族で共有します。
      </Note>
      {packing.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {packing.map((t) => (
            <button
              key={t}
              type="button"
              aria-label={`${t}の追加をやめる`}
              className={`${chip} bg-life/15 text-life-strong`}
              onClick={() => onChange({ ...draft, packing: packing.filter((i) => i !== t) })}
            >
              <span className="wrap-anywhere">{t}</span>
              <X aria-hidden className="size-4 shrink-0" />
            </button>
          ))}
        </div>
      )}
      <Entry
        value={packingInput}
        set={(packingInput) => onChange({ ...draft, packingInput })}
        add={() => add(name)}
        blocked={packing.includes(name) || packing.length >= 50}
      />
      {packing.includes(name) && <Note>この持ち物は選択済みです。</Note>}
      {packing.length >= 50 && <Note>この回に登録できる持ち物は50点までです。</Note>}
      <fieldset
        disabled={packing.length >= 50}
        className="flex flex-wrap gap-2 disabled:opacity-45"
      >
        {suggestions
          .filter((t) => !packing.includes(t))
          .map((t) => (
            <button
              key={t}
              type="button"
              className={`${more} text-life-strong`}
              onClick={() => add(t)}
            >
              <Plus aria-hidden className="size-4" />
              {t}
            </button>
          ))}
      </fieldset>
    </>
  )
}

type List = {
  viewer: PrepScope
  choices: ShoppingChoice[]
  links: (ShoppingChoice & { eventId: string; startAt: number; checked: boolean })[]
}

function label(item: ShoppingChoice) {
  const qty = formatQuantity({ quantity: item.quantity ?? null, unit: item.unit ?? '' })
  return qty ? `${item.name} ${qty}` : item.name
}

function Shopping({
  draft,
  onChange,
  day,
  repeat,
  scope,
  existing,
  retry,
}: Props & { retry: () => void }) {
  const { userId, memberId, familyId, onMismatch } = scope
  const [list, setList] = useState<List>()
  const [failed, setFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  // 日付の編集中も元の回から読み、保存で移動するまでは他の回の品を出さない。
  const from = startOfDay(
    existing ? ymdOf(existing.startAt) : (parseDate(day) ?? ymdOf(Date.now() / 1000)),
  )
  useEffect(() => {
    // 端末を離れたら候補と既存の関連を破棄。入力中のものは親の下書きに残す。
    let request = 0
    const load = async () => {
      const id = ++request
      setList(undefined)
      setFailed(!navigator.onLine)
      if (document.hidden || !navigator.onLine) return
      try {
        const data = await api<List>(`/kondate/event-shopping?from=${from}&to=${from + DAY}`)
        if (request !== id) return
        const v = data.viewer
        if (v.userId !== userId || v.memberId !== memberId || v.familyId !== familyId) {
          setFailed(true)
          onMismatch?.()
          return
        }
        setList(data)
      } catch {
        if (request === id) setFailed(true)
      }
    }
    void load()
    document.addEventListener('visibilitychange', load)
    window.addEventListener('offline', load)
    window.addEventListener('online', load)
    return () => {
      request++
      document.removeEventListener('visibilitychange', load)
      window.removeEventListener('offline', load)
      window.removeEventListener('online', load)
    }
  }, [userId, memberId, familyId, onMismatch, from])

  const { shopping, shoppingInput } = draft
  const name = shoppingInput.trim()
  const links = existing
    ? (list?.links.filter(
        (i) => i.eventId === existing.eventId && i.startAt === existing.startAt,
      ) ?? [])
    : []
  const queued = shopping.filter(
    (op) => op.action !== 'unlink' || !links.some((i) => i.itemId === op.itemId),
  )
  const ids = new Set([...links, ...shopping].map((i) => i.itemId))
  const available = list?.choices.filter((i) => !ids.has(i.itemId)) ?? []
  const matches = available.filter((i) => i.name === name)
  const duplicate = [...links, ...shopping].some((i) => i.name === name)
  const remove = (id: string) =>
    onChange({ ...draft, shopping: shopping.filter((i) => i.itemId !== id) })
  const add = (op: PrepDraft['shopping'][number]) =>
    onChange({
      ...draft,
      shopping: [...shopping, op],
      shoppingInput: op.action !== 'unlink' && op.name === name ? '' : shoppingInput,
    })
  return (
    <>
      <Note>{repeat && '初回のみ。'}保存すると家族の「いつでも」に入ります。</Note>
      {links.length > 0 && (
        <div className="divide-y divide-border">
          {links.map((item) => {
            const removed = shopping.some(
              (op) => op.itemId === item.itemId && op.action === 'unlink',
            )
            return (
              <div key={item.itemId} className="flex min-h-11 items-center gap-2">
                <span className={`min-w-0 flex-1 wrap-anywhere ${removed ? 'line-through' : ''}`}>
                  {label(item)}
                  {item.checked && '（購入済み）'}
                </span>
                <button
                  type="button"
                  aria-label={label(item) + (removed ? 'を戻す' : 'を予定から外す')}
                  className="min-h-11 shrink-0 text-sm font-bold text-kondate-strong"
                  onClick={() =>
                    removed
                      ? remove(item.itemId)
                      : add({ action: 'unlink', itemId: item.itemId, name: item.name })
                  }
                >
                  {removed ? '戻す' : '外す'}
                </button>
              </div>
            )
          })}
          <Note>予定から外しても買い物リストに残ります。</Note>
        </div>
      )}
      {queued.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {queued.map((op) => {
            const text =
              op.action === 'unlink'
                ? `${op.name}の解除`
                : label(
                    list?.choices.find((i) => i.itemId === op.itemId && i.name === op.name) ?? op,
                  )
            return (
              <button
                key={op.itemId}
                type="button"
                aria-label={text + (op.action === 'unlink' ? 'をやめる' : 'の追加をやめる')}
                className={`${chip} bg-kondate/15 text-kondate-strong`}
                onClick={() => remove(op.itemId)}
              >
                <span className="wrap-anywhere">{text}</span>
                <X aria-hidden className="size-4 shrink-0" />
              </button>
            )
          })}
        </div>
      )}
      {(list || shoppingInput) && (
        <Entry
          buy
          value={shoppingInput}
          set={(shoppingInput) => onChange({ ...draft, shoppingInput })}
          blocked={!list || duplicate || matches.length > 0}
          add={() => add({ action: 'add', name, itemId: newId('s') })}
        />
      )}
      {failed ? (
        <div role="alert">
          <Note>買い物リストを確認できませんでした。</Note>
          <button type="button" className="min-h-11 font-bold text-kondate-strong" onClick={retry}>
            もう一度読み込む
          </button>
        </div>
      ) : !list ? (
        <Note>買い物を確認中…</Note>
      ) : (
        <>
          {duplicate && <Note>同じ名前の品があります。</Note>}
          {available.length > 0 && (
            <div>
              {matches.length ? (
                <Note>「いつでも」にある同じ名前の品を選べます。</Note>
              ) : (
                <button
                  type="button"
                  aria-expanded={expanded}
                  className="flex min-h-11 w-full items-center gap-2 text-sm font-bold text-kondate-strong"
                  onClick={() => setExpanded(!expanded)}
                >
                  <Link2 aria-hidden className="size-4" />
                  「いつでも」から選ぶ
                  <ChevronDown
                    aria-hidden
                    className={expanded ? 'ml-auto size-4 rotate-180' : 'ml-auto size-4'}
                  />
                </button>
              )}
              {(matches.length > 0 || expanded) && (
                <div className="mt-1 flex max-h-56 flex-wrap gap-2 overflow-y-auto">
                  {(matches.length ? matches : available).map((i) => (
                    <button
                      key={i.itemId}
                      type="button"
                      className={`${more} text-kondate-strong`}
                      onClick={() => add({ action: 'link', itemId: i.itemId, name: i.name })}
                    >
                      <Plus aria-hidden className="size-4 shrink-0" />
                      <span className="wrap-anywhere">{label(i)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </>
  )
}
