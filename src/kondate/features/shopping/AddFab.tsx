import { Plus } from 'lucide-react'

import { Button } from '@/kondate/components/ui/button'

/*
 * 品目の追加ボタン。画面の右下（親指の届く所）に浮かせて、リストのどこを見ていてもすぐ押せるようにする。
 * スマホは下のタブバーの上、PC は右下。リストの最後の行が隠れないよう、呼ぶ側で下に余白を取る。
 */
export function AddFab({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      size="lg"
      onClick={onClick}
      className="fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 rounded-full shadow-lg lg:right-10 lg:bottom-10"
    >
      <Plus aria-hidden />
      {label}
    </Button>
  )
}
