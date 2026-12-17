import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useRef } from 'react'

import { Button } from '@/kondate/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/kondate/components/ui/dropdown-menu'

/*
 * 品目の「⋯」メニュー（編集・削除）。行の長押しでも同じメニューが開く。
 * 削除はすぐに行い、取り消しのトーストを出す（呼ぶ側）。
 * 長押しで開いたとき、指を離した場所にたまたまあった項目が選ばれないよう、
 * メニューの中で一度押してから離したときだけ選ぶ。
 */
type Props = {
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit: () => void
  onDelete: () => void
}

export function ItemMenu({ name, open, onOpenChange, onEdit, onDelete }: Props) {
  const armed = useRef(false)
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(o) => {
        if (o) armed.current = false
        onOpenChange(o)
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${name}のメニュー`}
          className="shrink-0 text-muted-foreground"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onPointerDownCapture={() => {
          armed.current = true
        }}
        onPointerUpCapture={(e) => {
          if (!armed.current) e.stopPropagation()
        }}
        onKeyDownCapture={() => {
          armed.current = true
        }}
      >
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil aria-hidden />
          編集
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 aria-hidden />
          削除
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
