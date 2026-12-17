import { useEffect, useState } from 'react'

import { api } from '@/lib/api'
import { addDays, type GarbageData, todayYmd } from './types'

/** ホームの「ゴミ出し」：今日と明日に出すゴミ。決まりが無ければ出さない */
export function HomeGarbage({ now = Date.now() }: { now?: number }) {
  const [data, setData] = useState<GarbageData | null>(null)
  useEffect(() => {
    let live = true
    api<GarbageData>('/garbage?days=2')
      .then((d) => live && setData(d))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  if (!data || data.rules.length === 0) return null
  const today = todayYmd(now)
  const tomorrow = addDays(today, 1)
  const on = (d: string) => data.days.find((x) => x.date === d)?.names ?? []
  return (
    <section
      aria-labelledby="home-garbage"
      className="flex flex-col gap-1 rounded-2xl bg-white p-4 shadow-sm"
    >
      <h2 id="home-garbage" className="text-lg">
        ゴミ出し
      </h2>
      {(
        [
          ['今日', on(today)],
          ['明日', on(tomorrow)],
        ] as const
      ).map(([label, names]) => (
        <p key={label}>
          <span className="font-bold">{label}：</span>
          {names.length > 0 ? names.join('、') : 'なし'}
        </p>
      ))}
    </section>
  )
}
