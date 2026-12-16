import { useState } from 'react'

import { PushTrial } from './PushTrial'

/** 暮らしのタブの「試す」（段階1の実機の試し）。開いたときだけ読み込む */
export function TrialSection() {
  const [open, setOpen] = useState<'push' | null>(null)
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg">試す</h2>
      <p className="text-sm text-ink/70">作る前に、この端末で動くかを確かめるための画面です。</p>
      <button
        type="button"
        aria-expanded={open === 'push'}
        className="min-h-11 self-start rounded-xl border border-ink/20 px-4 font-bold"
        onClick={() => setOpen(open === 'push' ? null : 'push')}
      >
        通知を試す
      </button>
      {open === 'push' && <PushTrial />}
    </section>
  )
}
