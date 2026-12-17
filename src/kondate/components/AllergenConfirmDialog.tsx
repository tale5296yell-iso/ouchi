import { TriangleAlert } from 'lucide-react'

import type { NgMatch } from '@/kondate/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/kondate/components/ui/alert-dialog'

/*
 * アレルギー食材を含む料理を、手で献立に入れるときの確認（プラン「NG食材の安全設計」）。
 * 食材名を明記し、「入れない」を先（安全側）に置く。
 */
type Props = {
  open: boolean
  recipeName: string
  matches: NgMatch[]
  onCancel: () => void
  onConfirm: () => void
}

export function AllergenConfirmDialog({ open, recipeName, matches, onCancel, onConfirm }: Props) {
  const allergens = matches.filter((m) => m.severity === 'allergy')
  const names = allergens.map((m) => m.ngName).join('・')
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <div className="flex items-start gap-3 text-destructive">
          <TriangleAlert aria-hidden className="mt-1 size-6 shrink-0" />
          <AlertDialogTitle>{names}を含みます（アレルギー）</AlertDialogTitle>
        </div>
        <AlertDialogDescription asChild>
          <div className="flex flex-col gap-2">
            <p>「{recipeName}」には、アレルギーとして登録した食材が入っています。</p>
            <ul className="list-disc pl-5">
              {allergens.map((m) => (
                <li key={m.ngFoodId}>
                  {m.ngName}（材料: {m.ingredientName}）
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground">
              食べられる人の分だけ作るなど、事情があるときだけ入れてください。
            </p>
          </div>
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogAction variant="outline" className="text-destructive" onClick={onConfirm}>
            それでも入れる
          </AlertDialogAction>
          {/* 安全側の「入れない」を主ボタンの見た目にする */}
          <AlertDialogCancel
            autoFocus
            onClick={onCancel}
            className="border-transparent bg-primary text-primary-foreground hover:bg-primary/90"
          >
            入れない
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
