import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import { carMessage } from './notify/car'

/** 公開する Service Worker の実ファイルで、通知の表示とタップ時の遷移を確かめる。 */
function worker(maxActions = 2) {
  const handlers: Record<string, (event: unknown) => void> = {}
  const showNotification = vi.fn()
  const openWindow = vi.fn()
  const matchAll = vi.fn().mockResolvedValue([])
  const origin = 'https://example.com'
  const self = {
    addEventListener: (name: string, fn: (event: unknown) => void) => {
      handlers[name] = fn
    },
    registration: { showNotification },
    Notification: { maxActions },
    clients: { openWindow, matchAll },
    location: { origin },
  }
  runInNewContext(readFileSync('public/push-handler.js', 'utf8'), { self, URL })
  const push = (message: unknown) => {
    handlers.push({ data: { json: () => message }, waitUntil: vi.fn() })
    return showNotification.mock.calls[0][1]
  }
  const click = async (data: unknown, action = '') => {
    const waitUntil = vi.fn()
    handlers.notificationclick({ action, notification: { data, close: vi.fn() }, waitUntil })
    await waitUntil.mock.calls[0][0]
  }
  return { origin, push, click, openWindow, matchAll }
}

const message = carMessage({ ref_id: 'r1', user_id: 'u1', fire_at: 10000 })
it('車の通知ボタンで予約の確認画面を開く。開いている画面を優先する', async () => {
  const { push, click, matchAll, openWindow, origin } = worker()
  const notice = push(message)
  expect(notice.actions).toEqual([
    { action: 'return', title: '帰ってきた' },
    { action: 'extend', title: '延長する' },
  ])
  const focus = vi.fn()
  const navigate = vi.fn().mockResolvedValue({ focus })
  matchAll.mockResolvedValue([{ navigate, focus }])
  await click(notice.data, 'return')
  expect(navigate).toHaveBeenCalledWith(`${origin}/#car-end=r1&until=10900&action=return`)
  expect(focus).toHaveBeenCalled()
  expect(openWindow).not.toHaveBeenCalled()
  matchAll.mockResolvedValue([])
  await click(notice.data, 'extend')
  expect(openWindow).toHaveBeenCalledWith(`${origin}/#car-end=r1&until=10900&action=extend`)
})

it('ボタンを表示できない端末では通常のタップで車の詳細を開く', async () => {
  const { push, click, openWindow, origin } = worker(0)
  const notice = push(message)
  expect(notice.actions).toBeUndefined()
  await click(notice.data)
  expect(openWindow).toHaveBeenCalledWith(`${origin}/#car-end=r1&until=10900`)
})

it('予定の通知には車のボタンを追加しない', async () => {
  const { push, click, openWindow, origin } = worker()
  const notice = push({ title: 'おうち', body: '予定の通知があります', url: '/schedule' })
  expect(notice.actions).toBeUndefined()
  await click(notice.data)
  expect(openWindow).toHaveBeenCalledWith(`${origin}/schedule`)
})
