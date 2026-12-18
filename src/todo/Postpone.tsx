import { CalendarArrowRight, X } from 'lucide-react'
import { type ReactNode, type TouchEvent, useEffect, useId, useRef, useState } from 'react'

import { ApiError, api } from '@/lib/api'
import { DAY, startOfDay, ymdOf } from '@/schedule/date'
import { dueLabel } from './group'
import type { Todo } from './types'

function tomorrowDue(t: Todo, today: number, isChild: boolean) {
  if (
    t.done ||
    t.repeat ||
    t.occurrenceKey !== 'once' ||
    t.dueAt === null ||
    t.dueAt >= today + DAY ||
    (t.kind === 'personal' ? !t.mine : isChild)
  )
    return null
  return today + DAY + (t.dueAt - startOfDay(ymdOf(t.dueAt)))
}

/** 左スワイプもカレンダーボタンも、確認欄を開くだけ。期限以外の変更は送らない。 */
export function Postpone({
  todo,
  today,
  isChild,
  checking,
  onReload,
  children,
}: {
  todo: Todo
  today: number
  isChild: boolean
  checking: boolean
  onReload: (message?: string) => void
  children: (busy: boolean) => ReactNode
}) {
  const [show, setShow] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const id = useId()
  const touch = useRef<{ x: number; y: number; id: number } | null>(null)
  const blockUntil = useRef(0)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (show) panel.current?.scrollIntoView?.({ block: 'nearest' })
  }, [show])
  const dueAt = tomorrowDue(todo, today, isChild)
  if (dueAt === null || checking) return <div className="ui-row todo-row">{children(false)}</div>

  const endSwipe = (e: TouchEvent) => {
    const origin = touch.current
    touch.current = null
    const end = e.changedTouches[0]
    if (!origin || !end || origin.id !== end.identifier || saving) return
    const dx = end.clientX - origin.x
    const dy = end.clientY - origin.y
    if (Math.hypot(dx, dy) > 12) blockUntil.current = e.timeStamp + 400
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 2) return
    setError('')
    setShow(dx < 0)
  }

  const postpone = async () => {
    setSaving(true)
    setError('')
    try {
      // 完了操作では版が進まない。変更直前に完了状態と日本の日付も確認する。
      const path = `/todos/${todo.id}`
      const { todo: latest } = await api<{ todo: Todo }>(path)
      const now = startOfDay(ymdOf(Math.floor(Date.now() / 1000)))
      if (
        now !== today ||
        latest.version !== todo.version ||
        tomorrowDue(latest, now, isChild) !== dueAt
      ) {
        setShow(false)
        onReload('日付か内容が変わりました。期限を確認してください。')
        return
      }
      await api(path, { method: 'PATCH', body: { version: todo.version, dueAt } })
      setShow(false)
      onReload()
    } catch (err) {
      if (err instanceof ApiError && [403, 404, 409].includes(err.status)) {
        setShow(false)
        onReload(err.message)
        return
      }
      setError(
        err instanceof ApiError && err.status !== 0
          ? err.message
          : '変更を確認できませんでした。通信が戻ったらもう一度お試しください。',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ui-row">
      <div
        className="todo-row"
        onTouchStart={(e) => {
          blockUntil.current = 0
          const p = e.touches[0]
          touch.current =
            e.touches.length === 1 ? { x: p.clientX, y: p.clientY, id: p.identifier } : null
        }}
        onTouchEnd={endSwipe}
        onTouchCancel={() => {
          touch.current = null
        }}
        onClickCapture={(e) => {
          if (e.detail > 0 && e.timeStamp < blockUntil.current) e.stopPropagation()
          blockUntil.current = 0
        }}
      >
        {children(saving)}
        <button
          type="button"
          className="grid size-11 shrink-0 place-items-center text-todo-strong"
          aria-label={
            show ? `「${todo.title}」の延期をやめる` : `「${todo.title}」の期限を明日に延ばす`
          }
          aria-expanded={show}
          aria-controls={show ? id : undefined}
          disabled={saving}
          onClick={() => {
            setShow(!show)
            setError('')
          }}
        >
          {show ? (
            <X aria-hidden className="size-5" />
          ) : (
            <CalendarArrowRight aria-hidden className="size-5" />
          )}
        </button>
      </div>
      {show && (
        <div className="todo-defer" id={id} ref={panel}>
          <span>{dueLabel(dueAt)}</span>
          <button
            type="button"
            disabled={saving}
            className="min-h-11 rounded-xl bg-todo-strong px-4 font-bold text-on-strong"
            onClick={() => void postpone()}
          >
            {saving ? '変更中…' : '明日に延ばす'}
          </button>
          {error && (
            <p role="alert" className="w-full">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
