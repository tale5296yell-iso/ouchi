import { type Context, Hono } from 'hono'

import { isAvatarKey } from '../../src/family/avatarCatalog'
import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { hashToken, nowSec, randomToken } from '../lib/crypto'
import { memberColor, oneChar, text } from '../lib/validate'

/*
 * 家族・プロフィール・招待（PR 0-4）。
 * すべて、ログインした人の家族の物だけを扱う（別の家族の ID は 404）。
 * 管理者（role = admin）ができるのは、家族の設定・プロフィールの追加・招待だけ。
 */
export const family = new Hono<AppEnv>()

const INVITE_TTL = 7 * 24 * 60 * 60

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)
const forbidden = (c: C) =>
  c.json({ error: { code: 'forbidden', message: '管理者だけができます' } }, 403)

const avatarTaken = (c: C) =>
  c.json(
    {
      error: {
        code: 'avatar_taken',
        message: 'このアイコンは家族が使っています。別のアイコンを選んでください。',
      },
    },
    409,
  )

// 空き確認と保存を同じ文で行う。1文字表示（NULL）は何人でも選べる。
const avatarAvailable = `NOT EXISTS (
  SELECT 1 FROM members WHERE family_id = ? AND id <> ? AND deleted_at IS NULL AND avatar_key = ?
)`

family.use('*', requireUser)
family.use('/*', requireMember)

/** 家族とプロフィールの一覧。同じ秒に追加した人は行の追加順に並べる。 */
family.get('/', async (c) => {
  const me = c.get('me')
  const fam = await c.env.DB.prepare('SELECT id, name FROM families WHERE id = ?')
    .bind(me.familyId)
    .first<{ id: string; name: string }>()
  const members = await c.env.DB.prepare(
    `SELECT id, role, display_name AS displayName, color, short_label AS shortLabel,
            avatar_key AS avatarKey, user_id IS NOT NULL AS hasAccount
       FROM members WHERE family_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid`,
  )
    .bind(me.familyId)
    .all<{ hasAccount: number; avatarKey: string | null }>()
  return c.json({
    family: fam,
    members: members.results.map((m) => ({ ...m, hasAccount: Boolean(m.hasAccount) })),
  })
})

/** プロフィールを足す（子どもなど、アカウントの無い人）：管理者だけ */
family.post('/members', async (c) => {
  const me = c.get('me')
  if (me.role !== 'admin') return forbidden(c)
  const body = await c.req.json().catch(() => ({}))
  const displayName = text(body.displayName, 20)
  const color = memberColor(body.color)
  const shortLabel = oneChar(body.shortLabel)
  const avatarKey = body.avatarKey ?? null
  if (avatarKey !== null && !isAvatarKey(avatarKey)) return bad(c, 'アイコンを選び直してください')
  const role = body.role === 'child' || body.role === 'adult' ? body.role : null
  if (!displayName || !color || !shortLabel || !role) return bad(c, '入力を確かめてください')
  const now = nowSec()
  const id = crypto.randomUUID()
  const result = await c.env.DB.prepare(
    `INSERT INTO members (id, family_id, role, display_name, color, short_label, avatar_key, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${avatarAvailable}`,
  )
    .bind(
      id,
      me.familyId,
      role,
      displayName,
      color,
      shortLabel,
      avatarKey,
      now,
      now,
      me.familyId,
      id,
      avatarKey,
    )
    .run()
  if (!result.meta.changes) return avatarTaken(c)
  return c.json({ id }, 201)
})

/** プロフィールを直す：本人か管理者 */
family.patch('/members/:id', async (c) => {
  const me = c.get('me')
  const id = c.req.param('id')
  const target = await c.env.DB.prepare(
    'SELECT id FROM members WHERE id = ? AND family_id = ? AND deleted_at IS NULL',
  )
    .bind(id, me.familyId)
    .first()
  if (!target) return notFound(c)
  if (id !== me.memberId && me.role !== 'admin') return forbidden(c)

  const body = await c.req.json().catch(() => ({}))
  const displayName = text(body.displayName, 20)
  const color = memberColor(body.color)
  const shortLabel = oneChar(body.shortLabel)
  const avatarKey = body.avatarKey ?? null
  if (avatarKey !== null && !isAvatarKey(avatarKey)) return bad(c, 'アイコンを選び直してください')
  if (!displayName || !color || !shortLabel) return bad(c, '入力を確かめてください')
  // 旧画面からの変更では、その時点のアイコンをそのまま残す。
  const result = await c.env.DB.prepare(
    `UPDATE members SET display_name = ?, color = ?, short_label = ?, updated_at = ?,
            avatar_key = CASE WHEN ? THEN ? ELSE avatar_key END
      WHERE id = ? AND family_id = ? AND deleted_at IS NULL AND ${avatarAvailable}`,
  )
    .bind(
      displayName,
      color,
      shortLabel,
      nowSec(),
      Number(body.avatarKey !== undefined),
      avatarKey,
      id,
      me.familyId,
      me.familyId,
      id,
      avatarKey,
    )
    .run()
  if (!result.meta.changes) return avatarTaken(c)
  return c.json({ ok: true })
})

/** 開いている招待の一覧：管理者だけ */
family.get('/invitations', async (c) => {
  const me = c.get('me')
  if (me.role !== 'admin') return forbidden(c)
  const rows = await c.env.DB.prepare(
    `SELECT id, role, member_id AS memberId, expires_at AS expiresAt
       FROM invitations WHERE family_id = ? AND status = 'open' AND expires_at > ? ORDER BY created_at`,
  )
    .bind(me.familyId, nowSec())
    .all()
  return c.json({ invitations: rows.results })
})

/**
 * 招待を作る：管理者だけ。7日の期限・1回だけ。
 * 招待のリンクは作ったときに1回だけ返す（DB にはハッシュだけ）。リンクを開くと、ID とパスワードを決めて家族に入る画面になる。
 */
family.post('/invitations', async (c) => {
  const me = c.get('me')
  if (me.role !== 'admin') return forbidden(c)
  const body = await c.req.json().catch(() => ({}))
  const role = body.role === 'admin' || body.role === 'adult' ? body.role : 'adult'

  let memberId: string | null = null
  if (body.memberId != null) {
    const m = await c.env.DB.prepare(
      'SELECT id FROM members WHERE id = ? AND family_id = ? AND user_id IS NULL AND deleted_at IS NULL',
    )
      .bind(String(body.memberId), me.familyId)
      .first<{ id: string }>()
    if (!m) return bad(c, 'そのプロフィールには結び付けられません')
    memberId = m.id
  }

  const token = randomToken()
  const now = nowSec()
  const id = crypto.randomUUID()
  await c.env.DB.prepare(
    `INSERT INTO invitations (id, family_id, token_hash, member_id, role, status, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
  )
    .bind(
      id,
      me.familyId,
      await hashToken(c.env.SESSION_PEPPER, token),
      memberId,
      role,
      now + INVITE_TTL,
      now,
      now,
    )
    .run()
  const origin = new URL(c.req.url).origin
  return c.json(
    {
      id,
      url: `${origin}/join?invite=${encodeURIComponent(token)}`,
      expiresAt: now + INVITE_TTL,
    },
    201,
  )
})

/** 招待を取り消す：管理者だけ */
family.delete('/invitations/:id', async (c) => {
  const me = c.get('me')
  if (me.role !== 'admin') return forbidden(c)
  const r = await c.env.DB.prepare(
    `UPDATE invitations SET status = 'revoked', updated_at = ?
      WHERE id = ? AND family_id = ? AND status = 'open'`,
  )
    .bind(nowSec(), c.req.param('id'), me.familyId)
    .run()
  if (!r.meta.changes) return notFound(c)
  return c.json({ ok: true })
})
