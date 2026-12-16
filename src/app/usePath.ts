import { useCallback, useSyncExternalStore } from 'react'

/* 小さな道案内。タブの数だけなので、ルーターの部品は入れない */

function subscribe(listener: () => void): () => void {
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}

const getPath = () => window.location.pathname

export function usePath(): [string, (to: string) => void] {
  const path = useSyncExternalStore(subscribe, getPath, getPath)
  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname) return
    window.history.pushState(null, '', to)
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.scrollTo(0, 0)
  }, [])
  return [path, navigate]
}
