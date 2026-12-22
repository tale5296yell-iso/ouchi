import type { ImportedIngredient } from '@/kondate/api/schema'
import { aisleFor, recipeSections } from './aisles'
import { findServings, stripServings } from './servings'

/*
 * 貼り付けたレシピの文字を読み取る簡易版。本番は AI のレシピ取り込み（A4）と名寄せ（A3）に置き換える。
 * 見た目フェーズでは「プレビューで正規化をチップで確かめる」画面を作るために使う。
 *
 * 想定する形:
 *   1行目: 料理名（「調理時間 20分」などがあれば時間として読む）
 *   「材料」の見出しのあと: 「名前 量」の行
 *   「作り方」の見出しのあと: 手順（先頭の番号は消す）
 */

/** 表記ゆれ → アプリで使う名前。名寄せの見本 */
const aliases: Record<string, string> = {
  玉葱: '玉ねぎ',
  たまねぎ: '玉ねぎ',
  タマネギ: '玉ねぎ',
  人参: 'にんじん',
  ニンジン: 'にんじん',
  海老: 'えび',
  エビ: 'えび',
  むきエビ: 'むきえび',
  鶏胸肉: '鶏むね肉',
  鶏ムネ肉: '鶏むね肉',
  鶏もも: '鶏もも肉',
  馬鈴薯: 'じゃがいも',
  ジャガイモ: 'じゃがいも',
  葱: 'ねぎ',
  長葱: '長ねぎ',
  生姜: 'しょうが',
  ショウガ: 'しょうが',
  大蒜: 'にんにく',
  ニンニク: 'にんにく',
  醤油: 'しょうゆ',
  味醂: 'みりん',
  胡椒: 'こしょう',
  玉子: '卵',
  たまご: '卵',
}

const units = [
  '大さじ',
  '小さじ',
  'カップ',
  'かけ',
  '個',
  '本',
  '枚',
  '玉',
  '株',
  '袋',
  '束',
  'パック',
  '缶',
  '切れ',
  'g',
  'ml',
  'cc',
]

function toHalfWidth(s: string): string {
  return s.normalize('NFKC')
}

/** 「1/2」「½」「0.5」などを数にする */
function parseNumber(s: string): number | null {
  const t = toHalfWidth(s).trim()
  const frac = t.match(/^(\d+)\/(\d+)$/)
  if (frac) return Number(frac[1]) / Number(frac[2])
  const n = Number(t)
  return Number.isFinite(n) && t !== '' ? n : null
}

export function normalizeIngredientName(raw: string): string {
  const t = raw
    .replace(/^[・●○◎\-*]\s*/, '')
    .replace(/[（(].*?[）)]/g, '')
    .trim()
  return aliases[t] ?? t
}

export function parseIngredientLine(line: string): ImportedIngredient | null {
  const t = line.replace(/^[・●○◎\-*]\s*/, '').trim()
  if (!t) return null
  // 「名前  量」または「名前……量」。区切りは空白・中点・リーダー
  const m = t.match(/^(.+?)[\s　…‥・:：]+(.+)$/)
  const rawName = (m ? m[1] : t).trim()
  const amount = m ? toHalfWidth(m[2]).trim() : ''
  let quantity: number | null = null
  let unit = ''
  if (amount) {
    const before = units.find((u) => amount.startsWith(u))
    if (before) {
      // 「大さじ1」「小さじ1/2」
      unit = before
      quantity = parseNumber(amount.slice(before.length))
    } else {
      const am = amount.match(/^([\d./]+)\s*(.*)$/)
      if (am) {
        quantity = parseNumber(am[1])
        unit = am[2].trim()
      } else {
        unit = amount // 「少々」「適量」
      }
    }
  }
  const name = normalizeIngredientName(rawName)
  return { raw: rawName, name, quantity, unit, ...recipeSections(name, aisleFor(name)) }
}

export type ParsedRecipeText = {
  name: string
  minutes: number | null
  /** 「4人分」などが書いてあれば。なければ null（確認画面で入れる） */
  servings: number | null
  ingredients: ImportedIngredient[]
  steps: string[]
}

export function parseRecipeText(text: string): ParsedRecipeText {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  let name = ''
  let minutes: number | null = null
  let servings: number | null = null
  const ingredients: ImportedIngredient[] = []
  const steps: string[] = []
  let mode: 'head' | 'ingredients' | 'steps' = 'head'

  for (const line of lines) {
    const time = toHalfWidth(line).match(/(\d+)\s*分/)
    if (/^[【［[]?\s*(材料|ざいりょう)/.test(line)) {
      // 「材料（4人分）」。作り方の中の「1人前ずつ盛る」は拾わないよう、見出しより前と材料の見出しだけを見る
      servings ??= findServings(line)
      mode = 'ingredients'
      continue
    }
    if (/^[【［[]?\s*(作り方|つくりかた|手順)/.test(line)) {
      mode = 'steps'
      continue
    }
    if (mode === 'head') {
      const found = findServings(line)
      servings ??= found
      if (!name) {
        // 「生姜焼き（2人分）」の人数は料理名に入れない
        name = (found === null ? line : stripServings(line)).replace(/^[【［[]|[】］\]]$/g, '')
      } else if (time && minutes === null) {
        // 「人分」の数を時間と取り違えない（「2人分 15分」）
        const t = toHalfWidth(stripServings(line)).match(/(\d+)\s*分/)
        if (t) minutes = Number(t[1])
      }
      continue
    }
    if (mode === 'ingredients') {
      const ing = parseIngredientLine(line)
      if (ing) ingredients.push(ing)
      continue
    }
    const step = toHalfWidth(line)
      .replace(/^(\d+|[①-⑳])[.)、．\s]*/, '')
      .trim()
    if (step) steps.push(step)
  }
  return { name, minutes, servings, ingredients, steps }
}

/** プレビューで試せる見本（架空のレシピ） */
export const sampleRecipeText = `豚肉と玉葱の生姜焼き
調理時間 15分

材料（4人分）
豚ロース薄切り肉 400g
玉葱 1個
生姜 1かけ
醤油 大さじ2
みりん 大さじ2
人参 1/2本

作り方
1. 玉葱は薄切り、人参は細切り、生姜はすりおろす。
2. フライパンで豚肉を焼き、色が変わったら玉葱と人参を加える。
3. 醤油・みりん・生姜を合わせて回し入れ、からめる。`
