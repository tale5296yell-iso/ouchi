import { expand, parseRule } from './rrule'

type Guard = { sql: string; args: unknown[] }

/** 買い物と持ち物は同じ時刻差と規則で新しい回へ移す。 */
export function remapKeys(
  keys: number[],
  firstKey: number,
  next: { startAt: number; rrule: string | null },
) {
  const rule = parseRule(next.rrule)
  const delta = next.startAt - firstKey
  const last = keys.reduce((max, k) => Math.max(max, k), firstKey) + delta
  const valid = new Set(rule ? expand(rule, next.startAt, 1, next.startAt, last + 1) : [])
  const targets: Record<number, number> = {}
  const lost: number[] = []
  for (const k of keys) {
    // 単発はキー0。繰り返しを単発に戻すとき、先頭以外の品はまとめない。
    if (!rule && k === firstKey) targets[k] = 0
    else if (valid.has(k + delta)) targets[k] = k + delta
    else lost.push(k)
  }
  return { targets, lost }
}

/** 「すべての回」と「この回以降」で、買い物の関連だけを例外と同じ時刻差で移す。 */
export async function moveShoppingLinks(
  db: D1Database,
  familyId: string,
  eventId: string,
  firstKey: number,
  next: { id: string; startAt: number; rrule: string | null },
  guard: Guard,
) {
  const scope = 'family_id = ? AND event_id = ? AND occurrence_key >= ?'
  const args = [familyId, eventId, firstKey]
  const { results } = await db
    .prepare(`SELECT DISTINCT occurrence_key AS k FROM event_shopping WHERE ${scope}`)
    .bind(...args)
    .all<{ k: number }>()
  const { targets, lost } = remapKeys(
    results.map(({ k }) => k),
    firstKey,
    next,
  )

  // 予定と同じ一括処理の中だけで負の値に退避し、新旧のキーが重なっても衝突させない。
  // 読んだ後に別の回への関連が増えた場合、対応表にないキーはNULLとなる。
  // NOT NULL制約で予定ごと巻き戻す。外された品は作り直さない。
  return [
    db
      .prepare(`DELETE FROM event_shopping WHERE ${scope} AND ${guard.sql}
        AND occurrence_key IN (SELECT value FROM json_each(?))`)
      .bind(...args, ...guard.args, JSON.stringify(lost)),
    db
      .prepare(`UPDATE event_shopping SET event_id = ?,
        occurrence_key = -1 - json_extract(?, '$."' || occurrence_key || '"')
        WHERE ${scope} AND ${guard.sql}`)
      .bind(next.id, JSON.stringify(targets), ...args, ...guard.args),
    db
      .prepare(`UPDATE event_shopping SET occurrence_key = -1 - occurrence_key
        WHERE family_id = ? AND event_id = ? AND occurrence_key < 0 AND ${guard.sql}`)
      .bind(familyId, next.id, ...guard.args),
  ]
}

export function shoppingLinksChanged(error: unknown) {
  return String(error).includes('NOT NULL constraint failed: event_shopping.occurrence_key')
}
