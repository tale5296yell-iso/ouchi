import { useCallback, useEffect, useState } from 'react'

import { confirmScope, offlineScope, type Scope, wipeKondateDevice } from '@/kondate/scope'
import { clearEventCache } from '@/schedule/cache'

export type Me = {
  user: { id: string; loginId: string; displayName: string }
  isAdmin: boolean
  member: {
    id: string
    role: 'admin' | 'adult' | 'child'
    displayName: string
    color: string
    shortLabel: string
    family: { id: string; name: string }
  } | null
}

export type MeState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'error' }
  | { status: 'signed-in'; me: Me }
  /** 圏外で、最後に所属を確かめてから7日の内：こんだての買い物だけを開ける（kondate-merge.md の 4.8） */
  | { status: 'offline'; scope: Scope }

/** ログインしているか（GET /api/me）。401 ならログインの画面を出す */
export function useMe(): [MeState, () => void] {
  const [state, setState] = useState<MeState>({ status: 'loading' })
  const [n, setN] = useState(0)
  const reload = useCallback(() => setN((x) => x + 1), [])

  useEffect(() => {
    void n
    let alive = true
    fetch('/api/me', { credentials: 'same-origin' })
      .then(async (res) => {
        if (!alive) return
        if (res.status === 401) {
          clearEventCache()
          void wipeKondateDevice()
          setState({ status: 'signed-out' })
        } else if (res.ok) {
          const me = (await res.json()) as Me
          // こんだての端末の控えの持ち主を確かめる（家族に入っていない・前と違う所属なら消す）
          await confirmScope(
            me.member
              ? { userId: me.user.id, memberId: me.member.id, familyId: me.member.family.id }
              : null,
          )
          if (alive) setState({ status: 'signed-in', me })
        } else setState({ status: 'error' })
      })
      .catch(() => {
        if (!alive) return
        const scope = offlineScope()
        setState(scope ? { status: 'offline', scope } : { status: 'error' })
      })
    return () => {
      alive = false
    }
  }, [n])

  return [state, reload]
}

export async function logout(): Promise<void> {
  clearEventCache()
  await wipeKondateDevice()
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
}
