import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '@/lib/api'

export type PrepItem = {
  id: string
  title: string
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

type Snapshot = Omit<TonightState, 'toggle' | 'retry'> & { date: string | null }

const initial = (date: string | null): Snapshot => ({
  date,
  status: date ? 'checking' : 'idle',
  items: [],
  pending: null,
  error: null,
})

/** 日本時間の明日を対象にする。日中（null）は取得しない。 */
export function useTonight(date: string | null, tick: number): TonightState {
  const [data, setData] = useState(() => initial(date))
  const generation = useRef(0)
  const saving = useRef(false)

  useEffect(() => {
    setData(initial(date))
    return () => {
      generation.current++
      saving.current = false
    }
  }, [date])

  // 保存中は次の取り直しを保存後にまとめる。同日の再取得中は一覧を動かさない。
  const retry = useCallback(async () => {
    if (!date || saving.current) return
    const mine = ++generation.current
    setData((prev) => (prev.date === date && prev.status === 'ok' ? prev : initial(date)))
    try {
      const { items } = await api<{ items: PrepItem[] }>(`/prep/items?date=${date}`)
      if (mine === generation.current) setData({ ...initial(date), status: 'ok', items })
    } catch {
      if (mine === generation.current) setData({ ...initial(date), status: 'error' })
    }
  }, [date])

  useEffect(() => {
    void tick
    void retry()
  }, [retry, tick])

  // 日付が変わった最初の描画でも、前日の項目を押せないようにする。
  const current = data.date === date ? data : initial(date)
  const toggle = async (id: string) => {
    if (current.status !== 'ok' || saving.current || current.pending) return
    const item = current.items.find((i) => i.id === id)
    if (!item) return
    const failed = { ...current, error: '保存できませんでした' }
    if (navigator.onLine === false) {
      setData(failed)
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
      await api(`/prep/items/${id}`, { method: 'PATCH', body: { checked } })
    } catch {
      if (mine !== generation.current) return
      saving.current = false
      setData(failed)
      return
    }
    if (mine !== generation.current) return
    saving.current = false
    setData(updated)
    void retry()
  }

  return { ...current, toggle, retry }
}
