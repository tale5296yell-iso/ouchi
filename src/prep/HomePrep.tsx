import { ChevronRight } from 'lucide-react'

import { BackpackArt } from '@/home/ChoreArt'
import type { TonightState } from '@/home/useTonight'

/** 上部と同じ持ち物を使い、17時以降は準備を促す。 */
export function HomePrep({
  onOpen,
  prep,
  now = Date.now(),
}: {
  onOpen: () => void
  prep?: TonightState
  now?: number
}) {
  const evening = new Date(now + 9 * 3600 * 1000).getUTCHours() >= 17
  const items = prep?.status === 'ok' ? prep.items : []
  const left = items.filter((i) => !i.checked).length
  const ready = !prep?.error && !prep?.pending && items.length > 0 && left === 0
  return (
    <button
      type="button"
      className="ui-card chore-tile chore-prep"
      data-evening={evening && !ready}
      onClick={onOpen}
    >
      <span className="chore-heading">
        明日の準備
        <ChevronRight aria-hidden size={17} />
      </span>
      <BackpackArt />
      {prep?.error ? (
        <span>保存できませんでした</span>
      ) : items.length > 0 ? (
        <span className="chore-status">
          <span>
            {prep?.pending ? (
              '保存中…'
            ) : ready ? (
              '準備できました'
            ) : (
              <>
                持ち物 あと<b>{left}</b>つ
              </>
            )}
          </span>
          <span className="chore-track" aria-hidden>
            <span
              className="chore-progress"
              style={{
                width: `${(100 * (items.length - (prep?.pending ? Math.max(1, left) : left))) / items.length}%`,
              }}
            />
          </span>
        </span>
      ) : prep?.status === 'error' ? (
        <span>持ち物を取得できません</span>
      ) : prep?.status === 'checking' ? (
        <span>確認中…</span>
      ) : (
        <span className="chore-caption">
          {evening ? '今夜のうちに確認' : prep && '持ち物を確認'}
        </span>
      )}
    </button>
  )
}
