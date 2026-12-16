import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import type { AppEnv } from '../env'
import { hashToken, nowSec, randomToken } from '../lib/crypto'

/*
 * おうちのセッション（security-privacy-cost.md の1章）。
 * Cookie は __Host-ouchi_session（HttpOnly・Secure・SameSite=Lax・Path=/）。DB にはハッシュだけを持つ。
 * 期限は 30 日。使うたびに延ばす（書き込みを減らすため、1日に1回まで）。
 */
export const SESSION_COOKIE = 'ouchi_session'
const DAY = 60 * 60 * 24
export const SESSION_TTL = 30 * DAY

type C = Context<AppEnv>

function writeCookie(c: C, value: string, maxAge: number) {
  setCookie(c, SESSION_COOKIE, value, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge,
  })
}

export async function startSession(c: C, userId: string): Promise<void> {
  const token = randomToken()
  const now = nowSec()
  await c.env.DB.prepare(
    'INSERT INTO sessions (id_hash, user_id, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(await hashToken(c.env.SESSION_PEPPER, token), userId, now + SESSION_TTL, now, now)
    .run()
  writeCookie(c, token, SESSION_TTL)
}

export type SessionUser = { id: string; loginId: string; displayName: string }

/** Cookie からログインした人を読む。無い・切れた・取り消した ときは null */
export async function readSession(c: C): Promise<SessionUser | null> {
  const token = getCookie(c, SESSION_COOKIE, 'host')
  if (!token) return null
  const idHash = await hashToken(c.env.SESSION_PEPPER, token)
  const now = nowSec()
  const row = await c.env.DB.prepare(
    `SELECT s.expires_at, u.id, u.login_id, u.display_name
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
  )
    .bind(idHash, now)
    .first<{ expires_at: number; id: string; login_id: string; display_name: string }>()
  if (!row) return null

  // 使うたびに延ばす（前に延ばしてから1日たっていたら）
  if (row.expires_at < now + SESSION_TTL - DAY) {
    await c.env.DB.prepare('UPDATE sessions SET expires_at = ?, updated_at = ? WHERE id_hash = ?')
      .bind(now + SESSION_TTL, now, idHash)
      .run()
    writeCookie(c, token, SESSION_TTL)
  }
  return { id: row.id, loginId: row.login_id, displayName: row.display_name }
}

export async function endSession(c: C): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE, 'host')
  if (token) {
    const now = nowSec()
    await c.env.DB.prepare('UPDATE sessions SET revoked_at = ?, updated_at = ? WHERE id_hash = ?')
      .bind(now, now, await hashToken(c.env.SESSION_PEPPER, token))
      .run()
  }
  deleteCookie(c, SESSION_COOKIE, { prefix: 'host', path: '/', secure: true })
}

/** 「ほかの端末をすべてログアウト」：この人の今のセッション以外を取り消す */
export async function endOtherSessions(c: C, userId: string): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE, 'host')
  const keep = token ? await hashToken(c.env.SESSION_PEPPER, token) : ''
  const now = nowSec()
  await c.env.DB.prepare(
    'UPDATE sessions SET revoked_at = ?, updated_at = ? WHERE user_id = ? AND id_hash != ? AND revoked_at IS NULL',
  )
    .bind(now, now, userId, keep)
    .run()
}
