import { z } from 'zod'

import {
  aisleIds,
  type Household,
  type ImportedIngredient,
  type NgMatch,
  type RecipeImage,
  type RecipeImportPreview,
} from '@/kondate/api/schema'
import { recipeSections } from '@/kondate/lib/aisles'
import { findNgMatches } from '@/kondate/lib/allergen'
import { guessTags, presetTags } from '@/kondate/lib/recipeTags'
import { parseRecipeText } from '@/kondate/lib/recipeText'
import { clampServings, findServings } from '@/kondate/lib/servings'
import { aislePrompt } from './aisles'
import { type Budget, costYen, fail, reserve, settle } from './budget'
import { callClaude, MODEL } from './claude'

/*
 * レシピの取り込み（A4）。貼り付けた文字、または写真から、料理名・時間・材料・手順・タグを取り出す。
 * NG 照合はサーバーの処理で、正規化した名前と元の文字（raw）の両方で行う（正規化を AI 任せにしないため）。
 * 文字: キーがない・上限・失敗のときは、アプリ内の簡易な読み取り（src/lib/recipeText.ts）を使う。
 * 写真: AI がないと読めないので、そのときは理由を返す（画面で伝える）。
 * どちらも保存はしない。確認画面で人が確かめてから保存する（デザイン原則4）。
 */

const MAX_TOKENS = 4000
/** 写真が何枚もあると、材料も手順も長くなりやすい */
const MAX_TOKENS_IMAGE = 6000

/** 写真は画像のぶん入力が増える（長い辺 1568px で1枚約2500トークン＝約2円）。出力の最大は約23円 */
export function maxYenForImages(count: number): number {
  return 23 + 3 * count
}

/** 文字は、出力の最大に加えて入力（本文・システム文）の費用も含める。1文字を最大1トークンとして多めに見る */
export function maxYenForText(text: string): number {
  const inputTokens = text.length + SYSTEM.length + 200
  return Math.ceil(costYen(inputTokens, MAX_TOKENS))
}

export const AiRecipeSchema = z.strictObject({
  name: z.string(),
  minutes: z.number().int().nullable(),
  /** 何人前か（いつも入れる。書いていなければ推し量った数）。nullable にしないのは文法を小さくするため */
  servings: z.number().int(),
  /** servings がレシピに書いてあったか（false は推し量った数） */
  servingsWritten: z.boolean(),
  ingredients: z.array(
    z.strictObject({
      raw: z.string(),
      name: z.string(),
      quantity: z.number().nullable(),
      unit: z.string(),
      section: z.enum(aisleIds),
    }),
  ),
  steps: z.array(z.string()),
  tags: z.array(z.enum(presetTags as [string, ...string[]])),
})

const SYSTEM = `あなたは日本語のレシピから、材料と手順を取り出すアシスタントです。
- name は料理名。minutes は調理時間（分）。書いていなければ null
- servings は何人分か。書いてあればその数（「2〜3人分」のような範囲は大きいほう）で、servingsWritten を true。書いていなければ材料の量から推し量った数で、servingsWritten を false
- ingredients の raw は元の書き方のまま、name はスーパーでの一般的な呼び方（例: 玉葱→玉ねぎ、人参→にんじん）
- quantity は数値（「少々」「適量」は null）、unit は単位（個・g・大さじ など。なければ空文字）
- ${aislePrompt}
- steps は手順を1つずつ
- tags は、決められた一覧の中から当てはまるものを選ぶ（種類1つ・ジャンル1つ・特徴は当てはまるだけ）
- レシピが読み取れないときは、name を空文字、ingredients を空の配列にする`

/** 正規化した名前と元の文字の両方で照合する */
export function ngMatchesBoth(ingredients: ImportedIngredient[], household: Household): NgMatch[] {
  const byName = findNgMatches(ingredients, household.ngFoods)
  const byRaw = findNgMatches(
    ingredients.map((i) => ({ ...i, name: i.raw })),
    household.ngFoods,
  )
  const seen = new Set(byName.map((m) => m.ngFoodId))
  return [...byName, ...byRaw.filter((m) => !seen.has(m.ngFoodId))]
}

/** 読み取れなかった（理由を画面に出す） */
export class ParseError extends Error {
  readonly code: 'unreadable' | 'ai_required'

  constructor(message: string, code: 'unreadable' | 'ai_required' = 'unreadable') {
    super(message)
    this.code = code
  }
}

function ruleParse(text: string, household: Household): RecipeImportPreview {
  const parsed = parseRecipeText(text)
  if (!parsed.name || parsed.ingredients.length === 0) {
    throw new ParseError(
      '料理名と材料を読み取れませんでした。「材料」の見出しのあとに材料を書いてください',
    )
  }
  return {
    ...parsed,
    tags: guessTags(parsed.minutes),
    ngMatches: ngMatchesBoth(parsed.ingredients, household),
    source: 'rule',
  }
}

type AiInput = { kind: 'text'; text: string } | { kind: 'image'; images: RecipeImage[] }

function imagePrompt(count: number): string {
  if (count === 1) {
    return '写真のレシピ（料理本・手書きのメモ・画面の写しなど）を読み取ってください。JSON で答えてください。'
  }
  return `${count}枚の写真は、1つのレシピを分けて写したものです（例: 1枚目に材料、2枚目に作り方）。並べた順に読み、1つのレシピとしてまとめてください。同じ材料や手順が重なって写っていたら、1つにまとめてください。JSON で答えてください。`
}

/** AI で読み取る。読み取れなければ null（呼ぶ側で代わりの方法か、理由を返す） */
async function aiParse(
  apiKey: string,
  budget: Budget,
  household: Household,
  input: AiInput,
): Promise<RecipeImportPreview | null> {
  const maxYen =
    input.kind === 'image' ? maxYenForImages(input.images.length) : maxYenForText(input.text)
  const reservation = await reserve(budget, { kind: 'parse', model: MODEL, maxYen })
  if (!reservation) return null
  try {
    const result = await callClaude(apiKey, {
      system: SYSTEM,
      user:
        input.kind === 'text'
          ? `次のレシピを読み取ってください。JSON で答えてください。\n\n${input.text}`
          : imagePrompt(input.images.length),
      images: input.kind === 'image' ? input.images : undefined,
      schema: AiRecipeSchema,
      maxTokens: input.kind === 'image' ? MAX_TOKENS_IMAGE : MAX_TOKENS,
      effort: 'low',
    })
    await settle(budget, reservation, result)
    if (!result.ok || !result.value.name || result.value.ingredients.length === 0) return null
    const { name, minutes, steps, tags } = result.value
    const ingredients = result.value.ingredients.map(({ section, ...i }) => ({
      ...i,
      ...recipeSections(i.name, section),
    }))
    const servings = clampServings(result.value.servings)
    // 「書いてあった」を AI の言うとおりに信じない。文字なら、文に「人分・人前」があるかで確かめる（写真は確かめようがない）
    const written =
      result.value.servingsWritten && (input.kind === 'image' || findServings(input.text) !== null)
    return {
      name,
      minutes,
      servings,
      servingsEstimated: servings !== null && !written,
      ingredients,
      steps,
      tags,
      ngMatches: ngMatchesBoth(ingredients, household),
      source: 'ai',
    }
  } catch (e) {
    console.error('AI のレシピ取り込みに失敗', e)
    await fail(budget, reservation, e)
    return null
  }
}

/** apiKey が null（仮公開・鍵なし）なら、AI を呼ばずに簡易な読み取り */
export async function parseRecipe(
  apiKey: string | null,
  budget: Budget,
  household: Household,
  text: string,
): Promise<RecipeImportPreview> {
  if (!apiKey) return ruleParse(text, household)
  return (
    (await aiParse(apiKey, budget, household, { kind: 'text', text })) ?? ruleParse(text, household)
  )
}

export async function parseRecipeImage(
  apiKey: string | null,
  budget: Budget,
  household: Household,
  images: RecipeImage[],
): Promise<RecipeImportPreview> {
  if (!apiKey) {
    throw new ParseError(
      'ここでは写真からの読み取りを使えません（仮公開、または AI の鍵がまだ入っていないため）。文字を貼り付ける方法で取り込んでください',
      'ai_required',
    )
  }
  const preview = await aiParse(apiKey, budget, household, {
    kind: 'image',
    images,
  })
  if (!preview) {
    throw new ParseError(
      '写真からレシピを読み取れませんでした。材料と作り方が写るように撮り直すか、今月の AI の上限に達していないか、設定の「AI の使用額」を確かめてください',
    )
  }
  return preview
}
