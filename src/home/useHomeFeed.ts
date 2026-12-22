import { useEffect, useState } from 'react'
import type { Me } from '@/auth/useMe'
import { DAY, dateInput } from '@/schedule/date'
import { useRefreshTick } from './useHomeData'
import { useHomeMeals } from './useHomeMeals'
import { useHomeSchedule } from './useHomeSchedule'
import { useTonight } from './useTonight'
import { jstHour } from './weatherScene'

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
  // 下部の進捗と、20時以降に上部で操作する持ち物は同じ一覧を使う。
  const tomorrow = me.member ? dateInput(now + DAY) : null
  const tonightDate = jstHour(now) >= 20 ? tomorrow : null
  const prep = useTonight(
    tomorrow,
    tick,
    me.member
      ? { userId: me.user.id, memberId: me.member.id, familyId: me.member.family.id }
      : null,
    !!tonightDate,
  )
  return {
    onMismatch,
    viewerId: me.member?.id,
    viewerScope: JSON.stringify([me.user.id, me.member?.id, me.member?.family.id]),
    now,
    tick,
    schedule,
    meals,
    prep,
    tonightDate,
    expanded,
    setExpanded,
  }
}

export type HomeFeed = ReturnType<typeof useHomeFeed>
