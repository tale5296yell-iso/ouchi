import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import type { ZodType } from 'zod'

import {
  type AiUsage,
  ChatRequestSchema,
  ParseRecipeImagesSchema,
  ParseRecipeSchema,
} from '@/kondate/api/schema'
import type { AppEnv } from '../env'
import { type Budget, DEFAULT_LIMIT_YEN, monthTotalYen } from './ai/budget'
import { chat, loadPlanAround } from './ai/chat'
import { ParseError, parseRecipe, parseRecipeImage } from './ai/parse'
import { loadHouseholdView } from './household'
import { loadRecipes } from './repo'

/*
 * こんだての AI（K-4。旧 kondate-ui の server/routes/ai.ts。kondate-merge.md の 4.5・4.9）。
 * - 本物の AI を呼べるのは、本番の公開先（PROD_HOST）で、鍵があるときだけ。仮公開の URL・版ごとの URL・
 *   判定できないときは、費用の予約の前に止め、AI を使わない簡易な読み取りで答える（写真は「使えません」）
 * - こんだての機能が利用開始済みの家族だけ（routes.ts の requireOpen を通った後）
 * - 送る中身は用途ごと：読み取りは本文か写真だけ。相談は献立・レシピ・在庫・NG・人数・子どもの年齢
 *   （氏名・アカウントは送らない）・予算・買い物・呼び出した本人の会話
 */
export const ai = new Hono<AppEnv>()

/** 本番の公開先。ここ以外（仮公開 pr-*-ouchi・版ごとの URL・手元）では AI を呼ばない */
export const PROD_HOST = 'ouchi.kondate-home.workers.dev'

/** AI を呼んでよいときだけ鍵を返す */
export function aiKey(c: Context<AppEnv>): string | null {
  let host = ''
  try {
    host = new URL(c.req.url).hostname
  } catch {
    return null
  }
  if (host !== PROD_HOST) return null
  return c.env.ANTHROPIC_API_KEY || null
}

function budgetOf(c: Context<AppEnv>): Budget {
  return {
    db: c.env.DB,
    familyId: c.get('me').familyId,
    userId: c.get('user').id,
    limitYen: Number(c.env.AI_MONTHLY_LIMIT_YEN ?? DEFAULT_LIMIT_YEN),
  }
}

function validJson<T extends ZodType>(schema: T) {
  return zValidator('json', schema, (r, c) => {
    if (!r.success) {
      return c.json(
        { error: { code: 'bad_request', message: '送った内容が正しくありません' } },
        400,
      )
    }
  })
}

const parseError = (c: Context, e: ParseError) =>
  c.json({ error: { code: e.code, message: e.message } }, 422)

/** 貼り付けた文字から読み取る（保存はしない。確認画面で人が確かめてから保存する） */
ai.post('/recipes/parse', validJson(ParseRecipeSchema), async (c) => {
  const household = await loadHouseholdView(c.env.DB, c.get('me').familyId)
  try {
    return c.json(await parseRecipe(aiKey(c), budgetOf(c), household, c.req.valid('json').text))
  } catch (e) {
    if (e instanceof ParseError) return parseError(c, e)
    throw e
  }
})

/** 写真から読み取る（保存はしない） */
ai.post('/recipes/parse-image', validJson(ParseRecipeImagesSchema), async (c) => {
  const household = await loadHouseholdView(c.env.DB, c.get('me').familyId)
  try {
    return c.json(
      await parseRecipeImage(aiKey(c), budgetOf(c), household, c.req.valid('json').images),
    )
  } catch (e) {
    if (e instanceof ParseError) return parseError(c, e)
    throw e
  }
})

/** AI に頼む（チャット）。登録の案を返すだけで、登録はしない */
ai.post('/chat', validJson(ChatRequestSchema), async (c) => {
  const familyId = c.get('me').familyId
  const req = c.req.valid('json')
  const [household, recipes] = await Promise.all([
    loadHouseholdView(c.env.DB, familyId),
    loadRecipes(c.env.DB, familyId),
  ])
  const around = await loadPlanAround(c.env.DB, familyId, req.today, recipes)
  return c.json(await chat(aiKey(c), budgetOf(c), req, { household, recipes, ...around }))
})

/** 今月の AI の使用額（家族ごと）。AI を呼べない所では enabled: false */
ai.get('/ai/usage', async (c) => {
  const body: AiUsage = {
    monthYen: Math.round((await monthTotalYen(c.env.DB, c.get('me').familyId)) * 10) / 10,
    limitYen: Number(c.env.AI_MONTHLY_LIMIT_YEN ?? DEFAULT_LIMIT_YEN),
    enabled: aiKey(c) !== null,
  }
  return c.json(body)
})
