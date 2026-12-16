import { useCallback, useEffect, useState } from 'react'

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
          setState({ status: 'signed-out' })
        } else if (res.ok) setState({ status: 'signed-in', me: (await res.json()) as Me })
        else setState({ status: 'error' })
      })
      .catch(() => alive && setState({ status: 'error' }))
    return () => {
      alive = false
    }
  }, [n])

  return [state, reload]
}

export async function logout(): Promise<void> {
  clearEventCache()
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
}
