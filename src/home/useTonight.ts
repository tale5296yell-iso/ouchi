import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError, api } from '@/lib/api'
import { type PrepScope, prepHeaders } from '@/prep/formPrep'

export type PrepItem = {
  id: string
  title: string
  eventTitle: string
  startAt: number
  allDay: boolean
  token: string
  kind: 'submit' | 'lunch' | 'item'
  memberId: string | null
  checked: boolean
}

export type TonightState = {
  status: 'idle' | 'checking' | 'error' | 'ok'
  items: PrepItem[]
  pending: string | null
  error: string | null
  toggle: (id: string) => void
  retry: () => void
}

type Snapshot = Omit<TonightState, 'toggle' | 'retry'> & { key: string | null }

const initial = (key: string | null): Snapshot => ({
  key,
  status: key ? 'checking' : 'idle',
  items: [],
  pending: null,
  error: null,
})

/** 明日の持ち物をホームの更新時に読み直す。夜の一覧を出すときも取得し直す。 */
export function useTonight(
  date: string | null,
  tick: number,
  scope: PrepScope | null,
  night = true,
): TonightState {
  // 利用者・対象日・昼夜が変わったら、それまでの持ち物を引き継がない。
  const { userId, memberId, familyId } = scope ?? {}
  const key = date && scope && JSON.stringify([userId, memberId, familyId, date, night])
  const [data, setData] = useState(() => initial(key))
  const generation = useRef(0)
  const saving = useRef(false)

  useEffect(() => {
    setData(initial(key))
    const invalidate = () => {
      generation.current++
      saving.current = false
      setData({ ...initial(key), status: key ? 'error' : 'idle' })
    }
    const hide = () => {
      if (document.visibilityState === 'hidden') invalidate()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('offline', invalidate)
    return () => {
      window.removeEventListener('offline', invalidate)
      document.removeEventListener('visibilitychange', hide)
      generation.current++
      saving.current = false
    }
  }, [key])

  // 保存中は次の取り直しを保存後にまとめる。同日の再取得中は一覧を動かさない。
  const retry = useCallback(async () => {
    if (!date || !userId || !memberId || !familyId || saving.current) return
    if (!navigator.onLine) {
      setData({ ...initial(key), status: 'error' })
      return
    }
    const mine = ++generation.current
    setData((prev) => (prev.key === key && prev.status === 'ok' ? prev : initial(key)))
    try {
      const { items } = await api<{ items: PrepItem[] }>(`/prep/event-items?date=${date}`, {
        headers: prepHeaders({ userId, memberId, familyId }),
      })
      if (mine === generation.current) setData({ ...initial(key), status: 'ok', items })
    } catch {
      if (mine === generation.current) setData({ ...initial(key), status: 'error' })
    }
  }, [date, key, userId, memberId, familyId])

  useEffect(() => {
    void tick
    void retry()
  }, [retry, tick])

  // 切り替わった最初の描画でも、以前の項目を押せないようにする。
  const current = data.key === key ? data : initial(key)
  const toggle = async (id: string) => {
    if (current.status !== 'ok' || saving.current || current.pending) return
    const item = current.items.find((i) => i.id === id)
    if (!item || !scope) return
    const failed = { ...current, error: '保存できませんでした' }
    if (navigator.onLine === false) {
      setData({ ...initial(key), status: 'error' })
      return
    }

    // 先に始まっていた取得は、保存前の値を返す可能性があるので無効にする。
    const mine = ++generation.current
    saving.current = true
    const checked = !item.checked
    const items = current.items.map((i) => (i.id === id ? { ...i, checked } : i))
    const updated = { ...current, items, error: null }
    setData({ ...updated, pending: id })
    try {
      await api(`/prep/event-items/${id}`, {
        method: 'PATCH',
        headers: prepHeaders(scope),
        body: { checked, token: item.token },
      })
    } catch (e) {
      if (mine !== generation.current) return
      saving.current = false
      if (e instanceof ApiError && e.status < 500) {
        setData({ ...initial(key), status: 'error' })
        if (e.status === 409 || e.status === 404) void retry()
      } else setData(failed)
      return
    }
    if (mine !== generation.current) return
    saving.current = false
    setData(updated)
    void retry()
  }

  return { ...current, toggle, retry }
}
