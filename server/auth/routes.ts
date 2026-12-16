import { type Context, Hono } from 'hono'

import type { AppEnv } from '../env'
import { hashToken, nowSec } from '../lib/crypto'
import { loginId, memberColor, oneChar, password, text } from '../lib/validate'
import { hashPassword, verifyPassword } from './password'
import { endOtherSessions, endSession, readSession, startSession } from './session'

/*
 * ログイン（2026-12-16 いその変更で、Google から ID とパスワードに切り替えた）
 *
 * - 最初の1回（家族がまだ無いとき）：POST /api/auth/setup で、管理者のアカウントと家族を作る
 * - 招待のリンク（/join?invite=…）：POST /api/auth/join で、自分の ID とパスワードを決めて家族に入る
 * - ふだん：POST /api/auth/login
 * パスワードは password.ts のハッシュだけを持つ。同じ ID で 15 分に 10 回失敗したら、しばらく止める。
 */
export const auth = new Hono<AppEnv>()

type C = Context<AppEnv>

const FAIL_WINDOW = 15 * 60
const FAIL_LIMIT = 10

const err = (c: C, status: 400 | 401 | 404 | 409 | 410 | 429, code: string, message: string) =>
  c.json({ error: { code, message } }, status)

function familyCount(db: D1Database) {
  return db.prepare('SELECT count(*) AS n FROM families').first<{ n: number }>()
}

/** 最初の家族を作る画面を出すか */
auth.get('/status', async (c) => {
  const r = await familyCount(c.env.DB)
  return c.json({ setupNeeded: (r?.n ?? 0) === 0 })
})

type Profile = { displayName: string; color: string; shortLabel: string }

type Account = { ok: true; id: string; pw: string; profile: Profile } | { ok: false; error: string }

function readAccount(body: Record<string, unknown>): Account {
  const id = loginId(body.loginId)
  const pw = password(body.password)
  const displayName = text(body.displayName, 20)
  const color = memberColor(body.color)
  const shortLabel = oneChar(body.shortLabel)
  if (!id) return { ok: false, error: 'ID は英小文字・数字で 3〜32 文字にしてください' }
  if (!pw) return { ok: false, error: 'パスワードは 8 文字以上にしてください' }
  if (!displayName || !color || !shortLabel)
    return { ok: false, error: '名前・1文字・色を確かめてください' }
  return { ok: true, id, pw, profile: { displayName, color, shortLabel } }
}

const isUniqueError = (e: unknown) => String(e).includes('UNIQUE')

/** 最初の1回：管理者のアカウントと家族を作る。家族がもうあれば断る */
auth.post('/setup', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const acc = readAccount(body)
  const familyName = text(body.familyName, 30)
  if (!acc.ok) return err(c, 400, 'bad_request', acc.error)
  if (!familyName) return err(c, 400, 'bad_request', '家族の名前を入れてください')
  if (((await familyCount(c.env.DB))?.n ?? 0) > 0) {
    return err(c, 409, 'already_setup', 'もう家族があります。ログインしてください')
  }

  const now = nowSec()
  const userId = crypto.randomUUID()
  const familyId = crypto.randomUUID()
  const db = c.env.DB
  try {
    // 家族の行は「まだ1つも無いとき」だけ入る。同時に2人が作っても、家族は1つだけ
    await db.batch([
      db
        .prepare(
          `INSERT INTO users (id, google_sub, email, display_name, login_id, password_hash, created_at, updated_at)
           VALUES (?, ?, '', ?, ?, ?, ?, ?)`,
        )
        .bind(
          userId,
          `local:${userId}`,
          acc.profile.displayName,
          acc.id,
          await hashPassword(acc.pw),
          now,
          now,
        ),
      db
        .prepare(
          `INSERT INTO families (id, name, timezone, created_at, updated_at)
           SELECT ?, ?, 'Asia/Tokyo', ?, ? WHERE NOT EXISTS (SELECT 1 FROM families)`,
        )
        .bind(familyId, familyName, now, now),
      db
        .prepare(
          `INSERT INTO members (id, family_id, user_id, role, display_name, color, short_label, created_at, updated_at)
           SELECT ?, ?, ?, 'admin', ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM families WHERE id = ?)`,
        )
        .bind(
          crypto.randomUUID(),
          familyId,
          userId,
          acc.profile.displayName,
          acc.profile.color,
          acc.profile.shortLabel,
          now,
          now,
          familyId,
        ),
    ])
  } catch (e) {
    if (isUniqueError(e)) return err(c, 409, 'login_id_taken', 'その ID はもう使われています')
    throw e
  }
  const made = await db.prepare('SELECT 1 FROM families WHERE id = ?').bind(familyId).first()
  if (!made) {
    await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run()
    return err(c, 409, 'already_setup', 'もう家族があります。ログインしてください')
  }
  await startSession(c, userId)
  return c.json({ ok: true }, 201)
})

auth.post('/login', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const id = loginId(body.loginId)
  const pw = typeof body.password === 'string' ? body.password : ''
  if (!id || !pw) return err(c, 401, 'bad_credentials', 'ID かパスワードが違います')

  const now = nowSec()
  const db = c.env.DB
  const fails = await db
    .prepare('SELECT count(*) AS n FROM login_failures WHERE login_id = ? AND failed_at > ?')
    .bind(id, now - FAIL_WINDOW)
    .first<{ n: number }>()
  if ((fails?.n ?? 0) >= FAIL_LIMIT) {
    return err(
      c,
      429,
      'too_many_attempts',
      '失敗が続いたので、15 分ほど待ってからもう一度お試しください',
    )
  }

  const user = await db
    .prepare('SELECT id, password_hash FROM users WHERE login_id = ?')
    .bind(id)
    .first<{ id: string; password_hash: string | null }>()
  if (!(await verifyPassword(pw, user?.password_hash ?? null)) || !user) {
    await db.batch([
      db.prepare('INSERT INTO login_failures (login_id, failed_at) VALUES (?, ?)').bind(id, now),
      db.prepare('DELETE FROM login_failures WHERE failed_at <= ?').bind(now - FAIL_WINDOW),
    ])
    return err(c, 401, 'bad_credentials', 'ID かパスワードが違います')
  }
  await db.prepare('DELETE FROM login_failures WHERE login_id = ?').bind(id).run()
  await startSession(c, user.id)
  return c.json({ ok: true })
})

type Invite = { id: string; family_id: string; member_id: string | null; family_name: string }

async function findInvite(c: C, token: unknown): Promise<Invite | null> {
  if (typeof token !== 'string' || !token) return null
  return c.env.DB.prepare(
    `SELECT i.id, i.family_id, i.member_id, f.name AS family_name
       FROM invitations i JOIN families f ON f.id = i.family_id
      WHERE i.token_hash = ? AND i.status = 'open' AND i.expires_at > ?`,
  )
    .bind(await hashToken(c.env.SESSION_PEPPER, token), nowSec())
    .first<Invite>()
}

/** 招待のリンクを開いたとき：どの家族への招待か（使えないなら 404） */
auth.get('/invite', async (c) => {
  const inv = await findInvite(c, c.req.query('token'))
  if (!inv) return err(c, 404, 'invite_invalid', 'この招待のリンクは、使用済みか期限切れです')
  return c.json({ familyName: inv.family_name })
})

/**
 * 招待を受けて家族に入る。リンクを持っている人が本人（LINE などで本人にだけ送る。7日・1回だけ）。
 * 招待の消費とプロフィールの作成（または先に作ったプロフィールへの結び付け）は、batch で1つの取引にする。
 * 同時に2人が使っても、`status = 'open'` の条件付きの UPDATE が1行を変えた人だけが入る。
 */
auth.post('/join', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const acc = readAccount(body)
  if (!acc.ok) return err(c, 400, 'bad_request', acc.error)
  const inv = await findInvite(c, body.token)
  if (!inv) return err(c, 410, 'invite_invalid', 'この招待のリンクは、使用済みか期限切れです')

  const now = nowSec()
  const userId = crypto.randomUUID()
  const db = c.env.DB
  const insertUser = db
    .prepare(
      `INSERT INTO users (id, google_sub, email, display_name, login_id, password_hash, created_at, updated_at)
       VALUES (?, ?, '', ?, ?, ?, ?, ?)`,
    )
    .bind(
      userId,
      `local:${userId}`,
      acc.profile.displayName,
      acc.id,
      await hashPassword(acc.pw),
      now,
      now,
    )
  const consume = (extra = '', ...args: unknown[]) =>
    db
      .prepare(
        `UPDATE invitations SET status = 'used', used_by_user_id = ?, updated_at = ?
          WHERE id = ? AND status = 'open' AND expires_at > ? ${extra}`,
      )
      .bind(userId, now, inv.id, now, ...args)

  const stmts = inv.member_id
    ? [
        insertUser,
        // 先に作ったプロフィールへ結び、結べたときだけ招待を使う
        db
          .prepare(
            `UPDATE members SET user_id = ?, display_name = ?, color = ?, short_label = ?, updated_at = ?
              WHERE id = ? AND family_id = ? AND user_id IS NULL AND deleted_at IS NULL
                AND EXISTS (SELECT 1 FROM invitations WHERE id = ? AND status = 'open' AND expires_at > ?)`,
          )
          .bind(
            userId,
            acc.profile.displayName,
            acc.profile.color,
            acc.profile.shortLabel,
            now,
            inv.member_id,
            inv.family_id,
            inv.id,
            now,
          ),
        consume(
          'AND EXISTS (SELECT 1 FROM members WHERE id = ? AND user_id = ?)',
          inv.member_id,
          userId,
        ),
      ]
    : [
        insertUser,
        consume(),
        db
          .prepare(
            `INSERT INTO members (id, family_id, user_id, role, display_name, color, short_label, created_at, updated_at)
             SELECT ?, family_id, ?, role, ?, ?, ?, ?, ? FROM invitations
              WHERE id = ? AND status = 'used' AND used_by_user_id = ?`,
          )
          .bind(
            crypto.randomUUID(),
            userId,
            acc.profile.displayName,
            acc.profile.color,
            acc.profile.shortLabel,
            now,
            now,
            inv.id,
            userId,
          ),
      ]
  try {
    await db.batch(stmts)
  } catch (e) {
    if (isUniqueError(e)) return err(c, 409, 'login_id_taken', 'その ID はもう使われています')
    throw e
  }

  const member = await db
    .prepare('SELECT 1 FROM members WHERE user_id = ? AND deleted_at IS NULL')
    .bind(userId)
    .first()
  if (!member) {
    // 同時に別の人が使った、など。入れなかった人の記録は残さない
    await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run()
    return err(c, 410, 'invite_invalid', 'この招待のリンクは、使用済みか期限切れです')
  }
  await startSession(c, userId)
  return c.json({ ok: true }, 201)
})

auth.post('/logout', async (c) => {
  await endSession(c)
  return c.json({ ok: true })
})

auth.post('/logout-others', async (c) => {
  const user = await readSession(c)
  if (!user) return err(c, 401, 'unauthorized', 'ログインしてください')
  await endOtherSessions(c, user.id)
  return c.json({ ok: true })
})
