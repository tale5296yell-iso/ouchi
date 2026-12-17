import { useEffect, useRef, useState } from 'react'

/** チェックしてから「購入済み」にまとめるまでの時間。指の下で行が動かないようにする */
export const SETTLE_MS = 1000

/** チェックした直後の品目を、約1秒そのままの場所に残す（いつでも用・来週用で共通） */
export function useSettling() {
  const [settling, setSettling] = useState<ReadonlySet<string>>(new Set())
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  useEffect(() => {
    const t = timers.current
    return () => {
      for (const id of t.values()) clearTimeout(id)
    }
  }, [])

  function settle(id: string) {
    setSettling((s) => new Set(s).add(id))
    const prev = timers.current.get(id)
    if (prev) clearTimeout(prev)
    timers.current.set(
      id,
      setTimeout(() => {
        setSettling((s) => {
          const next = new Set(s)
          next.delete(id)
          return next
        })
        timers.current.delete(id)
      }, SETTLE_MS),
    )
  }

  return { settling, settle }
}
