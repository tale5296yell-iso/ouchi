import { useLayoutEffect } from 'react'
import { useDisplay } from './display'

export function useTheme() {
  const { theme } = useDisplay()
  useLayoutEffect(() => {
    const media = theme === 'system' ? window.matchMedia?.('(prefers-color-scheme: dark)') : null
    const apply = () => {
      const dark = theme === 'dark' || media?.matches
      const root = document.documentElement
      root.dataset.theme = dark ? 'dark' : 'light'
      root.style.removeProperty('background-color')
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      if (meta) meta.content = dark ? '#131d1b' : '#FCFAF5'
    }
    apply()
    media?.addEventListener('change', apply)
    return () => media?.removeEventListener('change', apply)
  }, [theme])
}
