import { applyUpdate, setUpdateState, useUpdateState } from './updates'

/** 新しい版があるときの帯。「更新する」で切り替え、「あとで」はこのページの間だけ隠す */
export function UpdateBanner() {
  const { needRefresh, postponed } = useUpdateState()
  if (!needRefresh || postponed) return null
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-md flex-wrap items-center gap-3 rounded-2xl bg-ink p-3 text-on-strong shadow-lg"
    >
      <p className="flex-1">新しい版があります</p>
      <button
        type="button"
        className="min-h-11 px-2"
        onClick={() => setUpdateState({ postponed: true })}
      >
        あとで
      </button>
      <button
        type="button"
        className="min-h-11 rounded-xl bg-card px-4 font-bold text-ink"
        onClick={() => void applyUpdate()}
      >
        更新する
      </button>
    </div>
  )
}
