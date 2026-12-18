import { ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'

import { RecyclingArt } from '@/home/ChoreArt'
import { api } from '@/lib/api'
import { addDays, type GarbageData, todayYmd } from './types'

/** 今日・明日の収集。決まりがない家族は表示せず、通信失敗は「収集なし」と区別する。 */
export function HomeGarbage({
  now = Date.now(),
  tick = 0,
  onOpen,
}: {
  now?: number
  tick?: number
  onOpen?: () => void
}) {
  const today = todayYmd(now)
  const [snapshot, setSnapshot] = useState<{ date: string; data: GarbageData | null }>()
  useEffect(() => {
    void tick
    let live = true
    api<GarbageData>('/garbage?days=2')
      .then((data) => live && setSnapshot({ date: today, data }))
      .catch(() => live && setSnapshot({ date: today, data: null }))
    return () => {
      live = false
    }
  }, [today, tick])
  if (snapshot?.date !== today) return null
  const { data } = snapshot
  if (data?.rules.length === 0) return null
  const on = (d: string) => data?.days.find((x) => x.date === d)?.names.join('、')
  const first = on(today)
  const next = on(addDays(today, 1))
  return (
    <button
      type="button"
      className="ui-card chore-tile chore-garbage"
      disabled={!onOpen}
      onClick={onOpen}
    >
      <span className="chore-heading" id="home-garbage">
        ゴミ出し{onOpen && <ChevronRight size={17} aria-hidden />}
      </span>
      <RecyclingArt />
      {!data ? (
        <span>収集日を取得できません</span>
      ) : !first && !next ? (
        <span className="chore-caption">今日・明日ともなし</span>
      ) : (
        <span className="chore-dates">
          {first && (
            <span>
              <b>今日</b>
              {first}
            </span>
          )}
          {next && (
            <span>
              <b>明日</b>
              {next}
            </span>
          )}
        </span>
      )}
    </button>
  )
}
