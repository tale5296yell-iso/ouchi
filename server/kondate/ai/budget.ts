/*
 * AI の費用の記録と月の上限（K-4。旧 kondate-ui の server/ai/budget.ts。kondate-merge.md の 4.9・4.13）。
 * - 上限は家族ごと・日本時間の月ごと
 * - 上限の判定と予約を、1つの条件付きの書き込みにする（残り 50 円に同時に 40 円を2件、は片方が必ず断られる）
 * - 終わったら実際の額に直す（精算）。精算した額は、後の失敗で減らさない
 * - 予約を解くのは「課金されていないと分かった」ときだけ。成否が分からないときは予約のまま残す
 *   （旧の「失敗で0円に戻す」はやめた）
 */

const USD_PER_M_INPUT = 5
const USD_PER_M_OUTPUT = 25
const YEN_PER_USD = 150
export const DEFAULT_LIMIT_YEN = 1000

export function costYen(inputTokens: number, outputTokens: number): number {
  const usd = (inputTokens * USD_PER_M_INPUT + outputTokens * USD_PER_M_OUTPUT) / 1_000_000
  return Math.round(usd * YEN_PER_USD * 100) / 100
}

/** 日本時間の年月（YYYY-MM） */
export function monthJst(now = Date.now()): string {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 7)
}

/** 誰の・どの家族の AI の呼び出しか（予約・精算に使う） */
export type Budget = { db: D1Database; familyId: string; userId: string; limitYen: number }

/** その家族の今月の額（予約中の分も含む） */
export async function monthTotalYen(
  db: D1Database,
  familyId: string,
  month = monthJst(),
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(cost_yen), 0) AS total FROM kondate_ai_calls
        WHERE family_id = ? AND month = ? AND status IN ('reserved', 'done')`,
    )
    .bind(familyId, month)
    .first<{ total: number }>()
  return row?.total ?? 0
}

/** 予約する。上限を超えるなら null（呼ばない）。判定と書き込みは1つの文 */
export async function reserve(
  b: Budget,
  input: { kind: 'draft' | 'parse' | 'chat'; model: string; maxYen: number },
  now = Date.now(),
): Promise<string | null> {
  const month = monthJst(now)
  const id = `ai-${crypto.randomUUID()}`
  const sec = Math.floor(now / 1000)
  const res = await b.db
    .prepare(
      `INSERT INTO kondate_ai_calls
         (id, family_id, user_id, kind, model, status, cost_yen, month, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, 'reserved', ?, ?, ?, ?
        WHERE (SELECT COALESCE(SUM(cost_yen), 0) FROM kondate_ai_calls
                WHERE family_id = ? AND month = ? AND status IN ('reserved', 'done')) + ? <= ?`,
    )
    .bind(
      id,
      b.familyId,
      b.userId,
      input.kind,
      input.model,
      input.maxYen,
      month,
      sec,
      sec,
      b.familyId,
      month,
      input.maxYen,
      b.limitYen,
    )
    .run()
  return res.meta.changes ? id : null
}

/** 応答が来たら、実際の額に直す（予約中の物だけ。2回目は何もしない） */
export async function settle(
  b: Budget,
  id: string,
  result: {
    model: string
    inputTokens: number
    outputTokens: number
    ok?: boolean
    reason?: string
  },
  now = Date.now(),
): Promise<void> {
  const sec = Math.floor(now / 1000)
  await b.db
    .prepare(
      `UPDATE kondate_ai_calls
          SET status = 'done', model = ?, input_tokens = ?, output_tokens = ?, cost_yen = ?,
              error = ?, duration_ms = (? - created_at) * 1000, updated_at = ?
        WHERE id = ? AND family_id = ? AND status = 'reserved'`,
    )
    .bind(
      result.model,
      result.inputTokens,
      result.outputTokens,
      costYen(result.inputTokens, result.outputTokens),
      result.ok === false ? (result.reason ?? 'not ok') : null,
      sec,
      sec,
      id,
      b.familyId,
    )
    .run()
}

/**
 * 呼び出しが失敗したとき。API が断ったと分かる（HTTP の状態が返った）ときだけ、課金されていないので予約を解く。
 * つながらなかった・時間切れなど、相手に届いたか分からないときは、予約の額のまま残す（理由だけ記録する）
 */
export async function fail(b: Budget, id: string, error: unknown, now = Date.now()): Promise<void> {
  const sec = Math.floor(now / 1000)
  const notCharged = isRejectedByApi(error)
  await b.db
    .prepare(
      `UPDATE kondate_ai_calls
          SET status = CASE WHEN ? THEN 'failed' ELSE status END,
              cost_yen = CASE WHEN ? THEN 0 ELSE cost_yen END,
              error = ?, duration_ms = (? - created_at) * 1000, updated_at = ?
        WHERE id = ? AND family_id = ? AND status = 'reserved'`,
    )
    .bind(notCharged ? 1 : 0, notCharged ? 1 : 0, errorText(error), sec, sec, id, b.familyId)
    .run()
}

/** API が HTTP の状態つきで断った（4xx・5xx の応答が返った）。応答が無い物は「分からない」 */
export function isRejectedByApi(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status
  return typeof status === 'number' && status >= 400
}

/** エラーを、記録に残す短い文にする（API のエラーは状態コードと本文。鍵などは含まれない） */
export function errorText(error: unknown): string | null {
  if (error === undefined || error === null) return null
  const e = error as { status?: unknown; name?: unknown; message?: unknown }
  const head = [e.status, e.name].filter((x) => x !== undefined && x !== null).join(' ')
  const message = typeof e.message === 'string' ? e.message : String(error)
  return (head ? `${head}: ${message}` : message).slice(0, 1000)
}
