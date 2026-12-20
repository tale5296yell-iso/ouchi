import { useCallback, useEffect, useState } from 'react'

import { api } from '@/lib/api'
import { registerThisDevice, supportText } from './device'

/*
 * 暮らしのタブの「通知」（4-1）。この端末の登録と、種類ごとのオン・オフ。
 * 予定の通知の時間は、予定ごとに決める（予定のフォーム・家族の予定の詳細）。
 */
type Setting = { kind: string; enabled: boolean; time: string | null }

const LABELS: Record<string, { label: string; note: string }> = {
  event: { label: '予定の通知', note: '予定ごとに決めた時間に届きます（予定を開いて決めます）' },
  car_end: {
    label: '車の予約終了の15分前',
    note: '自分が予約した車の返却や延長を確認できます（15分以上の予約）',
  },
  prep_evening: {
    label: '明日の準備（毎晩）',
    note: '明日の準備を確かめる知らせ。明日がゴミの日なら、そのことも入ります',
  },
  garbage_evening: {
    label: 'ゴミ出し（前の晩）',
    note: '明日の準備の通知を切っているときだけ届きます（オンならそちらにまとめます）',
  },
  garbage_morning: { label: 'ゴミ出し（当日の朝）', note: 'その日がゴミの日のときだけ届きます' },
}

export function useNotifySettings() {
  const unsupported = supportText()
  const [settings, setSettings] = useState<Setting[] | null>(null)
  const [devices, setDevices] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ settings: Setting[]; devices: number }>('/notify/settings')
      setSettings(r.settings)
      setDevices(r.devices)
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

  const register = () => run(() => registerThisDevice())
  const save = (kind: string, enabled: boolean, time: string | null = null) =>
    run(async () => {
      await api(`/notify/settings/${kind}`, {
        method: 'PUT',
        body: { enabled, time: time ?? undefined },
      })
      return undefined
    })
  return { unsupported, settings, devices, busy, message, register, save }
}

export function NotifySettings() {
  const { unsupported, settings, devices, busy, message, register, save } = useNotifySettings()
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg">通知</h2>
      {unsupported ? (
        <p className="text-sm">{unsupported}</p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-ink/70">
            {devices > 0
              ? `通知を受け取る端末：${devices}台`
              : 'まだ通知を受け取る端末がありません。'}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={register}
            className="min-h-11 self-start rounded-xl border border-input px-4 font-bold disabled:opacity-50"
          >
            この端末で通知を受け取る
          </button>
        </div>
      )}
      {settings?.map((s) => {
        const l = LABELS[s.kind]
        if (!l) return null
        return (
          <div key={s.kind} className="flex flex-wrap items-start gap-2">
            <label className="flex min-h-11 flex-1 items-start gap-2">
              <input
                type="checkbox"
                className="mt-1 size-5"
                checked={s.enabled}
                disabled={busy}
                onChange={(e) => save(s.kind, e.target.checked, s.time)}
              />
              <span>
                <span className="font-bold">{l.label}</span>
                <span className="block text-ink/70 text-sm">{l.note}</span>
              </span>
            </label>
            {s.time !== null && (
              <input
                type="time"
                aria-label={`${l.label}の時刻`}
                className="min-h-11 rounded-xl border border-input bg-card px-2"
                value={s.time}
                disabled={busy || !s.enabled}
                onChange={(e) => e.target.value && save(s.kind, s.enabled, e.target.value)}
              />
            )}
          </div>
        )
      })}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </section>
  )
}
