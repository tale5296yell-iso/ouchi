import { ApiError, api } from '@/lib/api'
import { dateInput } from '@/schedule/date'
import type { ShoppingOperation } from './EventShopping'
import type { usePackingScope } from './PackingScope'

export type PrepScope = NonNullable<ReturnType<typeof usePackingScope>>
export type PrepDraft = {
  packing: string[]
  shopping: ShoppingOperation[]
  packingInput: string
  shoppingInput: string
}

export const emptyPrep: PrepDraft = {
  packing: [],
  shopping: [],
  packingInput: '',
  shoppingInput: '',
}

export function prepHeaders({ userId, memberId, familyId }: PrepScope) {
  return { 'X-Prep-User': userId, 'X-Prep-Member': memberId, 'X-Prep-Family': familyId }
}

export type PrepTarget = { eventId: string; startAt: number; token: string }
export type PendingPrep = Pick<PrepDraft, 'packing' | 'shopping'> & {
  scope: PrepScope
  startAt: number
  target?: PrepTarget
  problem?: string
}

// 予定は保存済み。成功したものを除いて返し、再試行でも同じ品のIDと予定の版を使う。
export async function savePrep(pending: PendingPrep): Promise<PendingPrep | null> {
  const { scope, startAt, target } = pending
  if (!target?.eventId || !target.token || target.startAt !== startAt)
    return {
      ...pending,
      target: undefined,
      problem: '対象の回を確認できません。「予定」の週表示から準備してください。',
    }

  const rest: PendingPrep = { ...pending, shopping: [], problem: undefined }
  function denied(): PendingPrep {
    scope.onMismatch?.()
    return {
      scope,
      startAt,
      packing: [],
      shopping: [],
      problem: 'ログイン状態を確認してください。',
    }
  }
  function failed(e: unknown) {
    rest.problem =
      e instanceof ApiError && e.status !== 0
        ? e.message
        : '通信を確認して、もう一度お試しください。'
    // 品物単位の競合や持ち物の上限で、ほかの品の登録まで止めない。
    return e instanceof ApiError && [400, 409].includes(e.status)
  }
  if (pending.packing.length) {
    try {
      await api('/prep/event-items', {
        method: 'POST',
        headers: prepHeaders(scope),
        body: { date: dateInput(startAt), titles: pending.packing, target },
      })
      rest.packing = []
    } catch (e) {
      if (e instanceof ApiError && [401, 403].includes(e.status)) return denied()
      if (!failed(e) || (e instanceof ApiError && e.status === 409)) {
        return {
          ...rest,
          shopping: pending.shopping,
          target: e instanceof ApiError && [404, 409].includes(e.status) ? undefined : rest.target,
        }
      }
    }
  }
  for (const [index, item] of pending.shopping.entries()) {
    try {
      await api('/kondate/event-shopping', {
        method: 'POST',
        body: { memberId: scope.memberId, familyId: scope.familyId, ...target, ...item },
      })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return denied()
      rest.shopping.push(item)
      if (!failed(e)) {
        rest.shopping.push(...pending.shopping.slice(index + 1))
        break
      }
    }
  }
  return rest.packing.length || rest.shopping.length ? rest : null
}
