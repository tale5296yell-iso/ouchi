import { Bell, BellOff, ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'

import { useNotifySettings } from './NotifySettings'

/** 「暮らし」の設定と共通。予約ごとの設定ではなく、本人のすべての車の予約が対象。 */
export function CarEndSetting() {
  const [expanded, setExpanded] = useState(false)
  const { unsupported, settings, devices, busy, message, register, save } = useNotifySettings()
  const enabled = settings?.find((s) => s.kind === 'car_end')?.enabled
  const status =
    enabled === undefined
      ? message || settings
        ? '未確認'
        : '…'
      : !enabled
        ? 'オフ'
        : devices
          ? 'オン'
          : '端末未登録'
  return (
    <div className="text-sm">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex min-h-12 w-full items-center gap-2 text-left font-semibold"
      >
        {enabled === false ? <BellOff size={18} aria-hidden /> : <Bell size={18} aria-hidden />}
        <span className="flex-1">終了15分前の通知</span>
        <span className="text-home-strong">{status}</span>
        {expanded ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
      </button>
      {expanded && (
        <div className="flex flex-col gap-2 pb-3">
          {enabled !== undefined && (
            <>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                disabled={busy}
                onClick={() => save('car_end', !enabled)}
                className="flex min-h-11 items-center justify-between gap-2 text-left font-bold disabled:opacity-60"
              >
                自分の車の予約を通知する
                <span
                  aria-hidden
                  className={`flex h-7 w-12 shrink-0 rounded-full p-1 ${enabled ? 'justify-end bg-home-strong' : 'bg-muted-foreground'}`}
                >
                  <span className="size-5 rounded-full bg-on-strong" />
                </span>
              </button>
              <p className="text-muted-foreground">
                自分が入れた15分以上の予約すべてが対象です。通知を開くと返却や延長を選べます。何もしなければ予定どおり終了します。
              </p>
              {enabled &&
                (unsupported ? (
                  <p>{unsupported}</p>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={register}
                    className="min-h-11 rounded-xl border border-input px-2 font-bold disabled:opacity-60"
                  >
                    この端末で通知を受け取る
                  </button>
                ))}
            </>
          )}
          {message && <p role="status">{message}</p>}
        </div>
      )}
    </div>
  )
}
