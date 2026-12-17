import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

/*
 * Claude の呼び出し（1回の構造化出力）。テストでは setClaudeCallerForTest で偽物に差し替える。
 * - モデルは claude-opus-5-5。断られたとき（refusal）は、サーバー側の代わりのモデルで続ける（fallbacks: "default"）。
 * - 出力は JSON スキーマで形を決め（output_config.format）、受け取ったら Zod でもう一度確かめる。
 */

export const MODEL = 'claude-opus-5-5'

export type ClaudeRequest<T> = {
  system: string
  /** それまでの会話（チャット）。最後の user の前に並べる */
  history?: Array<{ role: 'user' | 'assistant'; text: string }>
  user: string
  /** 写真を一緒に送るとき（base64。複数枚なら並べた順に） */
  images?: Array<{ mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }>
  schema: z.ZodType<T>
  maxTokens: number
  effort: 'low' | 'medium' | 'high'
}

export type ClaudeResult<T> =
  | { ok: true; value: T; model: string; inputTokens: number; outputTokens: number }
  | {
      ok: false
      reason: 'refused' | 'invalid'
      model: string
      inputTokens: number
      outputTokens: number
    }

export type ClaudeCaller = <T>(apiKey: string, req: ClaudeRequest<T>) => Promise<ClaudeResult<T>>

/*
 * 構造化出力が受け付けない指定。Zod は z.number().int() に安全な整数の範囲（minimum/maximum）を自動で付けるが、
 * Claude の API は integer 型のそれを 400 で断る（2026-11-28、本番で確認）。範囲は受け取ったあと Zod で確かめる。
 */
const UNSUPPORTED_KEYS = new Set([
  '$schema',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'pattern',
])

function stripUnsupported(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripUnsupported)
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(node)) {
      if (!UNSUPPORTED_KEYS.has(k)) out[k] = stripUnsupported(v)
    }
    return out
  }
  return node
}

/** Zod から、構造化出力に送る JSON スキーマを作る */
export function toOutputSchema(schema: z.ZodType): Record<string, unknown> {
  return stripUnsupported(z.toJSONSchema(schema, { target: 'draft-7' })) as Record<string, unknown>
}

const realCaller: ClaudeCaller = async (apiKey, req) => {
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: 60_000 })
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: req.maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: req.system,
    messages: [
      ...(req.history ?? []).map((m) => ({ role: m.role, content: m.text })),
      {
        role: 'user',
        content: req.images?.length
          ? [
              ...req.images.map((image) => ({
                type: 'image' as const,
                source: {
                  type: 'base64' as const,
                  media_type: image.mediaType,
                  data: image.data,
                },
              })),
              { type: 'text' as const, text: req.user },
            ]
          : req.user,
      },
    ],
    output_config: {
      effort: req.effort,
      format: {
        type: 'json_schema',
        schema: toOutputSchema(req.schema),
      },
    },
  })
  const usage = {
    model: response.model,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  }
  if (response.stop_reason === 'refusal') return { ok: false, reason: 'refused', ...usage }
  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'invalid', ...usage }
  }
  const parsed = req.schema.safeParse(json)
  if (!parsed.success) return { ok: false, reason: 'invalid', ...usage }
  return { ok: true, value: parsed.data, ...usage }
}

let caller: ClaudeCaller = realCaller

export async function callClaude<T>(
  apiKey: string,
  req: ClaudeRequest<T>,
): Promise<ClaudeResult<T>> {
  const result = await caller(apiKey, req)
  // テストの偽物の答えも、本物と同じスキーマに合っていなければならない（形のずれを見逃さない）
  if (caller !== realCaller && result.ok) req.schema.parse(result.value)
  return result
}

/** テスト用。null で元に戻す */
export function setClaudeCallerForTest(fake: ClaudeCaller | null): void {
  caller = fake ?? realCaller
}
