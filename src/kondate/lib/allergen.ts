import type { Ingredient, NgFood, NgMatch } from '@/kondate/api/schema'
import { matchRule, normalizeFoodName } from './foodCatalog'

/*
 * NG食材の照合。画面とサーバー（server/）の両方で同じ処理を使う（プラン「NG食材の安全設計」）。
 * カタカナ→ひらがな・全角半角・空白をそろえ、食材の辞書（src/lib/foodCatalog.ts）の
 * 別の書き方・まとめた言葉の中身も含めて、材料名に NG の言葉が含まれるかを見る。
 */

export { normalizeFoodName }

export function findNgMatches<T extends Pick<Ingredient, 'name'>>(
  ingredients: T[],
  ngFoods: NgFood[],
): NgMatch[] {
  const matches: NgMatch[] = []
  for (const ng of ngFoods) {
    const { terms, excludes } = matchRule(ng.name)
    if (terms.length === 0) continue
    const hit = ingredients.find((i) => {
      const name = normalizeFoodName(i.name)
      if (excludes.some((x) => name.includes(x))) return false
      return terms.some((t) => name.includes(t))
    })
    if (hit) {
      matches.push({
        ngFoodId: ng.id,
        ngName: ng.name,
        severity: ng.severity,
        ingredientName: hit.name,
      })
    }
  }
  // アレルギーを先に並べる
  return matches.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'allergy' ? -1 : 1))
}

export function hasAllergy(matches: NgMatch[]): boolean {
  return matches.some((m) => m.severity === 'allergy')
}
