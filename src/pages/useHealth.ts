import { useEffect, useState } from 'react'

export type Health = 'loading' | 'ok' | 'error'

/** API（/api/health）につながるか */
export function useHealth(): Health {
  const [health, setHealth] = useState<Health>('loading')
  useEffect(() => {
    let alive = true
    fetch('/api/health')
      .then((res) => alive && setHealth(res.ok ? 'ok' : 'error'))
      .catch(() => alive && setHealth('error'))
    return () => {
      alive = false
    }
  }, [])
  return health
}
