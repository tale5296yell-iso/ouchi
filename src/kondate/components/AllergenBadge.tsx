import { TriangleAlert } from 'lucide-react'

import type { NgMatch } from '@/kondate/api/schema'
import { Badge } from '@/kondate/components/ui/badge'

/*
 * NG食材のバッジ。プラン「NG食材の安全設計」に沿って、
 * アレルギーは警告色＋⚠＋「〇〇を含む（アレルギー）」、苦手は注意色＋「〇〇（苦手）」。
 * 色だけで示さず、必ず食材名を文字で出す。
 */
export function AllergenBadge({ match }: { match: NgMatch }) {
  if (match.severity === 'allergy') {
    return (
      <Badge variant="destructive" data-severity="allergy">
        <TriangleAlert aria-hidden />
        {match.ngName}を含む（アレルギー）
      </Badge>
    )
  }
  return (
    <Badge variant="caution" data-severity="dislike">
      {match.ngName}（苦手）
    </Badge>
  )
}

export function AllergenBadges({ matches }: { matches: NgMatch[] }) {
  if (matches.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-2" aria-label="NG食材">
      {matches.map((m) => (
        <li key={m.ngFoodId}>
          <AllergenBadge match={m} />
        </li>
      ))}
    </ul>
  )
}
