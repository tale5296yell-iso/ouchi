import { useEffect, useState } from 'react'
import type { Me } from '@/auth/useMe'
import { dateInput } from '@/schedule/date'
import { useRefreshTick } from './useHomeData'
import { useHomeMeals } from './useHomeMeals'
import { useHomeSchedule } from './useHomeSchedule'

const nowSec = () => Math.floor(Date.now() / 1000)

/** 主役、予定欄、シートで同じ時刻と同じ応答を使う。 */
export function useHomeFeed(me: Me, onMismatch: () => void, initiallyExpanded = false) {
  const [expanded, setExpanded] = useState(initiallyExpanded)
  const [now, setNow] = useState(nowSec)
  const date = dateInput(now)
  // 時刻は1分ごと（主役の「あと○分」と背景）。取得は別に取り直す（U2-0）
  useEffect(() => {
    let id: ReturnType<typeof setTimeout>
    const sync = () => {
      clearTimeout(id)
      setNow(nowSec())
      id = setTimeout(sync, 60_000 - (Date.now() % 60_000))
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('online', sync)
    return () => {
      clearTimeout(id)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('online', sync)
    }
  }, [])
  const { tick } = useRefreshTick(date)
  const schedule = useHomeSchedule(me, date, tick, onMismatch)
  const meals = useHomeMeals(me, date, tick)
  return { now, tick, schedule, meals, expanded, setExpanded }
}

export type HomeFeed = ReturnType<typeof useHomeFeed>
