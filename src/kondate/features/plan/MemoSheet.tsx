import { NotebookPen } from 'lucide-react'
import type { ReactNode } from 'react'

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/kondate/components/ui/sheet'

/*
 * レシピを使わない献立（メモ）の中身を見るシート。
 * 献立の枠やホームのカードをタップしたときに開く。変えるのは action（「⋯」メニューと同じ操作）。
 */
type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 例: 「11/27（木）の昼」 */
  slotTitle: string
  text: string
  action?: ReactNode
}

export function MemoSheet({ open, onOpenChange, slotTitle, text, action }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{slotTitle}の献立</SheetTitle>
          <SheetDescription className="flex items-center gap-1">
            <NotebookPen aria-hidden className="size-4" />
            レシピなし（メモ）
          </SheetDescription>
        </SheetHeader>
        <p className="rounded-lg border bg-background p-4 font-heading text-lg font-bold break-words">
          {text}
        </p>
        {action && <div className="flex flex-col gap-2">{action}</div>}
      </SheetContent>
    </Sheet>
  )
}
