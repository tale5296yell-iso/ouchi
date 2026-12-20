/*
 * Service Worker の通知の受け取り（vite.config.ts の workbox.importScripts で読み込む）。
 * 通知の文はサーバーが決まった文だけを送る（件名・場所・名前を入れない）。
 */
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = data.title || 'おうち'
  const car = data.url?.startsWith('/#car-end=')
  const actions = car
    ? [
        { action: 'return', title: '帰ってきた' },
        { action: 'extend', title: '延長する' },
      ].slice(0, self.Notification?.maxActions ?? 2)
    : []
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || 'お知らせがあります',
      icon: '/icons/morning/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      data: { url: data.url || '/' },
      ...(actions.length ? { actions } : {}),
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/', self.location.origin)
  // 予約は更新せず、ログイン後に内容を確かめる画面へ。ボタンのない端末では予約の詳細を開く。
  if (
    url.hash.startsWith('#car-end=') &&
    (event.action === 'return' || event.action === 'extend')
  ) {
    url.hash += `&action=${event.action}`
  }
  const destination = url.origin === self.location.origin ? url.href : self.location.origin
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      for (const c of list) {
        if ('focus' in c && 'navigate' in c) {
          const opened = await c.navigate(destination).catch(() => null)
          if (opened) return opened.focus()
        }
      }
      return self.clients.openWindow(destination)
    }),
  )
})
