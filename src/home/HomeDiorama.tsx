import { useEffect, useState } from 'react'

import { api } from '@/lib/api'
import { DAY, startOfDay, timeLabel, type Ymd, ymdOf } from '@/schedule/date'
import type { CarView, Member } from '@/schedule/types'

/*
 * ホームのジオラマ（PR 2-6、requirements.md の 4.10）。
 * - 家と車の画像は home（車あり）と away（予約中）の2枚だけを、比率（3:2）を保って切り替える
 * - 今の時刻にかかる確定の車の予約があれば away。1分ごとに見直す
 * - 画像はログインの後だけ API から読む（/api/assets/home-image）。読めないときは同じ比率の無地の枠
 * - 時刻は背景の色で表す（天気は2版）
 */

const nowSec = () => Math.floor(Date.now() / 1000)

/** 朝・昼・夕・夜の背景 */
function skyOf(t: number): string {
  const h = new Date((t + 9 * 3600) * 1000).getUTCHours()
  if (h >= 5 && h < 10) return 'linear-gradient(#fbe3c8, #fdf6ec)'
  if (h >= 10 && h < 16) return 'linear-gradient(#cfe6f5, #f3f8fb)'
  if (h >= 16 && h < 19) return 'linear-gradient(#f6c9a8, #f9e7d6)'
  return 'linear-gradient(#2c3e57, #55688a)'
}

export function HomeDiorama() {
  const [members, setMembers] = useState<Member[]>([])
  const [now, setNow] = useState(nowSec)
  const [cars, setCars] = useState<CarView[] | null>(null)
  const [broken, setBroken] = useState<Record<string, boolean>>({})
  const today: Ymd = ymdOf(now)
  const from = startOfDay(today)

  useEffect(() => {
    const id = setInterval(() => setNow(nowSec()), 60_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    let alive = true
    api<{ members: Member[] }>('/family')
      .then((r) => alive && setMembers(r.members))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    api<{ reservations: CarView[] }>(`/car?from=${from}&to=${from + DAY}`)
      .then((r) => alive && setCars(r.reservations))
      .catch(() => alive && setCars(null))
    return () => {
      alive = false
    }
  }, [from])

  const current = cars?.find((r) => r.startAt <= now && now < r.endAt)
  const state = current ? 'away' : 'home'
  const name = (r: CarView) =>
    (r.reservedBy && members.find((m) => m.id === r.reservedBy)?.displayName) || ''
  const upcoming = (cars ?? []).filter((r) => r.endAt > now)

  return (
    <section aria-labelledby="diorama-title" className="flex flex-col gap-2">
      <h2 id="diorama-title" className="sr-only">
        家と車
      </h2>
      <div
        className="relative aspect-[3/2] w-full overflow-hidden rounded-2xl"
        style={{ background: skyOf(now) }}
      >
        {!broken[state] && (
          <img
            key={state}
            src={`/api/assets/home-image?state=${state}`}
            alt={state === 'away' ? '家の絵（車は出かけています）' : '家の絵（車は家にあります）'}
            className="absolute inset-0 size-full object-contain"
            onError={() => setBroken((b) => ({ ...b, [state]: true }))}
          />
        )}
      </div>
      <div className="rounded-2xl bg-white p-4 shadow-sm">
        {cars === null ? (
          <p className="text-ink/70">車の予約を読み込めませんでした。</p>
        ) : upcoming.length === 0 ? (
          <p>今日は車の予約はありません。</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {upcoming.map((r) => (
              <li key={r.id} className={r === current ? 'font-bold' : ''}>
                {r === current ? '車の予約あり（使用中）' : '車の予約あり'}：
                {timeLabel({ ...r, allDay: false }, today)} {name(r)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
