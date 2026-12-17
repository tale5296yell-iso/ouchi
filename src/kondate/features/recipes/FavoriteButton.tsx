import { Star } from 'lucide-react'

import { type RecipeWithNg, useToggleFavorite } from '@/kondate/api'
import { Button } from '@/kondate/components/ui/button'
import { toast } from '@/kondate/components/ui/sonner'
import { isFavorite } from '@/kondate/lib/recipeTags'
import { cn } from '@/kondate/lib/utils'

/*
 * お気に入りの☆（レシピのカードと詳細で共通）。押すと付け外しする（家族で共有）。
 * 色だけでなく、塗りつぶした星と枠だけの星で形でも分かるようにする。
 */
export function FavoriteButton({
  recipe,
  className,
}: {
  recipe: RecipeWithNg
  className?: string
}) {
  const favorite = isFavorite(recipe)
  const toggle = useToggleFavorite()
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-pressed={favorite}
      aria-label={`${recipe.name}をお気に入りにする`}
      onClick={() =>
        toggle.mutate(
          { recipe, on: !favorite },
          {
            onSuccess: () => toast(favorite ? 'お気に入りから外しました' : 'お気に入りにしました'),
            onError: () => toast('お気に入りを変えられませんでした。もう一度お試しください'),
          },
        )
      }
      className={className}
    >
      <Star
        aria-hidden
        className={cn('size-6', favorite ? 'fill-current text-primary' : 'text-muted-foreground')}
      />
    </Button>
  )
}
