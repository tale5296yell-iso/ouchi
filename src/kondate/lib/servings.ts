import { MAX_SERVINGS } from '@/kondate/api/schema'

/*
 * レシピの「何人前」（2026-12-04 に必須にした）。画面・サーバー・AI の取り込みで同じ決まりを使う。
 * - 1〜20 の整数。範囲の外・数でないものは null（確認画面で人が入れる）
 * - 「2〜3人分」のような範囲は、大きいほうの数（買い物が足りなくならないように）
 */

/** 1〜20 の整数に直す。直せなければ null */
export function clampServings(n: unknown): number | null {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null
  const r = Math.round(n)
  return r >= 1 && r <= MAX_SERVINGS ? r : null
}

/** 家族の人数（子どもも1人と数える）。AI が新しいレシピを考えるときの目安 */
export function familyServings(members: { readonly length: number }): number {
  return Math.min(Math.max(members.length, 1), MAX_SERVINGS)
}

/** 入力欄の文字を何人前に直す。空・小数・範囲の外は null */
export function parseServingsInput(value: string): number | null {
  const n = Number(value.normalize('NFKC').trim())
  return value.trim() !== '' && Number.isInteger(n) ? clampServings(n) : null
}

export function servingsLabel(servings: number | null | undefined): string {
  return servings == null ? '何人前か未登録' : `${servings}人前`
}

const SERVINGS_RE = /(\d{1,2})\s*(?:[〜~\-ー－]\s*(\d{1,2}))?\s*(?:人分|人前|人份|名分)/

/** 文の中の「4人分」「2〜3人前」を読む（全角数字も）。なければ null */
export function findServings(text: string): number | null {
  const m = text.normalize('NFKC').match(SERVINGS_RE)
  if (!m) return null
  return clampServings(Math.max(Number(m[1]), m[2] ? Number(m[2]) : 0))
}

/** 文から「（4人分）」などを消す（料理名の行に付いているとき） */
export function stripServings(text: string): string {
  return text
    .normalize('NFKC')
    .replace(
      /[(（[【]?\s*\d{1,2}\s*(?:[〜~\-ー－]\s*\d{1,2})?\s*(?:人分|人前|人份|名分)\s*[)）\]】]?/g,
      '',
    )
    .trim()
}
