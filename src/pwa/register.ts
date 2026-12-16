import { registerSW } from 'virtual:pwa-register'

import { setUpdateHandler, setUpdateState } from './updates'

/*
 * Service Worker の登録。virtual:pwa-register はここからだけ使う（テストではこのファイルごと差し替える）。
 * プレビューページ用ビルド・pnpm dev・単体テストでは、vite-plugin-pwa が何もしない版に置き換える。
 *
 * ホーム画面のアプリは新しい版を確かめる機会が少ないので、前面に戻ったときにも確かめる
 * （src/db/sync.ts の「前面に戻ったら送る」と同じ考え方）。
 */

let started = false

export function startPwa(): void {
  if (started || typeof window === 'undefined') return
  started = true

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      setUpdateState({ needRefresh: true })
    },
    onOfflineReady() {
      setUpdateState({ offlineReady: true })
    },
    onRegisteredSW(_url, registration) {
      // E2E で Service Worker を止めているときなどは registration がない
      if (!registration) return
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || !navigator.onLine) return
        registration.update().catch(() => {
          // 確かめられなかったときは、次に前面に戻ったときにまた確かめる
        })
      })
    },
    onRegisterError() {
      // 登録できなくても、アプリは Service Worker なしでそのまま動かす
    },
  })

  setUpdateHandler(() => updateSW(true))
}
