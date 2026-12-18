import { useEffect, useMemo, useReducer, useState } from 'react'
import type { Me } from '@/auth/useMe'
import type { HomeData } from '@/kondate/api/schema'
import { hasAllergy } from '@/kondate/lib/allergen'
import { ApiError, api } from '@/lib/api'

type Result =
  | { status: 'closed' | 'error' | 'loading' }
  | { status: 'ok'; home: HomeData; allergy: boolean }

/** 主役と料理を同じ取得結果で描く。前の日・別の家族の警告や料理は再利用しない。 */
export function useHomeMeals(me: Me, date: string, tick: number) {
  const [attempt, retry] = useReducer((n: number) => n + 1, 0)
  const scope = JSON.stringify([me.user.id, me.member?.family.id, me.member?.id, me.member?.role])
  const enabled = !!me.member
  const request = useMemo(
    () => ({ scope, date, tick, attempt, enabled }),
    [scope, date, tick, attempt, enabled],
  )
  const [result, setResult] = useState<{ request: typeof request; data: Result }>()
  useEffect(() => {
    if (!request.enabled) return
    let active = true
    api<HomeData>(`/kondate/home?date=${request.date}`)
      .then((home) => {
        if (!active) return
        if (home.date !== request.date) {
          setResult({ request, data: { status: 'error' } })
          return
        }
        const allergy = home.meals.some((m) => m.dishes.some((d) => hasAllergy(d.ngMatches)))
        setResult({ request, data: { status: 'ok', home, allergy } })
      })
      .catch((e: unknown) => {
        if (!active) return
        const error = e instanceof ApiError && e.status === 403 && e.data.error
        const closed =
          error && typeof error === 'object' && 'code' in error && error.code === 'kondate_closed'
        setResult({ request, data: { status: closed ? 'closed' : 'error' } })
      })
    return () => {
      active = false
    }
  }, [request])
  const data: Result = !enabled
    ? { status: 'closed' }
    : result?.request === request
      ? result.data
      : { status: 'loading' }
  return { ...data, retry }
}
export type HomeMeals = ReturnType<typeof useHomeMeals>
