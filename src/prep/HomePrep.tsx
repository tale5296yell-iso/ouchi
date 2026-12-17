import { ChevronRight } from 'lucide-react'

import { Button } from '@/ui/ui'

/*
 * ホームの「明日の準備」への入口（見本 01 の下の控えめなボタン）。
 * 夕方（17時）以降は、目立つ色にして「今夜のうちに」を添える（requirements.md の 4.6）。
 */
export function HomePrep({ onOpen, now = Date.now() }: { onOpen: () => void; now?: number }) {
  const evening = new Date(now + 9 * 3600 * 1000).getUTCHours() >= 17
  return (
    <div className="flex flex-col gap-1.5">
      {evening && (
        <p className="px-1 text-ink/70 text-sm">今夜のうちに、明日の持ち物を確かめましょう。</p>
      )}
      <Button variant={evening ? 'primary' : 'soft'} block onClick={onOpen} className="min-h-14">
        明日の準備
        <ChevronRight aria-hidden className="size-4" />
      </Button>
    </div>
  )
}
