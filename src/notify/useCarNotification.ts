import { useEffect, useState } from 'react'

import type { HomeSchedule } from '@/home/useHomeSchedule'
import type { CarView } from '@/schedule/types'

/**
 * 車の通知は予約の確認画面を開くところまで。予約番号と終了時刻はサーバーに送らない
 * URL の # 以降で受け取り、本人の最新の予約と一致したときだけ1回開く。
 */
export function useCarNotification(
  { status, cars, retry }: Pick<HomeSchedule, 'status' | 'cars' | 'retry'>,
  open: (car: CarView, action: 'return' | 'extend' | undefined) => void,
) {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    // 開いたままのホームへ通知から戻ると # だけが変わることがある。
    const onHash = () => {
      const next = window.location.hash
      if (next.startsWith('#car-end=')) retry()
      setHash(next)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [retry])

  useEffect(() => {
    if (status !== 'ok' || !hash.startsWith('#car-end=') || hash !== window.location.hash) return
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    )
    setHash('')
    const params = new URLSearchParams(hash.slice(1))
    const now = Math.floor(Date.now() / 1000)
    const car = cars.find(
      (r) =>
        r.mine &&
        r.id === params.get('car-end') &&
        r.endAt === Number(params.get('until')) &&
        r.startAt <= now &&
        now < r.endAt,
    )
    const action = params.get('action')
    if (car) open(car, action === 'return' || action === 'extend' ? action : undefined)
  }, [status, cars, hash, open])
}
