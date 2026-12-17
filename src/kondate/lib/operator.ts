import { useSyncExternalStore } from 'react'

import type { Member } from '@/kondate/api/schema'
import { getScope, onScopeChange } from '@/kondate/scope'

/*
 * いま操作している人（買い物で、誰がチェックしたかの印）。
 * 旧 kondate-ui は端末ごとに選んだが、おうちではログインした本人（おうちの members の ID）にする。
 * サーバーも、チェックした人を認証済みの本人で決め直す（server/kondate/shopping.ts）
 */
export function useOperatorId(_members?: Member[]): string | null {
  return useSyncExternalStore(
    onScopeChange,
    () => getScope()?.memberId ?? null,
    () => null,
  )
}
