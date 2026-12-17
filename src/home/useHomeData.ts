import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '@/lib/api'

/*
 * ホームの取得と取り直し（段階U2 の U2-0。docs/plans/home-u2.md の 7章）。
 * - 取り直すきっかけ：画面に戻ったとき（visibilitychange）・通信が戻ったとき（online）・日付が変わったとき・
 *   表示中は3分ごと・操作の成功の後（refresh を呼ぶ）
 * - 古い応答で新しい結果を上書きしない（7.2a）：要求ごとに世代を進め、今の世代と道筋（path）が合う応答だけを使う。
 *   成功も失敗も、古い世代の物は捨てる
 * - 「確かめています（取得中）」「確かめられません（失敗）」「成功」を分ける。取り直しの間も、最後の成功は
 *   `last` に残す（取得の時刻つき）。使ってよいかは呼ぶ側が決める（車は 10分以内の「予約あり」の参考だけ。carStatus）
 */

export const REFRESH_MS = 3 * 60 * 1000
export const CACHE_MS = 10 * 60 * 1000

export type Fresh<T> =
  | { status: 'checking'; last: { value: T; at: number } | null }
  | { status: 'error'; last: { value: T; at: number } | null }
  | { status: 'ok'; value: T; at: number }

/** 取り直しのきっかけ（数が進むたびに取り直す）。day は日付が変わったときに変わる値 */
export function useRefreshTick(day: string) {
  const [tick, setTick] = useState(0)
  const bump = useCallback(() => setTick((n) => n + 1), [])
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') bump()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', bump)
    const id = setInterval(() => {
      if (document.visibilityState !== 'hidden') bump()
    }, REFRESH_MS)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', bump)
      clearInterval(id)
    }
  }, [bump])
  // 日付が変わったら取り直す（最初の描画では取り直さない）
  const firstDay = useRef(day)
  useEffect(() => {
    if (day !== firstDay.current) {
      firstDay.current = day
      bump()
    }
  }, [day, bump])
  return { tick, refresh: bump }
}

/** path を取得し、tick が進むたびに取り直す。古い世代の応答は捨てる */
export function useFresh<T>(path: string, tick: number): Fresh<T> {
  const [s, setS] = useState<Fresh<T>>({ status: 'checking', last: null })
  const generation = useRef(0)
  const lastOk = useRef<{ value: T; at: number; path: string } | null>(null)
  useEffect(() => {
    void tick
    const mine = ++generation.current
    // 道筋が変わったら（日付が変わった等）、前の道筋の成功は引き継がない
    const last = lastOk.current?.path === path ? lastOk.current : null
    setS({ status: 'checking', last: last && { value: last.value, at: last.at } })
    api<T>(path)
      .then((value) => {
        if (mine !== generation.current) return
        const at = Date.now()
        lastOk.current = { value, at, path }
        setS({ status: 'ok', value, at })
      })
      .catch(() => {
        if (mine !== generation.current) return
        setS({ status: 'error', last: last && { value: last.value, at: last.at } })
      })
  }, [path, tick])
  return s
}

type Car = { startAt: number; endAt: number }

/**
 * 車の欄に出してよい状態（7.2a・7.3）。
 * - 成功：その一覧で判断する（今の予約・次の予約・予約なし）
 * - 取得中・失敗：10分以内の最後の成功に「今の予約」があれば、それだけを参考に出す（予約ありの表示にだけ使う）。
 *   それ以外は「確かめています」「確かめられません（最後の確認）」で、空きとは言わない
 */
export function carStatus<T extends Car>(
  fresh: Fresh<T[]>,
  nowSec: number,
  nowMs = Date.now(),
):
  | { kind: 'ok'; current: T | undefined; next: T | undefined }
  | { kind: 'checking'; current: T | undefined }
  | { kind: 'error'; current: T | undefined; lastAt: number | null } {
  const pick = (list: T[]) => ({
    current: list.find((r) => r.startAt <= nowSec && nowSec < r.endAt),
    next: list.filter((r) => r.startAt > nowSec).sort((a, b) => a.startAt - b.startAt)[0],
  })
  if (fresh.status === 'ok') return { kind: 'ok', ...pick(fresh.value) }
  const recent = fresh.last && nowMs - fresh.last.at <= CACHE_MS ? fresh.last : null
  const current = recent ? pick(recent.value).current : undefined
  if (fresh.status === 'checking') return { kind: 'checking', current }
  return { kind: 'error', current, lastAt: fresh.last?.at ?? null }
}
