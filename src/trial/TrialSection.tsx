import { useState } from 'react'

import { BarcodeTrial } from './BarcodeTrial'
import { PushTrial } from './PushTrial'

/** 暮らしのタブの「試す」（段階1の実機の試し）。開いたときだけ読み込む */
export function TrialSection() {
  const [open, setOpen] = useState<'push' | 'barcode' | null>(null)
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg">試す</h2>
      <p className="text-sm text-ink/70">作る前に、この端末で動くかを確かめるための画面です。</p>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['push', '通知を試す'],
            ['barcode', 'バーコードを試す'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-expanded={open === id}
            className="min-h-11 rounded-xl border border-ink/20 px-4 font-bold"
            onClick={() => setOpen(open === id ? null : id)}
          >
            {label}
          </button>
        ))}
      </div>
      {open === 'push' && <PushTrial />}
      {open === 'barcode' && <BarcodeTrial />}
    </section>
  )
}
