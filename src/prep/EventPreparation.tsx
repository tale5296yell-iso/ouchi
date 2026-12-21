import { Backpack, ChevronDown, ShoppingBasket } from 'lucide-react'
import { useId, useState } from 'react'

import type { DetailedEvent } from '@/schedule/types'
import { EventPacking } from './EventPacking'
import { EventShopping } from './EventShopping'
import type { ShoppingPanel } from './useEventShopping'

/** 週の一覧では閉じ、準備を開いた人だけが品物を選ぶ。 */
export function EventPreparation({
  event,
  canEdit,
  shopping,
}: {
  event: DetailedEvent
  canEdit: boolean
  shopping?: ShoppingPanel
}) {
  const [open, setOpen] = useState(false)
  const [buy, setBuy] = useState(false)
  const id = useId()
  if (event.visibility !== 'full') return null
  const count = shopping?.links.filter((item) => !item.checked).length ?? 0
  const buying = !!shopping && buy
  return (
    <div className="px-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="flex min-h-11 w-full scroll-mt-14 flex-wrap items-center gap-2 text-life-strong text-sm font-bold"
        onClick={(e) => {
          if (!open) {
            setBuy(count > 0)
            const target = e.currentTarget
            requestAnimationFrame(() => target.scrollIntoView?.({ block: 'start' }))
          }
          setOpen(!open)
        }}
      >
        <Backpack className="size-4" aria-hidden />
        <span>
          {shopping ? '準備' : '持ち物を準備'}
          <span className="sr-only">（{event.title}）</span>
        </span>
        {count > 0 && (
          <span className="inline-flex items-center gap-1 text-kondate-strong">
            <ShoppingBasket size={15} aria-hidden />
            未購入 {count}品
          </span>
        )}
        <ChevronDown
          aria-hidden
          className={open ? 'ml-auto size-4 rotate-180' : 'ml-auto size-4'}
        />
      </button>
      {open && (
        <div id={id} className="flex flex-col gap-3 pb-4 pt-1">
          {shopping && (
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
              <button
                type="button"
                onClick={() => setBuy(false)}
                aria-pressed={!buying}
                className="min-h-11 rounded-xl text-sm aria-pressed:bg-card aria-pressed:font-bold aria-pressed:text-life-strong"
              >
                持ち物
              </button>
              <button
                type="button"
                onClick={() => setBuy(true)}
                aria-pressed={buying}
                className="min-h-11 rounded-xl text-sm aria-pressed:bg-card aria-pressed:font-bold aria-pressed:text-kondate-strong"
              >
                買い物
              </button>
            </div>
          )}
          <div hidden={buying}>
            <EventPacking event={event} canEdit={canEdit} />
          </div>
          {shopping && (
            <div hidden={!buying}>
              {shopping.loading ? (
                <p role="status">買い物を確認中…</p>
              ) : shopping.error ? (
                <div role="alert">
                  {shopping.error}
                  <button
                    type="button"
                    onClick={shopping.retry}
                    className="min-h-11 px-2 font-bold text-schedule-strong"
                  >
                    もう一度
                  </button>
                </div>
              ) : (
                <EventShopping
                  event={event}
                  links={shopping.links}
                  choices={shopping.choices}
                  onChange={shopping.onChange}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
