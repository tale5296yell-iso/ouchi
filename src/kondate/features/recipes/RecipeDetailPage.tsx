import {
  ArrowLeft,
  Baby,
  CalendarDays,
  CalendarPlus,
  CircleAlert,
  Pencil,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'

import { type RecipeWithNg, useDeleteRecipe, useRecipes } from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { AppHeader } from '@/kondate/components/AppHeader'
import { EmptyState } from '@/kondate/components/EmptyState'
import { QueryBoundary } from '@/kondate/components/QueryBoundary'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/kondate/components/ui/alert-dialog'
import { Button } from '@/kondate/components/ui/button'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { toast } from '@/kondate/components/ui/sonner'
import { aisles, ingredientAisle } from '@/kondate/lib/aisles'
import { hasAllergy } from '@/kondate/lib/allergen'
import { formatQuantity } from '@/kondate/lib/quantity'
import { servingsLabel } from '@/kondate/lib/servings'
import { cn } from '@/kondate/lib/utils'
import { AddToPlanSheet } from './AddToPlanSheet'
import { FavoriteButton } from './FavoriteButton'
import { RatingBadge, RecipeMeta } from './RecipeMeta'

/*
 * レシピ詳細（骨組み）。材料（NGに当たる材料はハイライト）・作り方・取り分けメモ・「献立に追加」。
 * ホームや献立の枠から開いたときは、どの献立かを見出しの上に出し、戻るボタンで元の画面へ戻る。
 */

/** ホーム・献立から開いたときに渡す情報（router の state） */
export type RecipeOpenedFrom = { from: 'home' | 'plan'; meal: string }

function useOpenedFrom(): RecipeOpenedFrom | null {
  const state = useLocation().state as Partial<RecipeOpenedFrom> | null
  if (state && (state.from === 'home' || state.from === 'plan') && typeof state.meal === 'string') {
    return { from: state.from, meal: state.meal }
  }
  return null
}
export function RecipeDetailPage() {
  const { id } = useParams()
  const recipes = useRecipes()

  return (
    <QueryBoundary
      query={recipes}
      loading={
        <div className="flex flex-col gap-3 pt-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      }
    >
      {(data) => {
        const recipe = data.find((r) => r.id === id)
        if (!recipe) {
          return (
            <>
              <AppHeader title="レシピ" />
              <EmptyState
                emoji="📖"
                title="レシピが見つかりません"
                description="削除されたか、アドレスが違うかもしれません。"
                action={
                  <Button asChild variant="outline">
                    <Link to="/recipes">レシピ一覧へ</Link>
                  </Button>
                }
              />
            </>
          )
        }
        return <RecipeDetail recipe={recipe} />
      }}
    </QueryBoundary>
  )
}

function RecipeDetail({ recipe }: { recipe: RecipeWithNg }) {
  const [adding, setAdding] = useState(false)
  const openedFrom = useOpenedFrom()
  const navigate = useNavigate()
  const allergy = hasAllergy(recipe.ngMatches)
  const ngNames = new Map(recipe.ngMatches.map((m) => [m.ingredientName, m]))
  const steps = recipe.steps ?? []

  return (
    <>
      <AppHeader title={recipe.name} subtitle="レシピ" />
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {openedFrom ? (
          // 献立の画面は、選んでいた日をアドレスに残しているので、履歴で戻る
          <Button variant="ghost" className="-ml-2" onClick={() => navigate(-1)}>
            <ArrowLeft aria-hidden />
            {openedFrom.from === 'home' ? 'ホームへ戻る' : '献立へ戻る'}
          </Button>
        ) : (
          <Button asChild variant="ghost" className="-ml-2">
            <Link to="/recipes">
              <ArrowLeft aria-hidden />
              レシピ一覧へ
            </Link>
          </Button>
        )}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to={`/recipes/${recipe.id}/edit`}>
              <Pencil aria-hidden />
              編集
            </Link>
          </Button>
          <DeleteRecipeButton recipe={recipe} />
        </div>
      </div>

      {openedFrom && (
        <p className="mb-3 flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-accent-foreground">
          <CalendarDays aria-hidden className="size-5 shrink-0" />
          {openedFrom.meal}の献立
        </p>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-4 rounded-lg border bg-card p-4">
            <span aria-hidden className="text-5xl leading-none">
              {recipe.emoji}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <RecipeMeta recipe={recipe} />
              <span className="flex flex-wrap gap-2 empty:hidden">
                <RatingBadge rating={recipe.rating} />
              </span>
            </div>
            <FavoriteButton recipe={recipe} className="shrink-0 self-start" />
          </div>

          {allergy && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-md border-2 border-destructive bg-destructive-soft p-3 font-bold text-destructive"
            >
              <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
              家族のアレルギーの食材を含みます。献立に入れるときは確認があります。
            </p>
          )}
          <AllergenBadges matches={recipe.ngMatches} />

          <section aria-labelledby="recipe-ingredients" className="flex flex-col gap-2">
            <h2 id="recipe-ingredients" className="text-lg font-bold">
              材料（{servingsLabel(recipe.servings)}）
            </h2>
            {recipe.servings == null && (
              <p className="flex flex-wrap items-center gap-2">
                <CircleAlert aria-hidden className="size-4 shrink-0 text-caution-foreground" />
                <span className="flex-1">何人前のレシピか、まだ入れていません。</span>
                <Button asChild variant="outline">
                  <Link to={`/recipes/${recipe.id}/edit`}>何人前を入れる</Link>
                </Button>
              </p>
            )}
            <ul className="flex flex-col divide-y rounded-lg border bg-card">
              {recipe.ingredients.map((ing, index) => {
                const ng = ngNames.get(ing.name)
                const qty = formatQuantity(ing)
                const aisle = aisles[ingredientAisle(ing)]
                return (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: 同名の材料もある。詳細は並べ替えのない表示専用の一覧
                    key={index}
                    className={cn(
                      'flex min-h-12 items-center gap-3 px-4 py-2',
                      ng?.severity === 'allergy' && 'bg-destructive-soft',
                      ng?.severity === 'dislike' && 'bg-caution',
                    )}
                  >
                    <span role="img" aria-label={`売り場: ${aisle.label}`}>
                      {aisle.emoji}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn(ng && 'font-bold')}>{ing.name}</span>
                      {ng && (
                        <span
                          className={cn(
                            'ml-2 inline-flex items-center gap-1 text-sm font-bold',
                            ng.severity === 'allergy'
                              ? 'text-destructive'
                              : 'text-caution-foreground',
                          )}
                        >
                          {ng.severity === 'allergy' && (
                            <TriangleAlert aria-hidden className="size-4" />
                          )}
                          {ng.severity === 'allergy' ? 'アレルギー' : '苦手'}
                        </span>
                      )}
                    </span>
                    {qty && <span className="tabular-nums text-muted-foreground">{qty}</span>}
                  </li>
                )
              })}
            </ul>
          </section>
        </div>

        <div className="flex flex-col gap-4">
          <section aria-labelledby="recipe-steps" className="flex flex-col gap-2">
            <h2 id="recipe-steps" className="text-lg font-bold">
              作り方
            </h2>
            {steps.length === 0 ? (
              <p className="rounded-lg border border-dashed bg-card p-4 text-muted-foreground">
                作り方はまだ登録されていません。
              </p>
            ) : (
              <ol className="flex flex-col gap-2">
                {steps.map((step, i) => (
                  <li key={step} className="flex gap-3 rounded-lg border bg-card p-4">
                    <span
                      aria-hidden
                      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground tabular-nums"
                    >
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section aria-labelledby="recipe-kids" className="flex flex-col gap-2">
            <h2 id="recipe-kids" className="flex items-center gap-2 text-lg font-bold">
              <Baby aria-hidden className="size-5" />
              取り分けメモ
            </h2>
            <p
              className={cn(
                'rounded-lg p-4',
                recipe.kidsNote
                  ? 'bg-accent text-accent-foreground'
                  : 'border border-dashed bg-card text-muted-foreground',
              )}
            >
              {recipe.kidsNote ??
                'まだありません。子どもの年齢に合わせた取り分け案は、AI の機能（あとで作ります）から入ります。'}
            </p>
          </section>
        </div>
      </div>

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] -mx-4 mt-4 bg-background/95 px-4 py-3 backdrop-blur lg:bottom-0">
        <Button size="lg" className="w-full lg:w-auto" onClick={() => setAdding(true)}>
          <CalendarPlus aria-hidden />
          献立に追加
        </Button>
      </div>
      <AddToPlanSheet open={adding} onOpenChange={setAdding} recipe={recipe} />
    </>
  )
}

/** 削除。元に戻せないので、実行前に確認する。献立に入っている分は料理名のメモとして残る */
function DeleteRecipeButton({ recipe }: { recipe: RecipeWithNg }) {
  const [open, setOpen] = useState(false)
  const del = useDeleteRecipe()
  const navigate = useNavigate()

  return (
    <>
      <Button variant="outline" className="text-destructive" onClick={() => setOpen(true)}>
        <Trash2 aria-hidden />
        削除
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>「{recipe.name}」を削除しますか？</AlertDialogTitle>
          <AlertDialogDescription>
            削除すると元に戻せません。献立に入っている分は、料理名のメモとして残ります。
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus>やめる</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={del.isPending}
              onClick={(e) => {
                // 削除が終わるまでダイアログを閉じない
                e.preventDefault()
                del.mutate(recipe.id, {
                  onSuccess: () => {
                    setOpen(false)
                    toast(`「${recipe.name}」を削除しました`)
                    navigate('/recipes', { replace: true })
                  },
                  onError: () => toast('削除できませんでした。もう一度お試しください'),
                })
              }}
            >
              <Trash2 aria-hidden />
              削除する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
