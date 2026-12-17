import { ChevronRight, Clock, NotebookPen, Plus, TriangleAlert } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'

import type { MealSlot, TodayMeal } from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { Button } from '@/kondate/components/ui/button'
import { MemoSheet } from '@/kondate/features/plan/MemoSheet'
import { hasAllergy } from '@/kondate/lib/allergen'
import { cn } from '@/kondate/lib/utils'

export const slotLabels: Record<MealSlot, string> = { lunch: '昼', dinner: '夜' }

/*
 * 今日の献立カード（ホーム）。1つの枠に最大4品を並べる。料理を押すとレシピの詳細（メモならメモのシート）を開く。
 * アレルギーに当たる料理があるときは、カードの枠を警告色にし、閉じられない警告文を出す。
 */
export function MealCard({ meal }: { meal: TodayMeal }) {
  const label = `今日の${slotLabels[meal.slot]}`
  const allergy = meal.dishes.some((d) => hasAllergy(d.ngMatches))
  const [memo, setMemo] = useState<string | null>(null)

  if (meal.dishes.length === 0) {
    return (
      <article
        aria-label={label}
        className="flex items-center gap-4 rounded-lg border border-dashed bg-card p-4"
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="font-bold">まだ決まっていません</p>
        </div>
        <Button asChild variant="outline">
          <Link to="/plan">
            <Plus aria-hidden />
            決める
          </Link>
        </Button>
      </article>
    )
  }

  return (
    <article
      aria-label={label}
      className={cn(
        'flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm dark:shadow-none',
        allergy && 'border-2 border-destructive',
      )}
    >
      <p className="text-sm text-muted-foreground">{label}</p>
      <ul className="flex flex-col gap-2">
        {meal.dishes.map((d) => {
          const title = d.recipe?.name ?? d.entry.freeText ?? ''
          return (
            <li key={`${d.position}-${title}`} className="flex flex-col gap-1">
              <MealCardOpener
                recipeId={d.recipe?.id ?? null}
                label={label}
                title={title}
                onOpenMemo={() => setMemo(title)}
              >
                <span aria-hidden className="text-4xl leading-none">
                  {d.recipe?.emoji ?? '🍙'}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-heading text-lg leading-snug font-bold break-words">
                    {title}
                  </span>
                  <span className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
                    {d.recipe ? (
                      <>
                        <Clock aria-hidden className="size-4" />
                        <span className="tabular-nums">{d.recipe.minutes}分</span>
                      </>
                    ) : (
                      <>
                        <NotebookPen aria-hidden className="size-4" />
                        レシピなし（メモ）
                      </>
                    )}
                  </span>
                </span>
                <ChevronRight aria-hidden className="mt-3 size-5 shrink-0 text-muted-foreground" />
              </MealCardOpener>
              <AllergenBadges matches={d.ngMatches} />
            </li>
          )
        })}
      </ul>
      <MemoSheet
        open={memo !== null}
        onOpenChange={(o) => !o && setMemo(null)}
        slotTitle={label}
        text={memo ?? ''}
        action={
          <Button asChild variant="outline" size="lg">
            <Link to="/plan">献立の画面で変える</Link>
          </Button>
        }
      />

      {allergy && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md bg-destructive-soft p-3 font-bold text-destructive"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          アレルギーの食材を含みます。献立を見直してください。
        </p>
      )}
    </article>
  )
}

/** カードの上半分（料理名の部分）。レシピなら詳細へのリンク、メモならメモのシートを開くボタン */
function MealCardOpener({
  recipeId,
  label,
  title,
  onOpenMemo,
  children,
}: {
  recipeId: string | null
  label: string
  title: string
  onOpenMemo: () => void
  children: ReactNode
}) {
  const className =
    '-m-2 flex min-h-16 items-start gap-3 rounded-md p-2 text-left outline-none hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-ring/50'
  if (recipeId) {
    return (
      <Link
        to={`/recipes/${recipeId}`}
        state={{ from: 'home', meal: label }}
        aria-label={`${label}の献立を見る: ${title}`}
        className={className}
      >
        {children}
      </Link>
    )
  }
  return (
    <button
      type="button"
      onClick={onOpenMemo}
      aria-label={`${label}の献立を見る: ${title}`}
      className={className}
    >
      {children}
    </button>
  )
}
