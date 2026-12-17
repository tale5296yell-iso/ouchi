import { api } from '@/lib/api'
import { detectPlatform, isStandalone } from '@/pwa/install'

/* この端末で通知を受け取る準備（暮らしの「通知」と「試す」で使う） */

/** 通知を使えないときの説明（使えるなら null） */
export function supportText(): string | null {
  if (
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return detectPlatform() === 'ios' && !isStandalone()
      ? 'iPhone では、ホーム画面に追加したアイコンから開いたときだけ通知を使えます。'
      : 'このブラウザーは通知に対応していません。'
  }
  return null
}

export function deviceLabel(): string {
  const p = detectPlatform()
  return p === 'ios' ? 'iPhone' : p === 'android' ? 'Android' : 'パソコン'
}

/** VAPID の公開鍵（base64url）をブラウザーに渡す形に */
function keyBytes(b64u: string): Uint8Array<ArrayBuffer> {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/**
 * 通知の許可を求め（ボタンを押したときだけ）、この端末を届け先に登録する。
 * 戻り値は、人に見せる結果の文
 */
export async function registerThisDevice(
  onPermission?: (p: NotificationPermission) => void,
): Promise<string> {
  const p = await Notification.requestPermission()
  onPermission?.(p)
  if (p !== 'granted') return '通知が許可されませんでした。端末の設定から許可できます。'
  const { key } = await api<{ key: string }>('/push/public-key')
  const reg = await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(key),
    }))
  await api('/push/devices', {
    method: 'POST',
    body: { ...sub.toJSON(), label: deviceLabel() },
  })
  return 'この端末で受け取れるようにしました。'
}
