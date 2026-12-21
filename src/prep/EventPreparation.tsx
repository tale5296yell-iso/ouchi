import { Backpack, ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'

import type { DetailedEvent } from '@/schedule/types'
import { EventPacking } from './EventPacking'

/** 一覧には入口だけを置く。開くまでは日別の持ち物を取得しない。 */
export function EventPreparation({ event, canEdit }: { event: DetailedEvent; canEdit: boolean }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  if (event.visibility !== 'full') return null
  return (
    <div className="px-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="flex min-h-11 w-full items-center gap-2 text-life-strong text-sm font-bold"
        onClick={(e) => {
          if (!open) {
            const target = e.currentTarget
            requestAnimationFrame(() => target.scrollIntoView?.({ block: 'start' }))
          }
          setOpen(!open)
        }}
      >
        <Backpack className="size-4" aria-hidden />
        <span>
          持ち物を準備<span className="sr-only">（{event.title}）</span>
        </span>
        <ChevronDown
          aria-hidden
          className={open ? 'ml-auto size-4 rotate-180' : 'ml-auto size-4'}
        />
      </button>
      {open && (
        <div id={id} className="pb-4 pt-1">
          <EventPacking event={event} canEdit={canEdit} />
        </div>
      )}
    </div>
  )
}
