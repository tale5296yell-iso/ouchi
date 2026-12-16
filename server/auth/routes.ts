import { type Context, Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import type { AppEnv } from '../env'
import { acceptInvitation } from '../family/invite'
import { adminEmails } from '../lib/admin'
import { hashToken, nowSec, pkceChallenge, randomToken } from '../lib/crypto'
import { authorizeUrl, exchangeCode, GoogleLoginError } from './google'
import { endOtherSessions, endSession, readSession, startSession } from './session'

/*
 * ログインの流れ（PR 0-3）
 *
 * Google に登録できる戻り先は決まった URL だけなので、Google とのやり取りは本番の URL（APP_ORIGIN）で行う。
 *   1. GET /api/auth/login（どの URL でも）
 *      - 仮公開の URL では、合言葉の控え（handoff の Cookie）を置いて、本番の URL の /api/auth/login へ回す
 *      - 本番の URL では、state を Cookie と DB に置いて Google へ
 *   2. GET /api/auth/callback（本番の URL）：Google から戻る。だれかを確かめ、入ってよい人だけ通す
 *      - 本番の URL で始めたなら、そのままセッションを作る
 *      - 仮公開の URL で始めたなら、1回だけの合言葉（60 秒）を作って、仮公開の /api/auth/handoff へ
 *   3. GET /api/auth/handoff（仮公開の URL）：合言葉と Cookie の控えが合えば、その URL のセッションを作る
 *
 * 入ってよい人：ADMIN_EMAILS のメール、または家族のプロフィールに結び付いたアカウント（招待は PR 0-4）。
 * それ以外の人は users にも記録しない。
 */
export const auth = new Hono<AppEnv>()

const STATE_COOKIE = 'ouchi_oauth'
const HANDOFF_COOKIE = 'ouchi_handoff'
const FLOW_TTL = 10 * 60
const HANDOFF_TTL = 60

type C = Context<AppEnv>

/** 仮公開の URL（pr-<番号>-ouchi.<サブドメイン>.workers.dev）か、本番の URL そのものか */
export function isAllowedOrigin(appOrigin: string, origin: string): boolean {
  if (origin === appOrigin) return true
  const app = new URL(appOrigin)
  const [worker, ...rest] = app.hostname.split('.')
  if (app.protocol !== 'https:' || rest.length === 0) return false
  const re = new RegExp(`^https://[a-z0-9-]+-${worker}\\.${rest.join('\\.')}$`)
  return re.test(origin)
}

const failed = (c: C, reason: string, origin = c.env.APP_ORIGIN) =>
  c.redirect(`${origin}/?login_error=${encodeURIComponent(reason)}`)

// 秘密の値がまだ入っていない間は、Google へ送らずに止める
auth.use('*', async (c, next) => {
  const e = c.env
  if (!e.GOOGLE_CLIENT_ID || !e.GOOGLE_CLIENT_SECRET || !e.SESSION_PEPPER || !e.APP_ORIGIN) {
    return c.json(
      { error: { code: 'not_configured', message: 'ログインの準備ができていません' } },
      503,
    )
  }
  await next()
})

auth.get('/login', async (c) => {
  const here = new URL(c.req.url).origin
  const appOrigin = c.env.APP_ORIGIN

  if (here !== appOrigin) {
    if (!isAllowedOrigin(appOrigin, here)) return c.text('この URL からはログインできません', 400)
    // 仮公開：この URL の Cookie に控えを置き、本番の URL で Google とやり取りする
    const nonce = randomToken()
    setCookie(c, HANDOFF_COOKIE, nonce, {
      prefix: 'host',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: FLOW_TTL,
    })
    const q = new URLSearchParams({
      return_origin: here,
      handoff: await hashToken(c.env.SESSION_PEPPER, nonce),
    })
    const invite = c.req.query('invite')
    if (invite) q.set('invite', invite)
    return c.redirect(`${appOrigin}/api/auth/login?${q}`)
  }

  const returnOrigin = c.req.query('return_origin') ?? appOrigin
  if (!isAllowedOrigin(appOrigin, returnOrigin)) return c.text('戻り先が違います', 400)
  const handoffNonceHash = returnOrigin === appOrigin ? null : (c.req.query('handoff') ?? null)
  if (returnOrigin !== appOrigin && !handoffNonceHash) return c.text('控えがありません', 400)

  // 招待のリンク（/api/auth/login?invite=…）から始めたとき
  const invite = c.req.query('invite')
  const inviteHash = invite ? await hashToken(c.env.SESSION_PEPPER, invite) : null

  const state = randomToken()
  const nonce = randomToken()
  const codeVerifier = randomToken(48)
  const now = nowSec()
  await c.env.DB.prepare(
    `INSERT INTO oauth_states (state_hash, code_verifier, nonce, return_origin, handoff_nonce_hash, invite_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      await hashToken(c.env.SESSION_PEPPER, state),
      codeVerifier,
      nonce,
      returnOrigin,
      handoffNonceHash,
      inviteHash,
      now + FLOW_TTL,
      now,
    )
    .run()
  // 古い途中の記録を片付ける（行は少ないので、ログインのたびでよい）
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM oauth_states WHERE expires_at <= ?').bind(now),
    c.env.DB.prepare('DELETE FROM login_handoffs WHERE expires_at <= ?').bind(now),
  ])

  setCookie(c, STATE_COOKIE, state, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: FLOW_TTL,
  })
  return c.redirect(
    authorizeUrl({
      clientId: c.env.GOOGLE_CLIENT_ID,
      redirectUri: `${appOrigin}/api/auth/callback`,
      state,
      nonce,
      codeChallenge: await pkceChallenge(codeVerifier),
    }),
  )
})

auth.get('/callback', async (c) => {
  const appOrigin = c.env.APP_ORIGIN
  const state = c.req.query('state')
  const code = c.req.query('code')
  const cookieState = getCookie(c, STATE_COOKIE, 'host')
  deleteCookie(c, STATE_COOKIE, { prefix: 'host', path: '/', secure: true })
  if (c.req.query('error')) return failed(c, 'cancelled')
  if (!state || !code || !cookieState || cookieState !== state) return failed(c, 'state')

  const now = nowSec()
  const flow = await c.env.DB.prepare(
    `DELETE FROM oauth_states WHERE state_hash = ? AND expires_at > ?
     RETURNING code_verifier, nonce, return_origin, handoff_nonce_hash, invite_hash`,
  )
    .bind(await hashToken(c.env.SESSION_PEPPER, state), now)
    .first<{
      code_verifier: string
      nonce: string
      return_origin: string
      handoff_nonce_hash: string | null
      invite_hash: string | null
    }>()
  if (!flow) return failed(c, 'state')

  let identity: Awaited<ReturnType<typeof exchangeCode>>
  try {
    identity = await exchangeCode({
      clientId: c.env.GOOGLE_CLIENT_ID,
      clientSecret: c.env.GOOGLE_CLIENT_SECRET,
      redirectUri: `${appOrigin}/api/auth/callback`,
      code,
      codeVerifier: flow.code_verifier,
      nonce: flow.nonce,
      now,
    })
  } catch (e) {
    if (e instanceof GoogleLoginError) {
      console.warn('Google のログインに失敗', e.message)
      return failed(c, 'google', flow.return_origin)
    }
    throw e
  }

  // 入ってよい人か：管理者のメール、家族のプロフィールに結び付いたアカウント、または宛先の合う招待
  const existing = await c.env.DB.prepare(
    `SELECT u.id, m.id AS member_id FROM users u
       LEFT JOIN members m ON m.user_id = u.id AND m.deleted_at IS NULL
      WHERE u.google_sub = ?`,
  )
    .bind(identity.sub)
    .first<{ id: string; member_id: string | null }>()

  let userId: string
  if (existing?.member_id || adminEmails(c.env).includes(identity.email)) {
    if (existing) {
      userId = existing.id
      await c.env.DB.prepare(
        'UPDATE users SET email = ?, display_name = ?, updated_at = ? WHERE id = ?',
      )
        .bind(identity.email, identity.name, now, userId)
        .run()
    } else {
      userId = crypto.randomUUID()
      await c.env.DB.prepare(
        'INSERT INTO users (id, google_sub, email, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
        .bind(userId, identity.sub, identity.email, identity.name, now, now)
        .run()
    }
  } else if (flow.invite_hash) {
    const r = await acceptInvitation(c.env.DB, {
      inviteHash: flow.invite_hash,
      identity,
      existingUserId: existing?.id ?? null,
      now,
    })
    if (r.kind !== 'ok') return failed(c, r.kind, flow.return_origin)
    userId = r.userId
  } else {
    return failed(c, 'not_invited', flow.return_origin)
  }

  if (flow.return_origin === appOrigin) {
    await startSession(c, userId)
    return c.redirect(`${appOrigin}/`)
  }

  // 仮公開へ：1回だけの合言葉を渡す
  const handoffCode = randomToken()
  await c.env.DB.prepare(
    `INSERT INTO login_handoffs (code_hash, user_id, target_origin, handoff_nonce_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      await hashToken(c.env.SESSION_PEPPER, handoffCode),
      userId,
      flow.return_origin,
      flow.handoff_nonce_hash,
      now + HANDOFF_TTL,
      now,
    )
    .run()
  return c.redirect(
    `${flow.return_origin}/api/auth/handoff?code=${encodeURIComponent(handoffCode)}`,
  )
})

auth.get('/handoff', async (c) => {
  const here = new URL(c.req.url).origin
  const code = c.req.query('code')
  const nonce = getCookie(c, HANDOFF_COOKIE, 'host')
  deleteCookie(c, HANDOFF_COOKIE, { prefix: 'host', path: '/', secure: true })
  if (!code) return failed(c, 'handoff', here)

  const now = nowSec()
  const row = await c.env.DB.prepare(
    `DELETE FROM login_handoffs WHERE code_hash = ? AND expires_at > ?
     RETURNING user_id, target_origin, handoff_nonce_hash`,
  )
    .bind(await hashToken(c.env.SESSION_PEPPER, code), now)
    .first<{ user_id: string; target_origin: string; handoff_nonce_hash: string }>()
  // 合言葉は控えが合わなくても消える（1回だけ）。
  // この URL で始めたログインで、この端末の控えと合うときだけ入れる（別の人の合言葉を踏まされても入らない）
  if (
    !row ||
    !nonce ||
    row.target_origin !== here ||
    row.handoff_nonce_hash !== (await hashToken(c.env.SESSION_PEPPER, nonce))
  ) {
    return failed(c, 'handoff', here)
  }
  await startSession(c, row.user_id)
  return c.redirect(`${here}/`)
})

auth.post('/logout', async (c) => {
  await endSession(c)
  return c.json({ ok: true })
})

auth.post('/logout-others', async (c) => {
  const user = await readSession(c)
  if (!user)
    return c.json({ error: { code: 'unauthorized', message: 'ログインしてください' } }, 401)
  await endOtherSessions(c, user.id)
  return c.json({ ok: true })
})
