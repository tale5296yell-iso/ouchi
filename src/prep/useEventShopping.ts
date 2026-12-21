import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, api } from '@/lib/api'
import { dateInput } from '@/schedule/date'
import { type DetailedEvent, type EventView, isDetailed } from '@/schedule/types'
import type { ShoppingChoice, ShoppingOperation } from './EventShopping'

type Link = ShoppingChoice & { token: string; eventId: string; startAt: number; checked: boolean }
type List = { choices: ShoppingChoice[]; links: Link[] }
type Viewer = { userId: string; memberId: string; familyId: string }
type Options = {
  userId: string
  memberId?: string
  familyId?: string
  from: number
  to: number
  events?: EventView[]
  tokens?: ReadonlyMap<string, string>
  onStale: () => void
  onMismatch?: () => void
}
type FetchResult = { source: EventView[]; data?: List; error?: string }

/** 他人の繰り返しの元時刻は取得しない。移動した回が重なったら推測しない。 */
function group(events: EventView[], links: Link[], tokens?: ReadonlyMap<string, string>) {
  const matched = new Map<DetailedEvent, Link[]>()
  const unique = new Map<string, DetailedEvent | null>()
  for (const e of events) {
    if (!isDetailed(e) || e.visibility !== 'full' || !tokens?.has(e.id)) continue
    const key = `${e.id}:${e.startAt}`
    unique.set(key, unique.has(key) ? null : e)
  }
  for (const e of unique.values()) if (e) matched.set(e, [])
  for (const item of links) {
    const e = unique.get(`${item.eventId}:${item.startAt}`)
    if (e && tokens?.get(item.eventId) === item.token) matched.get(e)?.push(item)
  }
  const seen = new Set<string>()
  const missing = new Map<EventView, string[]>()
  for (const [event, items] of matched) {
    const remaining = items
      .filter((item) => !item.checked && !seen.has(`${dateInput(event.startAt)}:${item.itemId}`))
      .map((item) => {
        seen.add(`${dateInput(event.startAt)}:${item.itemId}`)
        return item.name
      })
    if (remaining.length) missing.set(event, remaining)
  }
  return { matched, missing }
}

const endpoint = '/kondate/event-shopping'
export function useEventShopping({
  userId,
  memberId,
  familyId,
  from,
  to,
  events,
  onMismatch,
  tokens,
  onStale,
}: Options) {
  const [result, setResult] = useState<FetchResult>()
  // 同じ週で別の予定の書き込みが並行しても、保存のたびに再取得する。
  // 読み取り同士は最後の要求だけを採用し、画面を離れたら両方を無効にする。
  const generation = useRef(0)
  const readId = useRef(0)
  const load = useCallback(async () => {
    const request = ++readId.current
    if (!events || !memberId || !familyId || document.hidden || !navigator.onLine) return
    try {
      const { viewer, links, choices } = await api<List & { viewer: Viewer }>(
        `${endpoint}?from=${from}&to=${to}`,
      )
      if (request !== readId.current || document.hidden || !navigator.onLine) return
      if (
        viewer.userId !== userId ||
        viewer.memberId !== memberId ||
        viewer.familyId !== familyId
      ) {
        setResult({ source: events, error: 'ログイン状態を確認してください。' })
        onMismatch?.()
        return
      }
      setResult({ source: events, data: { links, choices } })
    } catch (e) {
      if (request !== readId.current) return
      setResult({
        source: events,
        error:
          e instanceof ApiError && e.status === 403
            ? '買い物リストを利用できません。'
            : '買い物を確認できませんでした。',
      })
    }
  }, [events, userId, memberId, familyId, from, to, onMismatch])
  useEffect(() => {
    if (!events?.some((e) => isDetailed(e) && e.visibility === 'full')) {
      setResult(undefined)
      return
    }
    const clear = () => {
      generation.current++
      readId.current++
      setResult(undefined)
    }
    const hide = () => {
      if (document.hidden) clear()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('offline', clear)
    void load()
    return () => {
      generation.current++
      readId.current++
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('offline', clear)
    }
  }, [events, load])
  const current = events && result?.source === events ? result : undefined
  const grouped = useMemo(
    () => group(events ?? [], current?.data?.links ?? [], tokens),
    [events, current?.data, tokens],
  )
  function forEvent(event: DetailedEvent) {
    if (!events || !memberId || !familyId || !grouped.matched.has(event)) return undefined
    const items = grouped.matched.get(event) ?? []
    return {
      links: items,
      choices: current?.data?.choices ?? [],
      loading: !current,
      error: current?.error,
      retry: load,
      onChange: async (operation: ShoppingOperation) => {
        if (document.hidden || !navigator.onLine || !current?.data)
          throw new Error('最新の状態を確認してください。')
        const token = generation.current
        try {
          await api(endpoint, {
            method: 'POST',
            body: {
              memberId,
              familyId,
              eventId: event.id,
              startAt: event.startAt,
              token: tokens?.get(event.id),
              ...operation,
            },
          })
        } catch (e) {
          if (
            e instanceof ApiError &&
            [403, 404, 409].includes(e.status) &&
            token === generation.current
          )
            onStale()
          throw e
        }
        if (token === generation.current) await load()
      },
    }
  }
  return { forEvent, missing: current?.data ? grouped.missing : undefined }
}
export type ShoppingPanel = NonNullable<ReturnType<ReturnType<typeof useEventShopping>['forEvent']>>
