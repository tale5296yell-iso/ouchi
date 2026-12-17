import { Download, Plus } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'

import { type RecipeWithNg, useRecipes } from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { AppHeader } from '@/kondate/components/AppHeader'
import { EmptyState } from '@/kondate/components/EmptyState'
import { QueryBoundary } from '@/kondate/components/QueryBoundary'
import { Button } from '@/kondate/components/ui/button'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { hasAllergy } from '@/kondate/lib/allergen'
import { findRecipes } from '@/kondate/lib/recipeFilter'
import { cn } from '@/kondate/lib/utils'
import { FavoriteButton } from './FavoriteButton'
import { RatingBadge, RecipeMeta } from './RecipeMeta'
import { RecipeSearchControls, useRecipeSearch } from './RecipeSearch'

/*
 * レシピ一覧。検索欄と「★お気に入り」「絞り込み」「並び替え」で探し（src/features/recipes/RecipeSearch.tsx）、カードから詳細へ。
 * 料理名だけでなく材料名でも探せる（「鶏むね」で鶏むね肉を使う料理が出る）。カードの☆でお気に入り。
 */
export function RecipesPage() {
  const recipes = useRecipes()
  return (
    <>
      <AppHeader title="レシピ" />
      <QueryBoundary query={recipes} loading={<ListSkeleton />}>
        {(data) =>
          data.length === 0 ? (
            <EmptyState
              emoji="📖"
              title="レシピがまだありません"
              description="よく作る料理を登録すると、献立に入れやすくなります。"
              action={<ImportLink />}
            />
          ) : (
            <RecipeList recipes={data} />
          )
        }
      </QueryBoundary>
    </>
  )
}

function ImportLink({ variant = 'default' }: { variant?: 'default' | 'outline' }) {
  return (
    <span className="flex flex-wrap gap-2">
      <Button asChild variant={variant}>
        <Link to="/recipes/import">
          <Download aria-hidden />
          取り込む
        </Link>
      </Button>
      <Button asChild variant="outline">
        <Link to="/recipes/new">
          <Plus aria-hidden />
          レシピを登録
        </Link>
      </Button>
    </span>
  )
}

function RecipeList({ recipes }: { recipes: RecipeWithNg[] }) {
  const search = useRecipeSearch()
  const shown = useMemo(
    () => findRecipes(recipes, search.query, search.filter, search.sort),
    [recipes, search.query, search.filter, search.sort],
  )

  return (
    <div className="flex flex-col gap-4">
      <RecipeSearchControls
        state={search}
        recipes={recipes}
        resultCount={shown.length}
        trailing={<ImportLink variant="outline" />}
      />

      {shown.length === 0 ? (
        <EmptyState
          emoji="🔍"
          title="見つかりませんでした"
          description="ことばを短くするか、条件を外してください。"
          action={
            <Button variant="outline" onClick={search.reset}>
              条件をすべて外す
            </Button>
          }
        />
      ) : (
        <ul aria-label="レシピの一覧" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {shown.map((r) => (
            <li key={r.id}>
              <RecipeCard recipe={r} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** カード。右上の☆でお気に入りを付け外しする（家族で共有） */
function RecipeCard({ recipe }: { recipe: RecipeWithNg }) {
  const allergy = hasAllergy(recipe.ngMatches)
  return (
    <div
      className={cn(
        'relative h-full rounded-lg border bg-card shadow-sm transition-colors hover:bg-muted/50 dark:shadow-none',
        allergy && 'border-2 border-destructive',
      )}
    >
      <Link
        to={`/recipes/${recipe.id}`}
        className="flex h-full items-start gap-3 rounded-lg p-4 pr-14 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span aria-hidden className="text-4xl leading-none">
          {recipe.emoji}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="font-heading text-lg leading-snug font-bold break-words">
            {recipe.name}
          </span>
          <RecipeMeta recipe={recipe} />
          <span className="flex flex-wrap gap-2 empty:hidden">
            <RatingBadge rating={recipe.rating} />
          </span>
          <AllergenBadges matches={recipe.ngMatches} />
        </span>
      </Link>
      <FavoriteButton recipe={recipe} className="absolute top-1 right-1" />
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-12" />
      <Skeleton className="h-12 w-2/3" />
      {['a', 'b', 'c', 'd'].map((k) => (
        <Skeleton key={k} className="h-28" />
      ))}
    </div>
  )
}
