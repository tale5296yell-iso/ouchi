import { useCallback, useEffect, useState } from 'react'

import { api } from '@/lib/api'
import { detectPlatform, isStandalone } from '@/pwa/install'

/*
 * 通知の試し（PR 1-1。roadmap.md の段階1）。暮らしのタブの「試す」に置く。
 * 実機で、許可・受信・取り消し・重複を確かめる。結果は PR の「確かめ方」に書く。
 */
type Job = { id: string; status: string; fireAt: number; sentAt: number | null; dedupeKey: string }
type Device = { id: string; label: string; disabledAt: number | null }

const STATUS: Record<string, string> = {
  pending: '送る前',
  sent: '送った',
  cancelled: '取り消した',
  failed: '届け先なし・失敗',
}
const button = 'min-h-11 rounded-xl border border-ink/20 px-4 font-bold disabled:opacity-50'
const primary =
  'min-h-11 rounded-xl bg-(--tab-strong) px-4 font-bold text-white disabled:opacity-50'

function supportText(): string | null {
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

function deviceLabel(): string {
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

export function PushTrial() {
  const unsupported = supportText()
  const [permission, setPermission] = useState(() =>
    'Notification' in window ? Notification.permission : 'default',
  )
  const [devices, setDevices] = useState<Device[]>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const [d, j] = await Promise.all([
        api<{ devices: Device[] }>('/push/devices'),
        api<{ jobs: Job[] }>('/push/jobs'),
      ])
      setDevices(d.devices)
      setJobs(j.jobs)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const run = async (f: () => Promise<string | undefined>) => {
    setBusy(true)
    setMessage(null)
    try {
      const m = await f()
      if (m) setMessage(m)
      await load()
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const subscribe = () =>
    run(async () => {
      // 許可はボタンを押したときだけ求める
      const p = await Notification.requestPermission()
      setPermission(p)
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
    })

  const send = (delay: number, dedupeKey?: string) =>
    run(async () => {
      const r = await api<{ duplicate: boolean; delivered: boolean | null }>('/push/test', {
        method: 'POST',
        body: { delay, dedupeKey },
      })
      if (r.duplicate) return '同じ通知はもう送ったので、送りませんでした（重複を防げています）。'
      if (delay === 0 && !r.delivered) {
        return '届けられませんでした。先に「この端末で通知を受け取る」を押して、通知を許可してください。'
      }
      return delay === 0
        ? '送りました。通知が出たか確かめてください。'
        : `${delay} 秒ほど後に送ります（1分ごとに確かめるので、少しずれます）。`
    })

  const ready = devices.some((d) => !d.disabledAt)

  if (unsupported) return <p>{unsupported}</p>

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink/70">
        許可：{permission === 'granted' ? '許可済み' : permission === 'denied' ? '拒否' : 'まだ'}
        ・受け取る端末：{devices.filter((d) => !d.disabledAt).length} 台
      </p>
      <button type="button" className={`${primary} self-start`} disabled={busy} onClick={subscribe}>
        この端末で通知を受け取る
      </button>
      {!ready && (
        <p className="text-sm">
          まず上のボタンを押して、通知を許可してください。許可すると、送るボタンを押せるようになります。
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy || !ready} onClick={() => send(0)}>
          今すぐ送る
        </button>
        <button type="button" className={button} disabled={busy || !ready} onClick={() => send(60)}>
          1分後に送る
        </button>
        <button
          type="button"
          className={button}
          disabled={busy || !ready}
          onClick={() => send(0, 'dup-check')}
        >
          同じ通知をもう一度
        </button>
      </div>
      <p className="text-sm text-ink/70">
        「1分後に送る」の後、アプリを閉じて待つと、閉じていても届くかを確かめられます。
      </p>
      {message && <p role="status">{message}</p>}
      {jobs.length > 0 && (
        <ul className="flex flex-col gap-2">
          {jobs.map((j) => (
            <li key={j.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                {new Date(j.fireAt * 1000).toLocaleTimeString('ja-JP')}・
                {STATUS[j.status] ?? j.status}
              </span>
              {j.status === 'pending' && (
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api(`/push/test/${j.id}/cancel`, { method: 'POST' })
                      return '取り消しました。時刻が来ても届かなければ成功です。'
                    })
                  }
                >
                  取り消す
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {devices.length > 0 && (
        <ul className="flex flex-col gap-2">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                {d.label}
                {d.disabledAt ? '（届かなくなったので止めた）' : ''}
              </span>
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api(`/push/devices/${d.id}`, { method: 'DELETE' })
                    return undefined
                  })
                }
              >
                外す
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
