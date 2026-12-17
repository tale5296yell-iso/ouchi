import type { ChatItem } from '@/kondate/api/schema'
import { normalizeIngredientName } from '@/kondate/lib/recipeText'
import { guessSection } from '@/kondate/lib/sections'

/*
 * 「AI に頼む」の、AI を使わない簡易な読み取り。
 * AI のキーがない・今月の上限に達した・AI が失敗したときに使う（mock アダプタでも使う）。
 * できるのは「家にあるもの」「買い物リスト」へ品目を足すことだけ。
 * 例: 「今家には、卵、小松菜、ニンジンがあります。登録しておいて」「牛乳と食パンを買い物リストに追加して」
 */

export type RuleIntent = 'pantry' | 'shopping'

export function detectIntent(text: string): RuleIntent | null {
  if (/買い物|買う|買って|買わ|買いたい|買っといて/.test(text)) return 'shopping'
  if (/家に|うちに|家には|在庫|冷蔵庫|残って|あります|ある/.test(text)) return 'pantry'
  return null
}

/** 品目以外の言い回しを外す（順番が大事: 長い言い回しから） */
const fillers: RegExp[] = [
  /(今|いま)?(家|うち|冷蔵庫|冷凍庫)(の中)?(に|には|にある(もの)?は?|の在庫は?)/g,
  /家にあるもの(に|へ)?/g,
  /在庫(に|へ)?/g,
  /(買い物リスト|買い物|リスト)(に|へ)?/g,
  /(が|を|は|も)?(あります|あるよ|ある|残ってる|残っています|残ってます)(ので|から)?/g,
  /(を|も)?(登録|追加|記録|メモ)(しておいて|しといて|してください|してね|して|お願い(します)?|する)?/g,
  /(を|も)?入れ(ておいて|といて|てください|てね|て)/g,
  /(を|も)?(買わなきゃ|買いたい|買っといて|買っておいて|買って|買う)/g,
  /(お願い(します)?|ください|おいて|よろしく|です|。|！|!|？|\?)/g,
]

const hiragana = /[ぁ-ゖ]/

/** 「牛乳と食パン」は分け、「さといも」のようにひらがなの中の「と」は分けない */
function splitByTo(token: string): string[] {
  const parts: string[] = []
  let start = 0
  for (let i = 1; i < token.length - 1; i++) {
    if (token[i] !== 'と') continue
    if (hiragana.test(token[i - 1]) && hiragana.test(token[i + 1])) continue
    parts.push(token.slice(start, i))
    start = i + 1
  }
  parts.push(token.slice(start))
  return parts
}

const units = [
  '個',
  '本',
  '袋',
  'パック',
  'kg',
  'g',
  'ml',
  'L',
  '枚',
  '玉',
  '束',
  '丁',
  '缶',
  '株',
  '尾',
  '切れ',
]

function toItem(token: string): ChatItem | null {
  const t = token
    .normalize('NFKC')
    .trim()
    .replace(/^(を|が|は|と|や)/, '')
    // 「いも」「もも」のように「も」で終わる食材があるので、「も」は外さない
    .replace(/(を|が|は|と|や)$/, '')
    .trim()
  if (!t || t.length > 30) return null
  const unitPattern = units.join('|')
  const m = t.match(new RegExp(`^(.+?)\\s*(\\d+(?:\\.\\d+)?)\\s*(${unitPattern})?$`))
  const rawName = (m ? m[1] : t).trim()
  if (!rawName) return null
  const name = normalizeIngredientName(rawName)
  return {
    name,
    quantity: m ? Number(m[2]) : null,
    unit: m?.[3] ?? '',
    section: guessSection(name),
  }
}

/** 文から品目を取り出す。同じ名前は1つにする */
export function extractItems(text: string): ChatItem[] {
  let t = text
  for (const f of fillers) t = t.replace(f, '、')
  const tokens = t
    .split(/[、,，・/／\s\n]+|や/)
    .flatMap(splitByTo)
    .map(toItem)
    .filter((i): i is ChatItem => i !== null)
  const seen = new Set<string>()
  return tokens
    .filter((i) => {
      if (seen.has(i.name)) return false
      seen.add(i.name)
      return true
    })
    .slice(0, 50)
}

export type RuleResult =
  | { kind: RuleIntent; items: ChatItem[]; text: string }
  | { kind: null; items: []; text: string }

/** AI を使わずに答える理由（使えない理由によって、言い方を変える） */
export type RuleReason = 'off' | 'limit' | 'error'

const reasonText: Record<RuleReason, string> = {
  off: 'いまは AI を使えないため',
  limit: '今月の AI の利用が上限に達したため',
  error: 'AI に、うまくつながらなかったため（少し待ってから、もう一度お試しください）',
}

function howTo(reason: RuleReason) {
  return `（${reasonText[reason]}、「家にあるもの」と「買い物リスト」への追加だけできます。例:「家に卵と小松菜があります」「牛乳と食パンを買い物リストに追加して」）`
}

export function ruleReply(text: string, reason: RuleReason = 'off'): RuleResult {
  const kind = detectIntent(text)
  const items = kind ? extractItems(text) : []
  if (!kind || items.length === 0) {
    return {
      kind: null,
      items: [],
      text: `ごめんなさい、うまく読み取れませんでした。${howTo(reason)}`,
    }
  }
  const where = kind === 'pantry' ? '家にあるもの' : '買い物リスト'
  return {
    kind,
    items,
    text: `${where}に${items.length}件入れる案を作りました。確かめて「登録する」を押してください。`,
  }
}
