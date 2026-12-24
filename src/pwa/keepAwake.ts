import { createContext, useEffect, useEffectEvent, useState } from 'react'
import { isIos, isStandalone } from './install'
import { useWakeHistory } from './wakeHistory'

const retryDelays = [1000, 3000, 8000]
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
  const [notice, setNotice] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const { history, record, clearHistory } = useWakeHistory()
  const log = useEffectEvent(record)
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
    let attempts = 0
    let acquiredAt = 0
    let warned = false
    let timer: number | undefined
    let dismiss: number | undefined

    function visible() {
      return !away && document.visibilityState === 'visible'
    }

    function interrupted(reason: '端末が解除' | '取得失敗' | '取得を許可されず') {
      setActive(false)
      if (!visible()) return
      log(reason)
      const delay = retryDelays[attempts]
      if (delay !== undefined) {
        setRetrying(true)
        timer = window.setTimeout(() => {
          attempts++
          void acquire('自動で復旧')
        }, delay)
        return
      }
      setRetrying(false)
      if (!warned) {
        log('自動再試行を終了')
        warned = true
        setNotice(true)
        dismiss = window.setTimeout(() => setNotice(false), 6000)
      }
    }

    // バックグラウンドやログアウトの後に遅れて届いた要求も解放する。
    function release() {
      generation++
      window.clearTimeout(timer)
      window.clearTimeout(dismiss)
      attempts = 0
      warned = false
      setNotice(false)
      setRetrying(false)
      pending = false
      const old = lock
      lock = undefined
      if (old && !old.released) void old.release().catch(() => {})
      setActive(false)
    }

    async function acquire(source?: '自動で復旧' | '再表示で取得' | '操作で復旧') {
      if (!visible() || pending || (lock && !lock.released)) return
      window.clearTimeout(timer)
      lock = undefined
      pending = true
      const request = generation
      try {
        const next = await navigator.wakeLock.request('screen')
        if (generation !== request || document.visibilityState !== 'visible') {
          await next.release().catch(() => {})
          return
        }
        if (next.released) {
          interrupted('端末が解除')
          return
        }
        lock = next
        acquiredAt = performance.now()
        window.clearTimeout(dismiss)
        setNotice(false)
        setRetrying(false)
        setActive(true)
        if (source) log(source)
        next.addEventListener(
          'release',
          () => {
            if (lock !== next) return
            lock = undefined
            // 取得直後の解除を繰り返す端末では、成功だけで回数を戻さない。
            if (performance.now() - acquiredAt >= 30_000) {
              attempts = 0
              warned = false
            }
            interrupted('端末が解除')
          },
          { once: true },
        )
      } catch (error) {
        if (request === generation)
          interrupted(
            error instanceof DOMException && error.name === 'NotAllowedError'
              ? '取得を許可されず'
              : '取得失敗',
          )
      } finally {
        if (request === generation) pending = false
      }
    }

    function tap(event: MouseEvent) {
      // オフや履歴消去の操作で余分な取得を始めない。
      if (event.target instanceof Element && event.target.closest('[data-wake-control]')) return
      void acquire('操作で復旧')
    }
    function resume() {
      void acquire('再表示で取得')
    }
    function visibility() {
      if (document.visibilityState === 'visible') resume()
      else release()
    }
    function hide() {
      away = true
      release()
    }
    function show() {
      away = false
      resume()
    }

    document.addEventListener('visibilitychange', visibility)
    document.addEventListener('click', tap, true)
    window.addEventListener('focus', resume)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    void acquire()
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      document.removeEventListener('click', tap, true)
      window.removeEventListener('focus', resume)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      release()
    }
  }, [enabled, supported])

  return { supported, enabled, active, unsaved, toggle, notice, retrying, history, clearHistory }
}
