import type { GoogleIdentity } from '../auth/google'
import { MEMBER_COLORS } from '../lib/validate'

/*
 * 招待を受ける（architecture.md の2章、決定 8-A）。
 * Google が確かめ済みのメールが、招待の宛先と一致したときだけ家族に入れる。
 * 招待の消費とプロフィールの作成（または既存のプロフィールへの結び付け）は、D1 の batch で1つの取引にする。
 * 同時に2人が開いても、`status = 'open'` の条件付きの UPDATE が1行を変えた人だけが入る。
 */
export type AcceptResult =
  | { kind: 'ok'; userId: string }
  | { kind: 'invite_invalid' | 'invite_mismatch' }

export async function acceptInvitation(
  db: D1Database,
  p: { inviteHash: string; identity: GoogleIdentity; existingUserId: string | null; now: number },
): Promise<AcceptResult> {
  const inv = await db
    .prepare(
      `SELECT id, family_id, invited_email, member_id FROM invitations
        WHERE token_hash = ? AND status = 'open' AND expires_at > ?`,
    )
    .bind(p.inviteHash, p.now)
    .first<{
      id: string
      family_id: string
      invited_email: string | null
      member_id: string | null
    }>()
  if (!inv) return { kind: 'invite_invalid' }
  if (!inv.invited_email || inv.invited_email !== p.identity.email)
    return { kind: 'invite_mismatch' }

  const { identity, now } = p
  const userId = p.existingUserId ?? crypto.randomUUID()

  // 新しいプロフィールの色は、家族でまだ使っていない色から
  const used = await db
    .prepare('SELECT color FROM members WHERE family_id = ? AND deleted_at IS NULL')
    .bind(inv.family_id)
    .all<{ color: string }>()
  const taken = new Set(used.results.map((r) => r.color))
  const color = MEMBER_COLORS.find((c) => !taken.has(c)) ?? MEMBER_COLORS[0]
  const shortLabel =
    [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(identity.name)][0]?.segment ??
    '?'

  await db.batch([
    db
      .prepare(
        `INSERT INTO users (id, google_sub, email, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, display_name = excluded.display_name, updated_at = excluded.updated_at`,
      )
      .bind(userId, identity.sub, identity.email, identity.name, now, now),
    // 既存プロフィールへの紐付けは、先にプロフィールを結び、結べたときだけ招待を消費する
    ...(inv.member_id
      ? [
          db
            .prepare(
              `UPDATE members SET user_id = ?, updated_at = ?
                WHERE id = ? AND user_id IS NULL AND deleted_at IS NULL
                  AND EXISTS (SELECT 1 FROM invitations WHERE id = ? AND status = 'open' AND expires_at > ?)`,
            )
            .bind(userId, now, inv.member_id, inv.id, now),
          db
            .prepare(
              `UPDATE invitations SET status = 'used', used_by_user_id = ?, updated_at = ?
                WHERE id = ? AND status = 'open' AND expires_at > ?
                  AND EXISTS (SELECT 1 FROM members WHERE id = ? AND user_id = ?)`,
            )
            .bind(userId, now, inv.id, now, inv.member_id, userId),
        ]
      : [
          db
            .prepare(
              `UPDATE invitations SET status = 'used', used_by_user_id = ?, updated_at = ?
                WHERE id = ? AND status = 'open' AND expires_at > ?`,
            )
            .bind(userId, now, inv.id, now),
        ]),
    ...(inv.member_id
      ? []
      : [
          db
            .prepare(
              `INSERT INTO members (id, family_id, user_id, role, display_name, color, short_label, created_at, updated_at)
               SELECT ?, family_id, ?, role, ?, ?, ?, ?, ? FROM invitations WHERE id = ? AND status = 'used' AND used_by_user_id = ?`,
            )
            .bind(
              crypto.randomUUID(),
              userId,
              identity.name,
              color,
              shortLabel,
              now,
              now,
              inv.id,
              userId,
            ),
        ]),
  ])

  const member = await db
    .prepare('SELECT id FROM members WHERE user_id = ? AND deleted_at IS NULL')
    .bind(userId)
    .first()
  if (!member) {
    // 同時に別の人が使った、など。入れなかった人の記録は残さない
    if (!p.existingUserId) await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run()
    return { kind: 'invite_invalid' }
  }
  return { kind: 'ok', userId }
}
