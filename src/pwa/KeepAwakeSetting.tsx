import { Sun } from 'lucide-react'
import { useContext, useId } from 'react'
import { isIos } from './install'
import { KeepAwakeContext } from './keepAwake'

export function KeepAwakeSetting() {
  const state = useContext(KeepAwakeContext)
  const id = useId()
  if (!state) return null
  const { supported, enabled, active, unsaved, toggle, retrying, history, clearHistory } = state
  const on = supported && enabled
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        role="switch"
        data-wake-control=""
        aria-checked={on}
        aria-describedby={id}
        disabled={!supported}
        onClick={() => toggle(!enabled)}
        className="flex min-h-12 items-center gap-3 text-left font-bold disabled:opacity-60"
      >
        <Sun aria-hidden className="size-5 shrink-0 text-kondate-strong" />
        <span className="flex-1 text-balance">開いている間は画面を暗くしない</span>
        <span
          aria-hidden
          className={`flex h-7 w-12 shrink-0 rounded-full p-1 ${on ? 'justify-end bg-home-strong' : 'bg-muted-foreground'}`}
        >
          <span className="size-5 rounded-full bg-on-strong" />
        </span>
      </button>
      <p
        id={id}
        role="status"
        className={on && active ? 'text-sm font-bold text-home-strong' : 'text-sm'}
      >
        {!supported
          ? 'この端末・ブラウザーでは使えません。'
          : !enabled
            ? 'オフ · 端末の自動ロック設定に従います。'
            : active
              ? 'オン · 画面の消灯を防いでいます。'
              : retrying
                ? 'オン · 消灯防止を自動で再試行しています。'
                : 'オン · 現在は消灯を防げていません。画面をタップすると再試行します。'}
      </p>
      <p className="text-sm text-ink/75">
        この端末だけの設定です。オンにすると電池の減りが早くなります。
        {isIos() &&
          'ホーム画面から使うにはiOS・iPadOS 18.4以降が必要です。低電力モードでは効かないことがあります。'}
      </p>
      {history.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-3 font-bold">消灯防止の記録</summary>
          <p className="text-ink/75">
            この端末内にだけ、直近12件の時刻と結果を記録します。アプリを終了すると消えることがあります。
          </p>
          <ol className="my-2 divide-y divide-border">
            {history.map(({ time, result }) => (
              <li key={`${time}-${result}`} className="flex flex-wrap justify-between gap-1 py-2">
                <span className="tabular-nums">
                  {new Date(time).toLocaleString('ja-JP', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
                {result}
              </li>
            ))}
          </ol>
          <button
            type="button"
            data-wake-control=""
            onClick={clearHistory}
            className="min-h-11 font-bold text-life-strong"
          >
            記録を消す
          </button>
        </details>
      )}
      {unsaved && (
        <p role="alert" className="text-sm">
          設定を保存できません。今回だけ変更します。
        </p>
      )}
    </div>
  )
}
