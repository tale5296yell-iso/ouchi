import { useEffect, useRef, useState } from 'react'
import { type PendingPrep, savePrep } from './formPrep'

export function PrepRecovery({ pending, onDone }: { pending: PendingPrep; onDone: () => void }) {
  const [rest, setRest] = useState(pending)
  const [busy, setBusy] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])

  async function retry() {
    setBusy(true)
    const left = await savePrep(rest)
    if (!heading.current) return
    if (!left) return onDone()
    setRest(left)
    setBusy(false)
  }

  return (
    <section className="flex flex-col gap-3">
      <h2
        id="event-form-title"
        tabIndex={-1}
        ref={heading}
        className="text-xl text-schedule-strong"
      >
        予定は保存しました
      </h2>
      <div className="ui-card flex flex-col gap-2 break-words p-4" role="alert">
        <p className="font-bold">保存を確認できなかった準備</p>
        {rest.packing.length > 0 && <p>持ち物　{rest.packing.join('、')}</p>}
        {rest.shopping.map((item) => (
          <p key={item.itemId}>
            {item.action === 'unlink' ? '予定から外す' : '買い物'}　{item.name}
          </p>
        ))}
        <p className="text-sm">{rest.problem}</p>
        {rest.target && (
          <p className="text-sm">「予定」→「週」で日付を選び、「準備」からも確認できます。</p>
        )}
      </div>
      {rest.target && (
        <button
          type="button"
          className="min-h-12 rounded-xl bg-schedule-strong font-bold text-on-strong"
          disabled={busy}
          onClick={retry}
        >
          {busy ? '保存しています…' : '残りの準備だけ再試行'}
        </button>
      )}
      <button
        type="button"
        className="min-h-12 rounded-xl border border-input font-bold"
        disabled={busy}
        onClick={onDone}
      >
        予定に戻る
      </button>
    </section>
  )
}
