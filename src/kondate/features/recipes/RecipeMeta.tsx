import { Clock, Download, ThumbsDown, ThumbsUp, Users } from 'lucide-react'

import type { Recipe } from '@/kondate/api'
import { Badge } from '@/kondate/components/ui/badge'
import { FAVORITE_TAG } from '@/kondate/lib/recipeTags'

/* 評価は色やアイコンだけにせず、文字でも示す */
export const ratingLabels = {
  good: 'また作りたい',
  ok: 'ふつう',
  bad: 'いまいち',
} as const

export function RatingBadge({ rating }: { rating: Recipe['rating'] }) {
  if (!rating) return null
  if (rating === 'good')
    return (
      <Badge variant="success">
        <ThumbsUp aria-hidden />
        {ratingLabels.good}
      </Badge>
    )
  if (rating === 'bad')
    return (
      <Badge variant="secondary">
        <ThumbsDown aria-hidden />
        {ratingLabels.bad}
      </Badge>
    )
  return <Badge variant="secondary">{ratingLabels.ok}</Badge>
}

export function RecipeMeta({ recipe }: { recipe: Recipe }) {
  const tags = recipe.tags.filter((t) => t !== FAVORITE_TAG)
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <span className="flex items-center gap-1">
        <Clock aria-hidden className="size-4" />
        <span className="tabular-nums">{recipe.minutes}分</span>
      </span>
      {/* 未登録は一覧の行には出さない（詳細の材料の見出しで知らせる） */}
      {recipe.servings != null && (
        <span className="flex items-center gap-1">
          <Users aria-hidden className="size-4" />
          <span className="tabular-nums">{recipe.servings}人前</span>
        </span>
      )}
      {/* お気に入りは☆で示すので、タグの並びには出さない */}
      {tags.length > 0 && <span>{tags.join('・')}</span>}
      {recipe.imported && (
        <span className="flex items-center gap-1">
          <Download aria-hidden className="size-4" />
          取り込み
        </span>
      )}
    </p>
  )
}
