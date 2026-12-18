/** 家族ごとの色（server/lib/validate.ts の MEMBER_COLORS と同じ。タブの色・警告の色と区別する） */
export const MEMBER_COLORS = [
  { value: '#3a7bd5', label: '青' },
  { value: '#e0607e', label: 'ピンク' },
  { value: '#2a9d8f', label: '青緑' },
  { value: '#e9a03b', label: '山吹' },
  { value: '#7a5cc4', label: '紫' },
  { value: '#4caf50', label: '緑' },
  { value: '#d9704a', label: '朱' },
  { value: '#5b6b7a', label: '灰' },
] as const

/** 上の8色で文字の対比を4.5以上に保つ。家族の色は配色を切り替えても共通。 */
export function memberInk(color: string) {
  return color === '#7a5cc4' || color === '#5b6b7a' ? 'white' : 'black'
}
