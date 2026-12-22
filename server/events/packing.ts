import type { Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { SESSION_COOKIE } from '../auth/session'
import type { AppEnv } from '../env'
import { hashToken, nowSec } from '../lib/crypto'
import type { EventRecord } from './share'
import { remapKeys } from './shoppingLinks'

type Change =
  | { operation: 'delete' }
  | { operation: 'cancel' | 'edit'; key: number }
  | {
      operation: 'update' | 'split'
      key: number
      next: Pick<EventRecord, 'startAt' | 'rrule'>
      car: { startAt: number; endAt: number } | null | undefined
      newId: string
    }

const conflict = (c: Context<AppEnv>) =>
  c.json(
    { error: { code: 'conflict', message: 'ほかの端末で変わりました。読み直してください' } },
    409,
  )

/**
 * 本人が自分の予定を変えるときだけ、子どもや共有を狭めた予定でも連動する。
 * 予定本体の UPDATE が statements の末尾。車の競合で更新されなければ品にも触れない。
 */
export async function eventBatch(
  c: Context<AppEnv>,
  rec: EventRecord,
  change: Change,
  statements: D1PreparedStatement[],
) {
  const db = c.env.DB
  const { familyId, memberId, role } = c.get('me')
  const userId = c.get('user').id
  const session = await hashToken(c.env.SESSION_PEPPER, getCookie(c, SESSION_COOKIE, 'host') ?? '')
  const owner = `FROM events e
    JOIN members m ON m.user_id = e.owner_user_id AND m.family_id = e.family_id
    JOIN sessions s ON s.user_id = e.owner_user_id
    WHERE e.id = ? AND e.version = ? AND e.family_id = ? AND e.owner_user_id = ?
      AND e.deleted_at IS NULL AND m.id = ? AND m.role = ? AND m.deleted_at IS NULL
      AND s.id_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?
      AND NOT EXISTS (SELECT 1 FROM event_packing_guard WHERE event_id = e.id)`
  const ownerArgs = [rec.id, rec.version, familyId, userId, memberId, role, session, nowSec()]

  // 同じ回に増えた品も検出する。品名やチェック状態は取得せず、確認後のチェックも上書きしない。
  const key = 'key' in change ? change.key : 0
  const single = change.operation === 'cancel' || change.operation === 'edit'
  const scope = `family_id = ? AND event_id = ? AND occurrence_key ${single ? '=' : '>='} ?`
  const args = [familyId, rec.id, change.operation === 'update' ? 0 : key]
  const snapshot = `SELECT json_group_array(json_array(id, occurrence_key, cancelled)) FROM (
    SELECT p.id, p.occurrence_key, EXISTS (
      SELECT 1 FROM event_exceptions x WHERE x.event_id = p.event_id
        AND x.occurrence_key = p.occurrence_key AND x.kind = 'cancelled'
    ) AS cancelled FROM event_packing p WHERE ${scope} ORDER BY p.id)`
  const read = await db
    .prepare(`SELECT (${snapshot}) AS items ${owner}`)
    .bind(...args, ...ownerArgs)
    .first<{ items: string }>()
  if (!read) return conflict(c)

  const items = JSON.parse(read.items) as [string, number, number][]
  const keys = [...new Set(items.map(([, k]) => k))]
  // 復旧時などに不整合が残っていたら、規則の延長や取消の撤回で品を復活させない。
  if (
    items.some(([, , cancelled]) => cancelled) ||
    (keys.length && remapKeys(keys, rec.rrule ? rec.startAt : 0, rec).lost.length)
  )
    return conflict(c)
  const moving =
    'next' in change &&
    (change.operation === 'split' ||
      rec.rrule !== change.next.rrule ||
      (rec.rrule && rec.startAt !== change.next.startAt))
  const map = moving ? remapKeys(keys, key, change.next) : null
  const lost = new Set(
    map?.lost ?? (change.operation === 'cancel' || change.operation === 'delete' ? keys : []),
  )
  const removed = items.filter(([, k]) => lost.has(k))
  const confirmation = c.req.header('X-Packing-Confirmation')
  if (removed.length) {
    // 分割先の乱数IDは再送のたびに変わる。利用者が確かめた変更内容だけを結び付ける。
    const next = 'next' in change ? { fields: change.next, car: change.car } : null
    const token = await hashToken(
      c.env.SESSION_PEPPER,
      JSON.stringify([
        'event-packing-removal-v1',
        familyId,
        memberId,
        userId,
        role,
        rec.id,
        rec.version,
        change.operation,
        key,
        next,
        removed,
      ]),
    )
    if (confirmation !== token) {
      return c.json(
        {
          error: {
            code: 'packing_confirmation',
            message: `持ち物も${removed.length}件削除されます。続けますか？`,
          },
          packingConfirmation: { token, count: removed.length },
        },
        409,
      )
    }
  } else if (confirmation !== undefined) return conflict(c)

  // 0件も含め、照合に失敗すれば version の NOT NULL 制約で一括処理全体を戻す。
  const guard = db
    .prepare(`INSERT INTO event_packing_guard (event_id, version)
    VALUES (?, (SELECT e.version ${owner} AND (${snapshot}) = ?))`)
    .bind(rec.id, ...ownerArgs, ...args, read.items)
  const applied = `${scope} AND EXISTS (SELECT 1 FROM events WHERE id = ? AND version = ?)`
  const appliedArgs = [...args, rec.id, rec.version + 1]
  const changes: D1PreparedStatement[] = []
  if (removed.length) {
    changes.push(
      db
        .prepare(`DELETE FROM event_packing WHERE ${applied}
      AND occurrence_key IN (SELECT value FROM json_each(?))`)
        .bind(...appliedArgs, JSON.stringify([...lost])),
    )
  }
  if ('newId' in change && map && items.length > removed.length) {
    changes.push(
      db
        .prepare(`UPDATE event_packing SET event_id = ?,
      occurrence_key = json_extract(?, '$."' || occurrence_key || '"'), updated_at = ?
      WHERE ${applied}`)
        .bind(change.newId, JSON.stringify(map.targets), nowSec(), ...appliedArgs),
    )
  }
  try {
    const results = await db.batch([
      guard,
      ...statements,
      ...changes,
      db.prepare('DELETE FROM event_packing_guard WHERE event_id = ?').bind(rec.id),
    ])
    return Boolean(results[statements.length]?.meta.changes)
  } catch (error) {
    if (String(error).includes('constraint failed: event_packing_guard.')) return conflict(c)
    throw error
  }
}
