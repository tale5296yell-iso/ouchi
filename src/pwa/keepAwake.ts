import { createContext, useEffect, useState } from 'react'
import { isIos, isStandalone } from './install'

const key = 'ouchi:keep-awake'

function preference() {
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'on' || saved === 'off') return saved === 'on'
  } catch {
    // 保存できない場合も、この画面での切り替えは使える。
  }
  return isStandalone()
}

// 古いiOSのホーム画面アプリは取得に成功しても消灯する（WebKit 254545）。
function supportedHere() {
  if (typeof navigator.wakeLock?.request !== 'function') return false
  if (!isStandalone() || !isIos()) return true
  const version = /OS (\d+)[_.](\d+)/.exec(navigator.userAgent)
  return (
    !version || Number(version[1]) > 18 || (Number(version[1]) === 18 && Number(version[2]) >= 4)
  )
}

export const KeepAwakeContext = createContext<ReturnType<typeof useKeepAwake> | null>(null)

/** ログイン後の共通の枠で管理する。タブの移動や設定画面を閉じる操作では解除しない。 */
export function useKeepAwake() {
  const [enabled, setEnabled] = useState(preference)
  const [unsaved, setUnsaved] = useState(false)
  const [active, setActive] = useState(false)
  const supported = supportedHere()

  function toggle(on: boolean) {
    setEnabled(on)
    try {
      localStorage.setItem(key, on ? 'on' : 'off')
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }

  useEffect(() => {
    if (!enabled || !supported) {
      setActive(false)
      return
    }
    let lock: WakeLockSentinel | undefined
    let pending = false
    let generation = 0
    let away = false

    // バックグラウンドやログアウトの後に遅れて届いた要求も解放する。
    function release() {
      generation++
      pending = false
      const old = lock
      lock = undefined
      if (old && !old.released) void old.release().catch(() => {})
      setActive(false)
    }

    async function acquire() {
      if (away || document.visibilityState !== 'visible' || pending || (lock && !lock.released))
        return
      pending = true
      const request = generation
      try {
        const next = await navigator.wakeLock.request('screen')
        if (generation !== request || document.visibilityState !== 'visible') {
          await next.release().catch(() => {})
          return
        }
        lock = next
        setActive(!next.released)
        next.addEventListener(
          'release',
          () => {
            if (lock !== next) return
            lock = undefined
            setActive(false)
            // 端末による解除時に再要求を繰り返さない。復帰か次の操作を待つ。
          },
          { once: true },
        )
      } catch {
        if (request === generation) setActive(false)
      } finally {
        if (request === generation) pending = false
      }
    }

    function visibility() {
      if (document.visibilityState === 'visible') void acquire()
      else release()
    }
    function hide() {
      away = true
      release()
    }
    function show() {
      away = false
      void acquire()
    }

    document.addEventListener('visibilitychange', visibility)
    document.addEventListener('click', acquire, true)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    void acquire()
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      document.removeEventListener('click', acquire, true)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      release()
    }
  }, [enabled, supported])

  return { supported, enabled, active, unsaved, toggle }
}
