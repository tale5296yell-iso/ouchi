import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '@/lib/api'
import { tomorrowOf } from '@/prep/PrepPage'
import { useFresh, useRefreshTick } from './useHomeData'
import { jstHour } from './weatherScene'

/*
 * 夜の明日の持ち物（段階U2 の U2-2。docs/plans/home-u2.md の 6章）。主役 4 と「明日の準備」の欄で同じ状態を使う。
 * - 対象日は「日本時間の明日」。日付が変わったら対象日を計算し直して取り直す（取り直すまで「確かめています」）
 * - 取り直しのきっかけ：画面に戻る・通信が戻る・3分ごと・日付の変更（useRefreshTick）と、チェックの保存の成功の後
 * - チェックは楽観更新：押した瞬間に見た目を変え、失敗したら戻して「保存できませんでした」。通信が無ければ保存しない
 * - 保存中・保存の後に始まった取り直しより前の応答は使わない（再取得と更新が重なっても残数が戻らない）
 * - 達成（準備できた！）は、取得に成功し、持ち物が1件以上で、全部チェック済みのとき。最後の保存に失敗したら戻すので達成にならない
 */

export type PrepItem = {
  id: string
  memberId: string | null
  kind: 'item' | 'submit' | 'lunch'
  title: string
  checked: boolean
}

/** 主役 4 を候補にする時刻（20時から深夜0時まで） */
export const TONIGHT_HOUR = 20

const nowSec = () => Math.floor(Date.now() / 1000)

export type Tonight = {
  /** 20時から0時まで */
  night: boolean
  /** 対象日（YYYY-MM-DD、日本時間の明日） */
  date: string
  status: 'checking' | 'error' | 'ok'
  /** 残数を出してよいか（成功、または取り直し中で同じ日の成功が手元にある。失敗のときは出さない） */
  known: boolean
  items: PrepItem[]
  total: number
  remaining: number
  /** 押せる（保存中の行は押せない） */
  saving: Record<string, boolean>
  error: string | null
  toggle: (item: PrepItem) => Promise<void>
  /** 取り直す（読めなかったとき） */
  retry: () => void
}

export function useTonight(): Tonight {
  const [now, setNow] = useState(nowSec)
  useEffect(() => {
    const id = setInterval(() => setNow(nowSec()), 60_000)
    return () => clearInterval(id)
  }, [])
  const date = tomorrowOf(now)
  const night = jstHour(now) >= TONIGHT_HOUR
  const { tick, refresh } = useRefreshTick(date)
  const fresh = useFresh<{ items: PrepItem[] }>(`/prep/items?date=${date}`, tick)

  // 保存中の行の見た目（楽観更新）と、保存が終わった行の値（次の取り直しが届くまで使う）
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const [saved, setSaved] = useState<Record<string, { checked: boolean; tick: number }>>({})
  const [error, setError] = useState<string | null>(null)
  const tickRef = useRef(tick)
  tickRef.current = tick
  // 日付が変わったら、前の日の保存の控えは捨てる
  useEffect(() => {
    void date
    setPending({})
    setSaved({})
    setError(null)
  }, [date])

  const got = fresh.status === 'ok' ? fresh.value : fresh.last?.value
  // 応答の形が違っても落ちない（items が無ければ0件として扱う）
  const base = Array.isArray(got?.items) ? got.items : []
  // 取り直しの応答が、保存の後に始まった物でなければ（tick が保存のときのまま）、保存した値を上に重ねる
  const items = base.map((i) => {
    if (i.id in pending) return { ...i, checked: pending[i.id] }
    const s = saved[i.id]
    if (s && !(fresh.status === 'ok' && tick > s.tick)) return { ...i, checked: s.checked }
    return i
  })
  const total = items.length
  const remaining = items.filter((i) => !i.checked).length

  const toggle = useCallback(
    async (item: PrepItem) => {
      const next = !item.checked
      setError(null)
      setPending((p) => ({ ...p, [item.id]: next }))
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setPending(({ [item.id]: _, ...rest }) => rest)
        setError('通信がありません。保存できませんでした。')
        return
      }
      try {
        await api(`/prep/items/${item.id}`, { method: 'PATCH', body: { checked: next } })
        // 保存できた値は、この後に始まる取り直しが届くまで使う
        setSaved((s) => ({ ...s, [item.id]: { checked: next, tick: tickRef.current } }))
        setPending(({ [item.id]: _, ...rest }) => rest)
        refresh()
      } catch {
        setPending(({ [item.id]: _, ...rest }) => rest)
        setError('保存できませんでした。もう一度押してください。')
      }
    },
    [refresh],
  )

  return {
    night,
    date,
    status: fresh.status,
    known: fresh.status === 'ok' || (fresh.status === 'checking' && fresh.last !== null),
    items,
    total,
    remaining,
    saving: pending,
    error,
    toggle,
    retry: refresh,
  }
}
