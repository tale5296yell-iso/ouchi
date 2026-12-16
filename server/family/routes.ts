import { type Context, Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { requireUser } from '../auth/require'
import type { AppEnv, MemberRef } from '../env'
import { adminEmails } from '../lib/admin'
import { hashToken, nowSec, randomToken } from '../lib/crypto'
import { email, memberColor, oneChar, text } from '../lib/validate'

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

type Me = MemberRef

async function myMember(c: C): Promise<Me | null> {
  return c.env.DB.prepare(
    `SELECT id AS memberId, family_id AS familyId, role FROM members
      WHERE user_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.get('user').id)
    .first<Me>()
}

/** 家族に入っている人だけ。通ったら c.var.me で読める */
const requireMember = createMiddleware<AppEnv>(async (c, next) => {
  const me = await myMember(c)
  if (!me) return c.json({ error: { code: 'no_family', message: '家族に入っていません' } }, 403)
  c.set('me', me)
  await next()
})

family.use('*', requireUser)

/** 家族を作る：ADMIN_EMAILS の人で、まだ家族に入っていない人だけ */
family.post('/', async (c) => {
  const user = c.get('user')
  if (!adminEmails(c.env).includes(user.email)) return forbidden(c)
  if (await myMember(c)) {
    return c.json({ error: { code: 'conflict', message: 'すでに家族に入っています' } }, 409)
  }
  const body = await c.req.json().catch(() => ({}))
  const name = text(body.name, 30)
  const displayName = text(body.displayName, 20)
  const color = memberColor(body.color)
  const shortLabel = oneChar(body.shortLabel)
  if (!name || !displayName || !color || !shortLabel) return bad(c, '入力を確かめてください')

  const now = nowSec()
  const familyId = crypto.randomUUID()
  await c.env.DB.batch([
    c.env.DB.prepare(
      'INSERT INTO families (id, name, timezone, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    ).bind(familyId, name, 'Asia/Tokyo', now, now),
    c.env.DB.prepare(
      `INSERT INTO members (id, family_id, user_id, role, display_name, color, short_label, created_at, updated_at)
       VALUES (?, ?, ?, 'admin', ?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), familyId, user.id, displayName, color, shortLabel, now, now),
  ])
  return c.json({ id: familyId }, 201)
})

family.use('/*', requireMember)

/** 家族とプロフィールの一覧 */
family.get('/', async (c) => {
  const me = c.get('me')
  const fam = await c.env.DB.prepare('SELECT id, name FROM families WHERE id = ?')
    .bind(me.familyId)
    .first<{ id: string; name: string }>()
  const members = await c.env.DB.prepare(
    `SELECT id, role, display_name AS displayName, color, short_label AS shortLabel,
            user_id IS NOT NULL AS hasAccount
       FROM members WHERE family_id = ? AND deleted_at IS NULL ORDER BY created_at`,
  )
    .bind(me.familyId)
    .all<{ hasAccount: number }>()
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
  const role = body.role === 'child' || body.role === 'adult' ? body.role : null
  if (!displayName || !color || !shortLabel || !role) return bad(c, '入力を確かめてください')
  const now = nowSec()
  const id = crypto.randomUUID()
  await c.env.DB.prepare(
    `INSERT INTO members (id, family_id, role, display_name, color, short_label, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, me.familyId, role, displayName, color, shortLabel, now, now)
    .run()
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
  if (!displayName || !color || !shortLabel) return bad(c, '入力を確かめてください')
  await c.env.DB.prepare(
    'UPDATE members SET display_name = ?, color = ?, short_label = ?, updated_at = ? WHERE id = ?',
  )
    .bind(displayName, color, shortLabel, nowSec(), id)
    .run()
  return c.json({ ok: true })
})

/** 開いている招待の一覧：管理者だけ */
family.get('/invitations', async (c) => {
  const me = c.get('me')
  if (me.role !== 'admin') return forbidden(c)
  const rows = await c.env.DB.prepare(
    `SELECT id, invited_email AS email, role, member_id AS memberId, expires_at AS expiresAt
       FROM invitations WHERE family_id = ? AND status = 'open' AND expires_at > ? ORDER BY created_at`,
  )
    .bind(me.familyId, nowSec())
    .all()
  return c.json({ invitations: rows.results })
})

/**
 * 招待を作る：管理者だけ。宛先のメール・7日の期限・1回だけ。
 * 招待のリンクは作ったときに1回だけ返す（DB にはハッシュだけ）。リンクを開くと、そのまま Google でログインに進む。
 */
family.post('/invitations', async (c) => {
  const me = c.get('me')
  if (me.role !== 'admin') return forbidden(c)
  const body = await c.req.json().catch(() => ({}))
  const invitedEmail = email(body.email)
  const role = body.role === 'admin' || body.role === 'adult' ? body.role : null
  if (!invitedEmail || !role) return bad(c, 'メールアドレスを確かめてください')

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
    `INSERT INTO invitations (id, family_id, token_hash, invited_email, member_id, role, status, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
  )
    .bind(
      id,
      me.familyId,
      await hashToken(c.env.SESSION_PEPPER, token),
      invitedEmail,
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
      url: `${origin}/api/auth/login?invite=${encodeURIComponent(token)}`,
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
