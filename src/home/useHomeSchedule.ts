import { useEffectEvent, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'

import type { Me } from '@/auth/useMe'
import { ApiError, api } from '@/lib/api'
import {
  type BusyEvent,
  type CarView,
  type DetailedEvent,
  type EventView,
  isDetailed,
} from '@/schedule/types'

type ScheduleResponse = {
  viewer: { userId: string; memberId: string; familyId: string }
  date: string
  events: (
    | (DetailedEvent & { mine: true; recurring?: boolean })
    | (Omit<DetailedEvent, 'id'> & { mine: false; visibility: 'full' })
    | Omit<BusyEvent, 'id'>
  )[]
  cars: CarView[]
  pairs: { eventIndex: number; carIndex: number }[]
}

export type HomeSchedule = {
  status: 'checking' | 'error' | 'ok'
  events: EventView[]
  cars: CarView[]
  pairs: { event: EventView; car: CarView }[]
  lastAt: number | null
  retry: () => void
}

/** ホームの応答は繰り返しの有無だけ。予定一覧の形式にも対応する。 */
export function isHomeRecurring(event: EventView) {
  return event.mine && (('recurring' in event && event.recurring === true) || !!event.rrule)
}

type Data = Omit<HomeSchedule, 'retry' | 'lastAt'>
const checking: Data = { status: 'checking', events: [], cars: [], pairs: [] }
const failed: Data = { ...checking, status: 'error' }

/** 対応は受け取った順のまま、その応答内の参照に変換する。時刻や ID では推測しない。 */
function resolve({ events: rows, cars, pairs }: ScheduleResponse, generation: number): Data {
  if (!Array.isArray(cars) || !Array.isArray(pairs)) return failed
  const events: EventView[] = rows.map((e, i) =>
    e.mine ? e : { ...e, id: `home:${generation}:${i}` },
  )
  const linked: HomeSchedule['pairs'] = []
  for (const { eventIndex, carIndex } of pairs) {
    const event = events[eventIndex]
    const car = cars[carIndex]
    if (!event || !car || !isDetailed(event)) return failed
    linked.push({ event, car })
  }
  return { status: 'ok', events, cars, pairs: linked }
}

export function useHomeSchedule(
  me: Me,
  date: string,
  tick: number,
  onMismatch: () => void,
): HomeSchedule {
  const [attempt, retry] = useReducer((n: number) => n + 1, 0)
  const generation = useRef(0)
  // 最後に確認できた時刻だけを残す。前回の予定・車や空きは復元しない。
  const [last, setLast] = useState<{ scope: string; at: number } | null>(null)
  const scope = JSON.stringify([
    me.user.id,
    me.member?.family.id,
    me.member?.id,
    me.member?.role,
    date,
  ])
  const [unconfirmed, setUnconfirmed] = useState<Me | null>(null)
  const waiting = me === unconfirmed
  const recheck = useEffectEvent(() => {
    setLast(null)
    setUnconfirmed(me)
    onMismatch()
  })
  const userId = me.user.id
  const memberId = me.member?.id
  const familyId = me.member?.family.id
  const role = me.member?.role
  // 要求の切り替わった最初の描画から前回の一覧・対応を返さない。
  const request = useMemo(
    () => ({ userId, memberId, familyId, role, date, tick, attempt, waiting }),
    [userId, memberId, familyId, role, date, tick, attempt, waiting],
  )
  const [result, setResult] = useState<{ request: typeof request; data: Data } | null>(null)

  useLayoutEffect(() => {
    setResult(null)
    if (request.waiting || !request.memberId || !request.familyId) return
    setUnconfirmed(null)
    let active = true
    const offline = () => {
      active = false
      setResult({ request, data: failed })
    }
    const hide = () => {
      if (document.visibilityState !== 'hidden') return
      active = false
      setResult(null)
    }
    if (navigator.onLine === false) return offline()
    if (document.visibilityState === 'hidden') return
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', hide)

    const serial = ++generation.current
    api<ScheduleResponse>('/home/schedule')
      .then((response) => {
        if (!active) return
        const { viewer } = response
        if (
          viewer.userId !== request.userId ||
          viewer.memberId !== request.memberId ||
          viewer.familyId !== request.familyId
        ) {
          recheck()
          return
        }
        const data = response.date === request.date ? resolve(response, serial) : failed
        if (data.status === 'ok') setLast({ scope, at: Date.now() })
        setResult({ request, data })
      })
      .catch((error) => {
        if (!active) return
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          recheck()
          return
        }
        setResult({ request, data: failed })
      })

    // 再表示と通信復帰では親の useRefreshTick から新しい要求が来る。
    return () => {
      active = false
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [request, scope])

  return {
    ...(result?.request === request ? result.data : checking),
    retry,
    lastAt: last?.scope === scope ? last.at : null,
  }
}
