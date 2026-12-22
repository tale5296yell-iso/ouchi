import type {
  ChatAction,
  ChatItemChange,
  ChatListItem,
  ChatRecipeChange,
  Recipe,
} from '@/kondate/api/schema'
import { normalizeFoodName } from '@/kondate/lib/foodCatalog'
import { newId } from '@/kondate/lib/id'
import { servingsLabel } from '@/kondate/lib/servings'

/*
 * 「AI に頼む」の変更・削除（家にあるもの・買い物リスト・レシピ）。サーバー（AI あり・なし）と mock で共有する。
 * - 案は、端末から送られた品目（id つき）と、登録済みのレシピだけを指せる。ないものを指す案は捨てる
 * - 何も変わらない案（同じ数にする・買ったものをまた「買った」にする）も捨てる
 * - 反映するのは、人がカードで確かめて押してから
 */

export type ItemPatch = { name?: string | null; quantity?: number | null; unit?: string | null }

/** 品目1つの変更を、確かめてから形にする。意味のない変更なら null */
export function makeItemChange(
  item: ChatListItem,
  action: ChatItemChange['action'],
  patch: ItemPatch,
  list: 'buy' | 'home',
): ChatItemChange | null {
  const before = { name: item.name, quantity: item.quantity, unit: item.unit }
  if (action === 'delete') return { id: item.id, name: item.name, action, before }
  if (action === 'check' || action === 'uncheck') {
    if (list !== 'buy') return null
    if (Boolean(item.checked) === (action === 'check')) return null
    return { id: item.id, name: item.name, action, before }
  }
  const name = patch.name?.trim().slice(0, 40) || item.name
  const unit = patch.unit != null ? patch.unit.trim().slice(0, 10) : item.unit
  let quantity =
    patch.quantity !== undefined && patch.quantity !== null ? patch.quantity : item.quantity
  if (quantity !== null) {
    if (!Number.isFinite(quantity) || quantity < 0 || quantity > 9999) return null
    quantity = Math.round(quantity * 100) / 100
    // 買い物リストの数は1以上（0にしたいなら削除）。家にあるものは0が「切れている」
    if (list === 'buy' && quantity === 0) return null
  }
  if (list === 'home' && quantity === null) quantity = item.quantity ?? 0
  const after = { name, quantity, unit }
  if (
    after.name === before.name &&
    after.quantity === before.quantity &&
    after.unit === before.unit
  ) {
    return null
  }
  return { id: item.id, name: item.name, action, before, after }
}

function qty(q: number | null, unit: string): string {
  return q === null ? unit || '数なし' : `${q}${unit}`
}

/** 品目の変更を、画面と返事に出す短い文にする */
export function describeItemChange(c: ChatItemChange): string {
  switch (c.action) {
    case 'delete':
      return `${c.name}を消す`
    case 'check':
      return `${c.name}を買ったことにする`
    case 'uncheck':
      return `${c.name}をまだ買っていないことにする`
    case 'update': {
      const a = c.after ?? c.before
      const parts: string[] = []
      if (a.name !== c.before.name) parts.push(`名前を「${a.name}」に`)
      if (a.quantity !== c.before.quantity || a.unit !== c.before.unit) {
        parts.push(`${qty(c.before.quantity, c.before.unit)} → ${qty(a.quantity, a.unit)}`)
      }
      return `${c.name}: ${parts.join('、')}`
    }
  }
}

/** レシピの書き換えで何が変わるか */
export function recipeChangeSummary(before: Recipe, after: Recipe): string[] {
  const lines: string[] = []
  if (before.name !== after.name) lines.push(`料理名: ${before.name} → ${after.name}`)
  if (before.emoji !== after.emoji) lines.push(`絵文字: ${before.emoji} → ${after.emoji}`)
  if (before.minutes !== after.minutes) lines.push(`時間: ${before.minutes}分 → ${after.minutes}分`)
  if ((before.servings ?? null) !== (after.servings ?? null)) {
    lines.push(`何人前: ${servingsLabel(before.servings)} → ${servingsLabel(after.servings)}`)
  }
  if (before.tags.join('・') !== after.tags.join('・')) {
    lines.push(`タグ: ${after.tags.join('・') || 'なし'}`)
  }
  // 同名の材料も別々に比べ、片方だけを消す変更も確認に出す。
  const remaining = [...before.ingredients]
  const added: string[] = []
  const changedQty: string[] = []
  for (const i of after.ingredients) {
    const sameAisle = remaining.findIndex(
      (b) => b.name === i.name && b.aisle === i.aisle && b.section === i.section,
    )
    const index = sameAisle < 0 ? remaining.findIndex((b) => b.name === i.name) : sameAisle
    if (index < 0) {
      added.push(i.name)
      continue
    }
    const [b] = remaining.splice(index, 1)
    if (b.quantity !== i.quantity || b.unit !== i.unit) changedQty.push(i.name)
  }
  const removed = remaining.map((i) => i.name)
  if (removed.length) lines.push(`材料から外す: ${removed.join('、')}`)
  if (added.length) lines.push(`材料に足す: ${added.join('、')}`)
  if (changedQty.length) lines.push(`分量を変える: ${changedQty.join('、')}`)
  if ((before.steps ?? []).join('\n') !== (after.steps ?? []).join('\n')) {
    lines.push(`作り方を書き直す（${(after.steps ?? []).length}手順）`)
  }
  if ((before.kidsNote ?? null) !== (after.kidsNote ?? null)) lines.push('取り分けメモを書き直す')
  return lines
}

/* ---------- AI を使わない簡易な読み取り ---------- */

const deleteWords = /(消して|消す|削除|いらない|外して|使い切った|使いきった|なくなった|捨てた)/
const checkWords = /(買った|買えた|買ってきた|買いました)/
const uncheckWords = /(買ってない|買っていない|買い忘れ|チェックを外)/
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
  '切れ',
]

/** 文に出てくる品目（長い名前を先に。「鶏もも肉」と「肉」なら「鶏もも肉」） */
function mentioned<T extends { name: string }>(text: string, items: T[]): T[] {
  const t = normalizeFoodName(text)
  const hits = [...items]
    .filter((i) => i.name && t.includes(normalizeFoodName(i.name)))
    .sort((a, b) => b.name.length - a.name.length)
  const taken: string[] = []
  return hits.filter((i) => {
    const n = normalizeFoodName(i.name)
    if (taken.some((x) => x.includes(n))) return false
    taken.push(n)
    return true
  })
}

/** 「卵を3個にして」の数と単位 */
function quantityFor(text: string, name: string): { quantity: number; unit: string | null } | null {
  const i = text.indexOf(name)
  if (i < 0) return null
  const rest = text.slice(i + name.length).normalize('NFKC')
  const m = rest.match(
    new RegExp(`^\\s*(?:を|は|が)?\\s*(\\d+(?:\\.\\d+)?)\\s*(${units.join('|')})?\\s*(?:に|へ)`),
  )
  return m ? { quantity: Number(m[1]), unit: m[2] ?? null } : null
}

export type RuleEditResult = { text: string; actions: ChatAction[] }

/**
 * 変更・削除の頼みを読む（例:「牛乳を買い物リストから消して」「卵を3個にして」「にんじん買った」
 * 「ざるそばのレシピを削除して」）。変更・削除の頼みでなければ null
 */
export function ruleEdits(
  text: string,
  pantry: ChatListItem[],
  shopping: ChatListItem[],
  recipes: Pick<Recipe, 'id' | 'name'>[],
): RuleEditResult | null {
  const del = deleteWords.test(text)
  const check = checkWords.test(text)
  const uncheck = uncheckWords.test(text)
  const setQty = /\d\s*\S{0,3}\s*に(して|する|変えて|直して)/.test(text.normalize('NFKC'))
  if (!del && !check && !uncheck && !setQty) return null

  const actions: ChatAction[] = []
  const lines: string[] = []

  // レシピの削除
  if (/レシピ/.test(text) && del) {
    const changes: ChatRecipeChange[] = mentioned(text, recipes).map((r) => ({
      id: r.id,
      name: r.name,
      action: 'delete',
    }))
    if (changes.length) {
      actions.push({ id: newId('ca'), kind: 'recipeChanges', changes })
      lines.push(`レシピ${changes.map((c) => `「${c.name}」`).join('')}を削除する案です。`)
    }
  } else {
    const wantsShopping = /(買い物|リスト)/.test(text) || check || uncheck
    const wantsPantry = /(家に|家の|在庫|冷蔵庫|使い切った|使いきった|使った)/.test(text)
    const action: ChatItemChange['action'] = del
      ? 'delete'
      : check
        ? 'check'
        : uncheck
          ? 'uncheck'
          : 'update'

    const build = (items: ChatListItem[], list: 'buy' | 'home') =>
      mentioned(text, items)
        .map((item) => {
          const q = action === 'update' ? quantityFor(text, item.name) : null
          if (action === 'update' && !q) return null
          return makeItemChange(item, action, { quantity: q?.quantity, unit: q?.unit }, list)
        })
        .filter((c): c is ChatItemChange => c !== null)

    // どちらとも書いていなければ、名前が見つかったほう（両方にあれば買い物リスト）
    let shopChanges = !wantsPantry || wantsShopping ? build(shopping, 'buy') : []
    let pantryChanges =
      wantsPantry || (!wantsShopping && shopChanges.length === 0) ? build(pantry, 'home') : []
    if (!wantsPantry && !wantsShopping && shopChanges.length && pantryChanges.length)
      pantryChanges = []
    if (wantsPantry && !wantsShopping) shopChanges = []

    if (shopChanges.length) {
      actions.push({ id: newId('ca'), kind: 'shoppingChanges', changes: shopChanges })
      lines.push(`買い物リストの${shopChanges.length}件を変える案です。`)
    }
    if (pantryChanges.length) {
      actions.push({ id: newId('ca'), kind: 'pantryChanges', changes: pantryChanges })
      lines.push(`家にあるものの${pantryChanges.length}件を変える案です。`)
    }
  }

  if (actions.length === 0) {
    return {
      text: 'どの品目のことか分かりませんでした。リストにある名前で書いてください（例:「牛乳を買い物リストから消して」「卵を3個にして」）。',
      actions: [],
    }
  }
  return { text: `${lines.join('')}確かめて「反映する」を押してください。`, actions }
}
