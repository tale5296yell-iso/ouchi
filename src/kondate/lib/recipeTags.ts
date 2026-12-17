/*
 * レシピのタグ。レシピ一覧と、献立のレシピ選びの絞り込みで使う。
 * 取り込みの確認画面ではこの一覧から選び、ないものは自由に足せる。AI の読み取りもこの中から提案する。
 * 「お気に入り」もタグの1つ（家族で共有）。家族が決めるものなので、AI には付けさせない（presetTags に入れない）。
 */

export const FAVORITE_TAG = 'お気に入り'

export function isFavorite(recipe: { tags: string[] }): boolean {
  return recipe.tags.includes(FAVORITE_TAG)
}

/** お気に入りを付ける・外す（ほかのタグはそのまま） */
export function withFavorite(tags: string[], on: boolean): string[] {
  const rest = tags.filter((t) => t !== FAVORITE_TAG)
  return on ? [FAVORITE_TAG, ...rest] : rest
}

export const tagGroups: Array<{ label: string; tags: string[] }> = [
  { label: '種類', tags: ['主菜', '副菜', '主食', '汁物', 'デザート'] },
  { label: 'ジャンル', tags: ['和食', '洋食', '中華', 'エスニック'] },
  { label: '特徴', tags: ['時短', '作りおき', '子ども人気', '節約', 'お弁当'] },
]

export const presetTags = tagGroups.flatMap((g) => g.tags)

/** AI を使わないときの、タグの目安（時間が短ければ「時短」） */
export function guessTags(minutes: number | null): string[] {
  return minutes !== null && minutes <= 20 ? ['時短'] : []
}
