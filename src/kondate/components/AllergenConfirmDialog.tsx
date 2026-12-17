import { TriangleAlert } from 'lucide-react'

import type { NgMatch } from '@/kondate/api'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/kondate/components/ui/alert-dialog'

/*
 * アレルギー食材を含む料理を、手で献立に入れようとしたときの知らせ（kondate-merge.md の 4.7）。
 * おうちでは「それでも入れる」の例外を作らない（サーバーも保存を断る）。入れたいときは NG 食材を直す。
 */
type Props = {
  open: boolean
  recipeName: string
  matches: NgMatch[]
  onCancel: () => void
  /** 旧 kondate-ui の「それでも入れる」。おうちでは使わない（呼ばない） */
  onConfirm?: () => void
}

export function AllergenConfirmDialog({ open, recipeName, matches, onCancel }: Props) {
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
              アレルギーの料理は、献立に入れられません。入れたいときは、NG
              食材の設定を直してください。
            </p>
          </div>
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus onClick={onCancel}>
            閉じる
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
