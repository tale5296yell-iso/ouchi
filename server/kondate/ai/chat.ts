import { z } from 'zod'

import {
  type AisleId,
  aisleIds,
  type ChatAction,
  type ChatItem,
  type ChatItemChange,
  type ChatListItem,
  type ChatMeal,
  type ChatRecipeChange,
  type ChatReply,
  type ChatRequest,
  type Household,
  MAX_DISHES,
  type MealSlot,
  type Recipe,
  type RecipeWithNg,
} from '@/kondate/api/schema'
import { aisleFor, ingredientAisle, recipeSections } from '@/kondate/lib/aisles'
import { findNgMatches, hasAllergy } from '@/kondate/lib/allergen'
import { makeItemChange, recipeChangeSummary, ruleEdits } from '@/kondate/lib/chatEdits'
import { type RuleReason, ruleReply } from '@/kondate/lib/chatRules'
import { addDays, dayParts } from '@/kondate/lib/date'
import { newId } from '@/kondate/lib/id'
import {
  isPlanShoppingRequest,
  type PlannedEntry,
  planRangeFromText,
  planShoppingItems,
  planShoppingText,
  rangeLabel,
} from '@/kondate/lib/planIngredients'
import { isFavorite, presetTags, withFavorite } from '@/kondate/lib/recipeTags'
import { clampServings, familyServings, servingsLabel } from '@/kondate/lib/servings'
import { withNg as withNgFoods } from '../repo'
import { aislePrompt } from './aisles'
import { type Budget, costYen, fail, reserve, settle } from './budget'
import { callClaude, MODEL } from './claude'

/*
 * 「AI に頼む」（チャット）。依頼の文から、アプリへの登録・変更・削除の「案」
 * （家にあるもの・買い物リスト・献立・レシピ）を作る。
 * 反映はしない。画面で人が確かめて「登録する」「反映する」を押してから反映する（デザイン原則4）。
 * 変更・削除の案は、端末から送られた品目と登録済みのレシピを id で指すものだけを残す（ないものを指す案は捨てる）。
 * 安全: AI の出力をそのまま信じない。献立に入れる料理と新しいレシピは、サーバーで NG 照合をし直し、
 *       アレルギーに当たるものは案から外して、その旨を返事に書き足す（デザイン原則1）。
 * キーがない・上限に達した・失敗したときは、AI を使わない簡易な読み取り（src/lib/chatRules.ts）で答える。
 */

const MAX_TOKENS = 8000
const MAX_RECIPES = 5
const MAX_ITEMS = 50

/*
 * 出力スキーマは小さく保つ。Claude の API は、スキーマから作る文法が大きすぎると 400 で断る
 * （"The compiled grammar is too large"。2026-11-27、変更・削除を足したときに本番で毎回起きた）。
 * - nullable（anyOf）は使わない（「型が複数ある項目」は全体で16個まで）。「なし」は空文字・0・空配列
 * - 選択肢の多い enum（売り場・タグ）は使わず文字列にし、サーバーで確かめる（日本語の選択肢は文法が特に大きくなる）
 * - 追加と変更・削除は同じ配列にまとめ、action で分ける（品目は items、レシピは recipes）。
 *   変更は fields に「変える項目」を並べる
 * 形を変えたら server/ai/claude.test.ts の大きさのテストを通すこと。
 */
const IngredientSchema = z.strictObject({
  name: z.string(),
  /** 0 は「数なし」 */
  quantity: z.number(),
  unit: z.string(),
  /** 売り場の id（aisleIds）。違うものはサーバーで名前から推し量る */
  section: z.string(),
})

const itemFields = ['name', 'quantity', 'unit'] as const
const recipeFields = [
  'name',
  'emoji',
  'minutes',
  'servings',
  'tags',
  'ingredients',
  'steps',
  'kidsNote',
] as const

export const AiChatSchema = z.strictObject({
  reply: z.string(),
  /** 家にあるもの（home）・買い物リスト（buy）の品目の追加・変更・削除 */
  items: z.array(
    z.strictObject({
      list: z.enum(['home', 'buy']),
      action: z.enum(['add', 'update', 'delete', 'check', 'uncheck']),
      /** 変更・削除で指す品目の id。追加は空文字 */
      id: z.string(),
      /** 変更（update）で変える項目（itemFields） */
      fields: z.array(z.string()),
      ...IngredientSchema.shape,
    }),
  ),
  meals: z.array(
    z.strictObject({
      date: z.string(),
      slot: z.enum(['lunch', 'dinner']),
      /** add は枠に足す、remove は枠から外す（入れ替えは remove と add の組み合わせ） */
      action: z.enum(['add', 'remove']),
      /** 空文字は「登録済みのレシピではない」 */
      recipeId: z.string(),
      freeText: z.string(),
    }),
  ),
  /** レシピの追加・変更・削除 */
  recipes: z.array(
    z.strictObject({
      action: z.enum(['add', 'update', 'delete']),
      /** 変更・削除で指すレシピの id。追加は空文字 */
      id: z.string(),
      /** 変更（update）で変える項目（recipeFields） */
      fields: z.array(z.string()),
      name: z.string(),
      emoji: z.string(),
      minutes: z.number().int(),
      /** 何人前か（材料が何人分の量か）。1〜20 でなければ、追加は家族の人数・変更は今の値にする */
      servings: z.number().int(),
      /** presetTags から選ぶ。違うものはサーバーで外す */
      tags: z.array(z.string()),
      ingredients: z.array(IngredientSchema),
      steps: z.array(z.string()),
      kidsNote: z.string(),
    }),
  ),
  /** 献立の材料を買い物リストに入れたいときの期間（材料の計算はサーバーで行う）。頼まれていなければ空文字 */
  shoppingFromPlan: z.strictObject({ from: z.string(), to: z.string() }),
})
type AiChat = z.infer<typeof AiChatSchema>

const INSTRUCTIONS = `あなたは家族の献立・買い物アプリ「こんだて」のアシスタントです。
家族の依頼の文を、アプリへの登録の「案」にします。案は家族が画面で確かめてから登録されるので、あなたが登録するわけではありません。

できること（依頼に関係ない配列は空にする）:
- items: 「家にあるもの」（list は home）と「買い物リスト」（list は buy）の品目
  - action が add: 足す（id は空文字。name・quantity・unit・section を書く）
  - update・delete: 下の一覧の品目を変える・消す（id は一覧の id）
  - check（買った）・uncheck（まだ買っていない）: 買い物リストだけ
- recipes: レシピ
  - action が add: 新しいレシピを足す（id は空文字。一度に${MAX_RECIPES}件まで）
  - update・delete: 登録済みのレシピを書き換える・消す（id は登録済みの id）。材料や作り方を書き換えられるのは「詳しいレシピ」にあるものだけ。ingredients と steps は、書き直した全部を渡す。同名の材料もまとめず、元の順番と売り場を保つ
- meals: 献立（1つの枠に料理は${MAX_DISHES}品まで）
  - action が add: その枠に料理を足す（入っている料理はそのまま）。ふつうはこれ
  - remove: その枠から料理を外す（「入っている献立」にある料理だけ）。「ハンバーグをカレーに変えて」は、ハンバーグの remove とカレーの add。「夜をカレーだけにして」は、その夜の料理すべての remove とカレーの add。入れ替え・外すは、はっきり頼まれたときだけ
- shoppingFromPlan: 「来週の献立の材料を買い物リストに」のように、献立に入っている料理の材料を買い物リストに入れたいとき、その期間（from・to は早見表の YYYY-MM-DD）。材料はアプリが計算するので、items には書かない。頼まれていなければ from・to は空文字
できないこと（設定の変更、一覧にない品目の変更など）を頼まれたら、配列は空にして、reply で画面からの操作をすすめる。

fields の書き方:
- update のときは、変える項目の名前だけを fields に並べ、その項目に新しい値を書く。fields にない項目は使わないので、空文字・0・空配列にしておく。items で使えるのは ${itemFields.join('・')}、recipes で使えるのは ${recipeFields.join('・')}
- add・delete・check・uncheck のときは fields を空配列にする。delete・check・uncheck では、ほかの項目も空文字・0・空配列でよい
- 「卵を2個使った」なら、いまの数から引いた数を quantity にして、fields は ["quantity"]

決まり:
- 品目の name はスーパーでの一般的な呼び方（例: 玉葱→玉ねぎ、ニンジン→にんじん）。quantity は数（書いていなければ 0）、unit は単位（なければ空文字）
- ${aislePrompt}
- meals の date は、下の「日付の早見表」の YYYY-MM-DD。slot は lunch=昼、dinner=夜。昼か夜か書いていなければ夜
- meals は、登録済みのレシピから合うものを recipeId で選ぶ。合うものがあれば freeText は空文字。合うものがなければ recipeId を空文字にし、freeText に料理名を短く書く（例: 外食、カレー）
- 家族のアレルギーの食材を含む料理は、献立にもレシピにも絶対に入れない。苦手な食材はできるだけ避ける
- 新しいレシピは、家族の人数と子どもの年齢、食べられないもの、食費の目安を考えて選ぶ。登録済みと同じ料理は出さない。材料は家族の人数分の量で、servings は家族の人数（子どもも1人と数える）。steps は1手順1文で簡潔に。kidsNote は子ども向けの取り分けのコツ（子どもがいなければ空文字）。emoji は料理に合う絵文字1つ。tags は次の中から選ぶ: ${presetTags.join('・')}
- servings は、材料が何人分の量か。「4人分にして」のように人数を変えるときは、ingredients の量も同じ割合で書き直し、fields に servings と ingredients の両方を並べる（「詳しいレシピ」にあるものだけ）
- 変更・削除は、はっきり頼まれた品目だけにする。どれのことか分からないとき（同じような名前が複数ある・一覧にない）は、案を作らず reply で聞き返す
- reply は日本語の2〜3文。案を作ったら、何を何件の案かを書き、「確かめて『登録する』（変更・削除は『反映する』）を押してください」と添える。依頼が分からないときは、例を挙げて聞き返す`

const slotJa: Record<MealSlot, string> = { lunch: '昼', dinner: '夜' }

export type ChatContext = {
  household: Household
  recipes: Recipe[]
  /** 今日の前後の献立（date|slot → 入っている料理。並び順どおり、最大4品） */
  plan: Map<string, Array<{ recipeId: string | null; title: string }>>
  /** 今日の前後の献立（レシピの材料つき。「献立の材料を買い物リストへ」に使う） */
  entries: PlannedEntry[]
}

function describeHousehold(h: Household): string {
  const adults = h.members.filter((m) => m.kind === 'adult').length
  const kids = h.members.filter((m) => m.kind === 'child')
  const kidText = kids.length
    ? `、子ども${kids.length}人（${kids.map((k) => `${k.age ?? '?'}歳`).join('・')}）`
    : ''
  const ng = h.ngFoods.length
    ? h.ngFoods
        .map((n) => `${n.name}（${n.severity === 'allergy' ? 'アレルギー' : '苦手'}）`)
        .join('、')
    : 'なし'
  const budget = { save: '節約', normal: 'ふつう', treat: 'ちょっと贅沢' }[h.budget]
  return `家族: 大人${adults}人${kidText}\n食べられないもの: ${ng}\n1週間の食費の目安: ${budget}`
}

/** 端末から送られた品目（前の版の画面は名前だけなので、そのときは id なしの品目にする） */
export function listItems(req: ChatRequest, list: 'home' | 'buy'): ChatListItem[] {
  const items = list === 'home' ? req.pantryItems : req.shoppingItems
  if (items) return items
  const names = list === 'home' ? req.pantryNames : req.shoppingNames
  return names.map((name) => ({ id: '', name, quantity: null, unit: '' }))
}

function listLine(i: ChatListItem): string {
  const q = i.quantity === null ? i.unit : `${i.quantity}${i.unit}`
  return `${i.id || '-'} | ${i.name}${q ? ` | ${q}` : ''}${i.checked ? ' | 購入済み' : ''}`
}

/** 会話に出てきたレシピ（材料・作り方を書き換えられるよう、詳しく AI に見せる。5件まで） */
export function mentionedRecipes(req: ChatRequest, recipes: Recipe[]): Recipe[] {
  const text = req.messages.map((m) => m.text).join('\n')
  // ひらがな以外が2文字以上続くところ（「カレー」「鶏むね肉」など）
  const words = text.match(/[^\sぁ-ゖ、。！？!?「」（）()・,.]{2,}/g) ?? []
  return recipes
    .filter((r) => text.includes(r.name) || words.some((w) => r.name.includes(w)))
    .slice(0, 5)
}

function detailLine(r: Recipe): string {
  const ings = r.ingredients
    .map((i) => `${i.name} ${i.quantity ?? ''}${i.unit} (${ingredientAisle(i)})`)
    .join('、')
  const steps = (r.steps ?? []).map((st, i) => `${i + 1}. ${st}`).join(' ')
  return `### ${r.id} ${r.name}（${servingsLabel(r.servings)}）\n材料: ${ings}\n作り方: ${steps || '（なし）'}`
}

export function buildSystem(req: ChatRequest, ctx: ChatContext): string {
  const dates = Array.from({ length: 21 }, (_, i) => addDays(req.today, i - 3)).map((d) => {
    const { month, day, weekday } = dayParts(d)
    const mark = d === req.today ? '（今日）' : d === addDays(req.today, 1) ? '（明日）' : ''
    return `${d} = ${month}/${day}（${weekday}）${mark}`
  })
  const recipes = ctx.recipes.slice(0, 300).map((r) => {
    const ng = findNgMatches(r.ingredients, ctx.household.ngFoods)
    const warn = hasAllergy(ng) ? ' ※アレルギー食材を含むので使わない' : ''
    return `${r.id} | ${r.name} | ${r.minutes}分 | ${servingsLabel(r.servings)} | ${r.tags.join('・')}${warn}`
  })
  const plan = [...ctx.plan.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, dishes]) => {
      const [date, slot] = k.split('|') as [string, MealSlot]
      const titles = dishes.map((d) => d.title).join('・')
      return `${date} ${slotJa[slot]}: ${titles}（${dishes.length}/${MAX_DISHES}品）`
    })
  return [
    INSTRUCTIONS,
    '',
    `## いまの状況\n今日: ${req.today}`,
    describeHousehold(ctx.household),
    `\n## 日付の早見表\n${dates.join('\n')}`,
    `\n## 登録済みのレシピ（id | 名前 | 時間 | 何人前 | タグ）\n${recipes.join('\n') || '（なし）'}`,
    `\n## 入っている献立\n${plan.join('\n') || '（なし）'}`,
    `\n## 詳しいレシピ（会話に出てきたもの）\n${mentionedRecipes(req, ctx.recipes).map(detailLine).join('\n') || '（なし）'}`,
    `\n## 家にあるもの（id | 名前 | 数）\n${listItems(req, 'home').map(listLine).join('\n') || '（なし）'}`,
    `\n## 買い物リスト（id | 名前 | 数 | 購入済みか）\n${listItems(req, 'buy').map(listLine).join('\n') || '（なし）'}`,
  ].join('\n')
}

const sectionSet = new Set<string>(aisleIds)
const tagSet = new Set(presetTags)

/** 売り場は決まった id だけ。違うものは名前から推し量る */
function toSection(section: string, name: string): AisleId {
  return sectionSet.has(section) ? (section as AisleId) : aisleFor(name)
}

/** タグは決められた一覧のものだけ（重ねない） */
function cleanTags(tags: string[]): string[] {
  return [...new Set(tags.filter((t) => tagSet.has(t)))]
}

function cleanItems(
  items: Array<z.infer<typeof IngredientSchema>>,
  kind: 'list' | 'recipe' = 'list',
): ChatItem[] {
  const seen = new Set<string>()
  return items
    .map((i) => ({
      name: i.name.trim().slice(0, 40),
      quantity: i.quantity > 0 && i.quantity < 10000 ? i.quantity : null,
      unit: i.unit.trim().slice(0, 10),
      ...recipeSections(i.name, toSection(i.section, i.name)),
    }))
    .filter((i) => i.name && (kind === 'recipe' || (!seen.has(i.name) && seen.add(i.name))))
    .slice(0, kind === 'recipe' ? 100 : MAX_ITEMS)
}

/** AI の案を、サーバーの決まりで確かめ直して、画面に出す形にする */
export function toReply(ai: AiChat, req: ChatRequest, ctx: ChatContext): ChatReply {
  const notes: string[] = []
  const actions: ChatAction[] = []
  const recipesById = new Map(ctx.recipes.map((r) => [r.id, r]))
  const ngFoods = ctx.household.ngFoods

  const adds = (list: 'home' | 'buy') =>
    ai.items.filter((i) => i.list === list && i.action === 'add')
  const pantry = cleanItems(adds('home'))
  if (pantry.length) actions.push({ id: newId('ca'), kind: 'pantry', items: pantry })
  const shopping = cleanItems(adds('buy'))
  const fromPlan = ai.shoppingFromPlan
  const dateRe = /^\d{4}-\d{2}-\d{2}$/
  if (dateRe.test(fromPlan.from) && dateRe.test(fromPlan.to)) {
    // 日付の文字列（YYYY-MM-DD）は並べると古い順になる。期間は3週間まで
    const [from, end] = [fromPlan.from, fromPlan.to].sort()
    const to = [end, addDays(from, 20)].sort()[0]
    const range = { from, to, label: rangeLabel(from, to) }
    const result = planShoppingItems(ctx.entries, range, req.pantryNames, req.shoppingNames)
    notes.push(planShoppingText(range, result))
    const names = new Set(shopping.map((i) => i.name))
    shopping.push(...result.items.filter((i) => !names.has(i.name)))
  }
  if (shopping.length) actions.push({ id: newId('ca'), kind: 'shopping', items: shopping })

  // 献立: 範囲内の日付だけ。アレルギーに当たる料理は外す（メモの料理名でも照合する）
  const minDate = addDays(req.today, -7)
  const maxDate = addDays(req.today, 35)
  const meals = new Map<string, ChatMeal>()
  // 枠ごとの料理の数（外す・足すの案を当てたあと）。いっぱい（4品）を超える足す案は外す
  const counts = new Map<string, number>()
  const countOf = (k: string) => counts.get(k) ?? ctx.plan.get(k)?.length ?? 0
  // 外す案を先に当てる（「変えて」で外してから足すと、いっぱいの枠でも入る）
  const ordered = [
    ...ai.meals.filter((x) => x.action === 'remove'),
    ...ai.meals.filter((x) => x.action !== 'remove'),
  ]
  for (const m of ordered) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date) || m.date < minDate || m.date > maxDate) continue
    const key = `${m.date}|${m.slot}`
    if (m.action === 'remove') {
      // 外せるのは、その枠に入っている料理だけ
      const target = (ctx.plan.get(key) ?? []).find((d) =>
        m.recipeId ? d.recipeId === m.recipeId : d.title === m.freeText.trim(),
      )
      if (!target) continue
      const k = `${key}|remove|${target.title}`
      if (meals.has(k)) continue
      meals.set(k, {
        date: m.date,
        slot: m.slot,
        action: 'remove',
        recipeId: target.recipeId,
        freeText: target.recipeId ? null : target.title,
        title: target.title,
        ngMatches: [],
      })
      counts.set(key, countOf(key) - 1)
      continue
    }
    const recipe = m.recipeId ? recipesById.get(m.recipeId) : undefined
    const freeText = recipe ? null : m.freeText.trim().slice(0, 100)
    if (!recipe && !freeText) continue
    const title = recipe?.name ?? (freeText as string)
    const ngMatches = recipe
      ? findNgMatches(recipe.ingredients, ngFoods)
      : findNgMatches([{ name: title, quantity: null, unit: '', section: 'produce' }], ngFoods)
    if (hasAllergy(ngMatches)) {
      const names = ngMatches.filter((x) => x.severity === 'allergy').map((x) => x.ngName)
      notes.push(
        `「${title}」は${names.join('・')}のアレルギーに当たるので、献立の案から外しました。`,
      )
      continue
    }
    if (countOf(key) >= MAX_DISHES) {
      notes.push(
        `${m.date}の${slotJa[m.slot]}はもう${MAX_DISHES}品入っているので、「${title}」は案に入れませんでした。`,
      )
      continue
    }
    const k = `${key}|add|${title}`
    if (meals.has(k)) continue
    meals.set(k, {
      date: m.date,
      slot: m.slot,
      action: 'add',
      recipeId: recipe?.id ?? null,
      freeText,
      title,
      ngMatches,
    })
    counts.set(key, countOf(key) + 1)
  }
  if (meals.size) {
    actions.push({
      id: newId('ca'),
      kind: 'meals',
      meals: [...meals.values()].sort((a, b) =>
        `${a.date}${a.slot}`.localeCompare(`${b.date}${b.slot}`),
      ),
    })
  }

  // 新しいレシピ: アレルギーに当たるものは外す
  const recipes: RecipeWithNg[] = []
  for (const r of ai.recipes.filter((x) => x.action === 'add').slice(0, MAX_RECIPES)) {
    const recipe: Recipe = {
      id: newId('new'),
      name: r.name.trim().slice(0, 60),
      emoji: [...r.emoji.trim()][0] ?? '🍽️',
      minutes: Math.min(Math.max(r.minutes, 1), 600),
      servings: clampServings(r.servings) ?? familyServings(ctx.household.members),
      tags: cleanTags(r.tags),
      rating: null,
      ingredients: cleanItems(r.ingredients, 'recipe'),
      steps: r.steps.map((s) => s.trim()).filter(Boolean),
      kidsNote: r.kidsNote.trim() || null,
      imported: false,
    }
    if (!recipe.name || recipe.ingredients.length === 0) continue
    const withMatches = withNgFoods(recipe, ctx.household.ngFoods)
    if (hasAllergy(withMatches.ngMatches)) {
      const names = withMatches.ngMatches
        .filter((x) => x.severity === 'allergy')
        .map((x) => x.ngName)
      notes.push(
        `「${recipe.name}」は${names.join('・')}のアレルギーに当たるので、レシピの案から外しました。`,
      )
      continue
    }
    recipes.push(withMatches)
  }
  if (recipes.length) actions.push({ id: newId('ca'), kind: 'recipes', recipes })

  // 品目の変更・削除: 端末から送られた品目だけ
  const itemChanges = (
    changes: Array<{
      id: string
      action: ChatItemChange['action']
      fields: string[]
      name: string
      quantity: number
      unit?: string
    }>,
    list: 'home' | 'buy',
  ) => {
    const byId = new Map(
      listItems(req, list)
        .filter((i) => i.id)
        .map((i) => [i.id, i]),
    )
    const out = new Map<string, ChatItemChange>()
    for (const c of changes) {
      const item = byId.get(c.id)
      if (!item) continue
      // fields に並んだ項目だけを変える
      const has = (f: 'name' | 'quantity' | 'unit') => c.fields.includes(f)
      const change = makeItemChange(
        item,
        c.action,
        {
          name: has('name') ? c.name : null,
          quantity: has('quantity') ? c.quantity : null,
          unit: has('unit') && c.unit !== undefined ? c.unit : null,
        },
        list,
      )
      if (change) out.set(item.id, change)
    }
    return [...out.values()].slice(0, MAX_ITEMS)
  }
  // 追加でないもの（変更・削除・買った／まだ）
  const changesOf = (list: 'home' | 'buy') =>
    ai.items.flatMap((c) =>
      c.list === list && c.action !== 'add' ? [{ ...c, action: c.action }] : [],
    )
  const pantryChanges = itemChanges(changesOf('home'), 'home')
  if (pantryChanges.length) {
    actions.push({ id: newId('ca'), kind: 'pantryChanges', changes: pantryChanges })
  }
  const shoppingChanges = itemChanges(changesOf('buy'), 'buy')
  if (shoppingChanges.length) {
    actions.push({ id: newId('ca'), kind: 'shoppingChanges', changes: shoppingChanges })
  }

  // レシピの変更・削除: 登録済みのレシピだけ。書き換えたあとの材料でも NG 照合する
  const recipeChanges: ChatRecipeChange[] = []
  for (const c of ai.recipes.filter((x) => x.action !== 'add').slice(0, MAX_RECIPES)) {
    const before = recipesById.get(c.id)
    if (!before || recipeChanges.some((x) => x.id === c.id)) continue
    if (c.action === 'delete') {
      recipeChanges.push({ id: before.id, name: before.name, action: 'delete' })
      continue
    }
    // fields に並んだ項目だけを変える
    const has = (f: (typeof recipeFields)[number]) => c.fields.includes(f)
    // 人数や分量を直すだけの依頼で、選んでおいた売り場を変えない。
    const original = [...before.ingredients]
    const ingredients = has('ingredients')
      ? cleanItems(c.ingredients, 'recipe').map((i, _, items) => {
          // 同名行の数が同じなら元の順番を守る。削除・追加時は売り場も照合する。
          const sameCount =
            before.ingredients.filter((b) => b.name === i.name).length ===
            items.filter((b) => b.name === i.name).length
          const sameAisle = original.findIndex(
            (b) => b.name === i.name && ingredientAisle(b) === i.aisle,
          )
          const index =
            sameCount || sameAisle < 0 ? original.findIndex((b) => b.name === i.name) : sameAisle
          if (index < 0) return i
          const [saved] = original.splice(index, 1)
          return { ...i, section: saved.section, aisle: saved.aisle }
        })
      : before.ingredients
    const steps = has('steps') ? c.steps.map((st) => st.trim()).filter(Boolean) : []
    const after: Recipe = {
      ...before,
      name: (has('name') && c.name.trim().slice(0, 60)) || before.name,
      emoji: (has('emoji') && [...c.emoji.trim()][0]) || before.emoji,
      minutes: has('minutes') ? Math.min(Math.max(c.minutes, 1), 600) : before.minutes,
      servings: (has('servings') && clampServings(c.servings)) || before.servings,
      // お気に入りは家族が付けるタグなので、AI がタグを書き換えても残す
      tags: has('tags') ? withFavorite(cleanTags(c.tags), isFavorite(before)) : before.tags,
      ingredients: ingredients.length ? ingredients : before.ingredients,
      steps: steps.length ? steps : before.steps,
      kidsNote: has('kidsNote') ? c.kidsNote.trim() || null : (before.kidsNote ?? null),
    }
    const summary = recipeChangeSummary(before, after)
    if (summary.length === 0) continue
    const withMatches = withNgFoods(after, ctx.household.ngFoods)
    if (
      hasAllergy(withMatches.ngMatches) &&
      !hasAllergy(withNgFoods(before, ctx.household.ngFoods).ngMatches)
    ) {
      const names = withMatches.ngMatches
        .filter((x) => x.severity === 'allergy')
        .map((x) => x.ngName)
      notes.push(
        `「${after.name}」は書き換えると${names.join('・')}のアレルギーに当たります。登録はできますが、献立に入れるときは確認があります。`,
      )
    }
    recipeChanges.push({
      id: before.id,
      name: before.name,
      action: 'update',
      before,
      after: withMatches,
      summary,
    })
  }
  if (recipeChanges.length) {
    actions.push({ id: newId('ca'), kind: 'recipeChanges', changes: recipeChanges })
  }

  const text = [ai.reply.trim(), ...notes].filter(Boolean).join('\n')
  return { text: text || 'ごめんなさい、うまく答えられませんでした。', actions, source: 'ai' }
}

function ruleChat(req: ChatRequest, ctx: ChatContext, reason: RuleReason = 'off'): ChatReply {
  const last = [...req.messages].reverse().find((m) => m.role === 'user')
  const text = last?.text ?? ''
  if (isPlanShoppingRequest(text)) {
    const range = planRangeFromText(text, req.today)
    const result = planShoppingItems(ctx.entries, range, req.pantryNames, req.shoppingNames)
    return {
      text: planShoppingText(range, result),
      actions: result.items.length
        ? [{ id: newId('ca'), kind: 'shopping', items: result.items }]
        : [],
      source: 'rule',
    }
  }
  const edits = ruleEdits(
    text,
    listItems(req, 'home').filter((i) => i.id),
    listItems(req, 'buy').filter((i) => i.id),
    ctx.recipes,
  )
  if (edits) return { ...edits, source: 'rule' }
  const r = ruleReply(text, reason)
  const actions: ChatAction[] = r.kind ? [{ id: newId('ca'), kind: r.kind, items: r.items }] : []
  return { text: r.text, actions, source: 'rule' }
}

/** 今日の前後の献立。AI に「入っている献立」として見せ、入れ替えになるかを示し、材料を集めるのに使う */
export async function loadPlanAround(
  db: D1Database,
  familyId: string,
  todayDate: string,
  recipeList: Recipe[],
): Promise<Pick<ChatContext, 'plan' | 'entries'>> {
  const { results: rows } = await db
    .prepare(
      `SELECT date, slot, position, recipe_id AS recipeId, free_text AS freeText
         FROM kondate_meal_entries WHERE family_id = ? AND date BETWEEN ? AND ?`,
    )
    .bind(familyId, addDays(todayDate, -7), addDays(todayDate, 21))
    .all<{
      date: string
      slot: MealSlot
      position: number
      recipeId: string | null
      freeText: string | null
    }>()
  const recipes = new Map(recipeList.map((r) => [r.id, r]))
  const plan: ChatContext['plan'] = new Map()
  for (const r of [...rows].sort((x, y) => x.position - y.position)) {
    const k = `${r.date}|${r.slot}`
    const title =
      (r.recipeId ? recipes.get(r.recipeId)?.name : null) ?? r.freeText ?? r.recipeId ?? ''
    plan.set(k, [...(plan.get(k) ?? []), { recipeId: r.recipeId, title }])
  }
  const entries: PlannedEntry[] = rows.map((r) => ({
    date: r.date,
    slot: r.slot,
    recipe: (r.recipeId && recipes.get(r.recipeId)) || null,
  }))
  return { plan, entries }
}

/** apiKey が null（仮公開・鍵なし）なら、AI を呼ばずに簡易な読み取りで答える */
export async function chat(
  apiKey: string | null,
  budget: Budget,
  req: ChatRequest,
  ctx: ChatContext,
): Promise<ChatReply> {
  if (!apiKey) return ruleChat(req, ctx)
  // 会話は user から始める（API の決まり）
  const firstUser = req.messages.findIndex((m) => m.role === 'user')
  const history = req.messages.slice(Math.max(firstUser, 0), -1)
  const last = req.messages[req.messages.length - 1]
  if (last.role !== 'user') return ruleChat(req, ctx)
  const system = buildSystem(req, ctx)
  // 呼ぶ前に最大額で予約する。日本語は1文字1トークンより少ないので、文字数で多めに見積もる
  const inputChars = system.length + req.messages.reduce((n, m) => n + m.text.length, 0)
  const maxYen = Math.ceil(costYen(inputChars + 500, MAX_TOKENS))
  const reservation = await reserve(budget, { kind: 'chat', model: MODEL, maxYen })
  if (!reservation) return ruleChat(req, ctx, 'limit')
  try {
    const result = await callClaude(apiKey, {
      system,
      history: history.map((m) => ({ role: m.role, text: m.text })),
      user: last.text,
      schema: AiChatSchema,
      maxTokens: MAX_TOKENS,
      effort: 'low',
    })
    await settle(budget, reservation, result)
    if (!result.ok) return ruleChat(req, ctx, 'error')
    return toReply(result.value, req, ctx)
  } catch (e) {
    console.error('AI のチャットに失敗', e)
    await fail(budget, reservation, e)
    return ruleChat(req, ctx, 'error')
  }
}
