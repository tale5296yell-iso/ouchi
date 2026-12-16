/* 入力の確かめ。通らなければ null を返し、呼ぶ側が 400 にする */

/** 前後の空白を取り、1〜max 文字の文字列 */
export function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s.length >= 1 && [...s].length <= max ? s : null
}

/** 見た目で1文字（絵文字や濁点の付いた字も1文字と数える） */
export function oneChar(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  const seg = [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(s)]
  return seg.length === 1 ? s : null
}

/** 家族ごとの色。タブの色・警告の色と区別するため、決まった中から選ぶ（src/family/colors.ts と同じ） */
export const MEMBER_COLORS = [
  '#3a7bd5',
  '#e0607e',
  '#2a9d8f',
  '#e9a03b',
  '#7a5cc4',
  '#4caf50',
  '#d9704a',
  '#5b6b7a',
] as const

export function memberColor(v: unknown): string | null {
  return typeof v === 'string' && (MEMBER_COLORS as readonly string[]).includes(v) ? v : null
}

/** ログイン ID：英小文字・数字・「.」「_」「-」で 3〜32 文字（大文字は小文字にそろえる） */
export function loginId(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  return /^[a-z0-9._-]{3,32}$/.test(s) ? s : null
}

/** パスワード：8〜128 文字 */
export function password(v: unknown): string | null {
  return typeof v === 'string' && v.length >= 8 && v.length <= 128 ? v : null
}
