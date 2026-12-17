import { Check, Clock, NotebookPen, Star } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import { type MealDish, type RecipeWithNg, useRecipes } from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { AllergenConfirmDialog } from '@/kondate/components/AllergenConfirmDialog'
import { QueryBoundary } from '@/kondate/components/QueryBoundary'
import { Button } from '@/kondate/components/ui/button'
import { Input } from '@/kondate/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/kondate/components/ui/sheet'
import { RecipeSearchControls, useRecipeSearch } from '@/kondate/features/recipes/RecipeSearch'
import { hasAllergy } from '@/kondate/lib/allergen'
import { findRecipes } from '@/kondate/lib/recipeFilter'
import { FAVORITE_TAG, isFavorite } from '@/kondate/lib/recipeTags'
import { cn } from '@/kondate/lib/utils'

/*
 * レシピ選択シート。スマホでは画面いっぱいに開き、レシピタブと同じ探し方（検索欄・★お気に入り・絞り込み・並び替え）で選ぶ。
 * 空きが2品以上あるときは、押すと ✓ が付き、空きの数までまとめて選んで「n品を入れる」（主菜と副菜を一度に）。
 * 1品だけのとき（1品を変える・空きが1つ）は、押すとすぐ入る。
 * レシピを使わない「メモ」でも入れられる。
 * アレルギーに当たるレシピは、選ぶと確認ダイアログを通す（プラン「NG食材の安全設計」）。
 */
export type PickedDish = MealDish & { title: string }

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** 選べる数（その枠の空き。1品を変えるときは1） */
  capacity: number
  currentRecipeId: string | null
  onPick: (dishes: PickedDish[]) => void
}

const toDish = (r: RecipeWithNg): PickedDish => ({ recipeId: r.id, freeText: null, title: r.name })

export function RecipePickerSheet({
  open,
  onOpenChange,
  title,
  capacity,
  currentRecipeId,
  onPick,
}: Props) {
  const multi = capacity > 1
  const [selected, setSelected] = useState<RecipeWithNg[]>([])
  const recipes = useRecipes()
  const search = useRecipeSearch()
  const [memo, setMemo] = useState('')
  const [confirming, setConfirming] = useState<RecipeWithNg | null>(null)
  const memoId = useId()
  const { reset } = search

  // 開くたびに、検索と絞り込みをまっさらにする（並び替えは覚えておく）
  useEffect(() => {
    if (open) {
      reset()
      setMemo('')
      setSelected([])
    }
  }, [open, reset])

  const isSelected = (r: RecipeWithNg) => selected.some((x) => x.id === r.id)

  function take(recipe: RecipeWithNg) {
    if (!multi) {
      onPick([toDish(recipe)])
      onOpenChange(false)
      return
    }
    setSelected((list) => (list.length >= capacity ? list : [...list, recipe]))
  }

  function choose(recipe: RecipeWithNg) {
    if (multi && isSelected(recipe)) {
      setSelected((list) => list.filter((x) => x.id !== recipe.id))
      return
    }
    if (multi && selected.length >= capacity) return
    if (hasAllergy(recipe.ngMatches)) {
      setConfirming(recipe)
      return
    }
    take(recipe)
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="h-dvh max-h-dvh rounded-none pt-[max(0.75rem,env(safe-area-inset-top))] md:h-[90dvh] md:max-h-[90dvh] md:rounded-t-xl">
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>
              {multi
                ? `レシピを押して選びます（あと${capacity}品まで、まとめて入れられます）。メモでも入れられます。`
                : 'レシピから選ぶか、メモで入れます。'}
            </SheetDescription>
          </SheetHeader>

          <div className="-mx-4 flex-1 overflow-y-auto px-4">
            <QueryBoundary query={recipes}>
              {(list) => {
                const shown = findRecipes(list, search.query, search.filter, search.sort)
                return (
                  <div className="flex flex-col gap-3">
                    <RecipeSearchControls
                      state={search}
                      recipes={list}
                      resultCount={shown.length}
                    />
                    {shown.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 py-6 text-center text-muted-foreground">
                        <p>合うレシピはありません。条件を外すか、下のメモで入れられます。</p>
                        <Button variant="outline" onClick={search.reset}>
                          条件をすべて外す
                        </Button>
                      </div>
                    ) : (
                      <ul className="flex flex-col gap-2 pb-2" aria-label="レシピ">
                        {shown.map((r) => (
                          <li key={r.id}>
                            <button
                              type="button"
                              onClick={() => choose(r)}
                              aria-current={r.id === currentRecipeId ? 'true' : undefined}
                              aria-pressed={multi ? isSelected(r) : undefined}
                              disabled={multi && !isSelected(r) && selected.length >= capacity}
                              className={cn(
                                'flex min-h-16 w-full items-start gap-3 rounded-lg border bg-card p-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-accent/60 disabled:opacity-50',
                                (r.id === currentRecipeId || isSelected(r)) &&
                                  'border-2 border-primary bg-accent',
                                hasAllergy(r.ngMatches) && 'border-destructive',
                              )}
                            >
                              {multi && (
                                <span
                                  aria-hidden
                                  className={cn(
                                    'mt-1 flex size-6 shrink-0 items-center justify-center rounded-full border-2',
                                    isSelected(r)
                                      ? 'border-primary bg-primary text-primary-foreground'
                                      : 'border-input',
                                  )}
                                >
                                  {isSelected(r) && <Check className="size-4" strokeWidth={3} />}
                                </span>
                              )}
                              <span aria-hidden className="text-3xl leading-none">
                                {r.emoji}
                              </span>
                              <span className="flex min-w-0 flex-1 flex-col gap-1">
                                <span className="flex items-start gap-1 font-bold break-words">
                                  <span className="min-w-0 flex-1">{r.name}</span>
                                  {isFavorite(r) && (
                                    <span className="flex shrink-0 items-center gap-0.5 text-sm text-primary">
                                      <Star aria-hidden className="size-4 fill-current" />
                                      <span className="sr-only">お気に入り</span>
                                    </span>
                                  )}
                                </span>
                                <span className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
                                  <Clock aria-hidden className="size-4" />
                                  <span className="tabular-nums">{r.minutes}分</span>
                                  <span>
                                    ・{r.tags.filter((t) => t !== FAVORITE_TAG).join('・')}
                                  </span>
                                </span>
                                <AllergenBadges matches={r.ngMatches} />
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              }}
            </QueryBoundary>
          </div>

          {multi && (
            <Button
              size="lg"
              disabled={selected.length === 0}
              onClick={() => {
                onPick(selected.map(toDish))
                onOpenChange(false)
              }}
            >
              {selected.length === 0 ? 'レシピを選んでください' : `${selected.length}品を入れる`}
            </Button>
          )}
          <form
            className="flex items-end gap-2 border-t pt-3"
            onSubmit={(e) => {
              e.preventDefault()
              const text = memo.trim()
              if (!text) return
              // メモは選んだレシピと一緒に入れる（空きの数まで）
              onPick(
                [...selected.map(toDish), { recipeId: null, freeText: text, title: text }].slice(
                  0,
                  Math.max(capacity, 1),
                ),
              )
              onOpenChange(false)
            }}
          >
            <div className="flex flex-1 flex-col gap-1">
              <label htmlFor={memoId} className="flex items-center gap-1 text-sm font-bold">
                <NotebookPen aria-hidden className="size-4" />
                メモで入れる
              </label>
              <Input
                id={memoId}
                value={memo}
                maxLength={30}
                placeholder="例: 外食、残りご飯でおにぎり"
                onChange={(e) => setMemo(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary" disabled={!memo.trim()}>
              入れる
            </Button>
          </form>
        </SheetContent>
      </Sheet>

      <AllergenConfirmDialog
        open={confirming !== null}
        recipeName={confirming?.name ?? ''}
        matches={confirming?.ngMatches ?? []}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) take(confirming)
          setConfirming(null)
        }}
      />
    </>
  )
}
