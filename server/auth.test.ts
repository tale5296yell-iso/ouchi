import { app } from './index'
import {
  APP,
  cookieHeader,
  cookiesOf,
  googleReturns,
  loginOnApp,
  PREVIEW,
  setup,
  type TestEnv,
} from './test/login'

/*
 * ログインの流れ（server/auth/routes.ts）。Google のトークンの窓口は fetch の差し替えで模す。
 */
describe('ログイン', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('Google へは openid・email・profile だけを求め、PKCE と state を付ける', async () => {
    const { env } = setup()
    const res = await app.request(`${APP}/api/auth/login`, {}, env)
    const url = new URL(res.headers.get('location') ?? '')
    expect(url.searchParams.get('scope')).toBe('openid email profile')
    expect(url.searchParams.get('redirect_uri')).toBe(`${APP}/api/auth/callback`)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('state')).toBeTruthy()
    expect(res.headers.getSetCookie().join()).toMatch(/__Host-ouchi_oauth=.*HttpOnly.*Secure/)
  })

  it('管理者のメールなら入れ、セッションの Cookie で /api/me が読める', async () => {
    const { env, db } = setup()
    const cb = await loginOnApp(env)
    expect(cb.status).toBe(302)
    expect(cb.headers.get('location')).toBe(`${APP}/`)
    const set = cb.headers.getSetCookie().find((s) => s.startsWith('__Host-ouchi_session='))
    expect(set).toMatch(/HttpOnly/)
    expect(set).toMatch(/Secure/)
    expect(set).toMatch(/SameSite=Lax/)
    expect(set).toMatch(/Path=\//)

    // DB にはハッシュだけ
    const token = cookiesOf(cb)['__Host-ouchi_session']
    const row = db.prepare('SELECT id_hash FROM sessions').get() as { id_hash: string }
    expect(row.id_hash).not.toBe(token)

    const me = await app.request(
      `${APP}/api/me`,
      { headers: { cookie: `__Host-ouchi_session=${token}` } },
      env,
    )
    expect(me.status).toBe(200)
    expect(await me.json()).toMatchObject({
      user: { email: 'admin@example.com', displayName: 'いそ' },
      isAdmin: true,
      member: null,
    })
  })

  it('招待されていない人は入れず、記録も残さない', async () => {
    const { env, db } = setup()
    const cb = await loginOnApp(env, { email: 'other@example.com', sub: 'other' })
    expect(cb.headers.get('location')).toBe(`${APP}/?login_error=not_invited`)
    expect(cb.headers.getSetCookie().some((s) => s.startsWith('__Host-ouchi_session='))).toBe(false)
    expect(db.prepare('SELECT count(*) AS n FROM users').get()).toEqual({ n: 0 })
  })

  it('メールが確かめられていない・宛先が違う・nonce が違う id_token は断る', async () => {
    for (const claims of [{ email_verified: false }, { aud: 'other' }, { nonce: 'x' }]) {
      const { env } = setup()
      const cb = await loginOnApp(env, claims)
      expect(cb.headers.get('location')).toBe(`${APP}/?login_error=google`)
    }
  })

  it('Cookie の state と合わない戻りは断る（別の人のログインを踏まされない）', async () => {
    const { env } = setup()
    const start = await app.request(`${APP}/api/auth/login`, {}, env)
    const cb = await app.request(googleReturns(start.headers.get('location') ?? ''), {}, env)
    expect(cb.headers.get('location')).toBe(`${APP}/?login_error=state`)
  })

  it('同じ state は2回使えない', async () => {
    const { env } = setup()
    const start = await app.request(`${APP}/api/auth/login`, {}, env)
    const url = googleReturns(start.headers.get('location') ?? '')
    const init = { headers: { cookie: cookieHeader(cookiesOf(start)) } }
    expect((await app.request(url, init, env)).headers.get('location')).toBe(`${APP}/`)
    expect((await app.request(url, init, env)).headers.get('location')).toBe(
      `${APP}/?login_error=state`,
    )
  })

  it('ログアウトすると、その Cookie ではもう読めない', async () => {
    const { env } = setup()
    const token = cookiesOf(await loginOnApp(env))['__Host-ouchi_session']
    const cookie = `__Host-ouchi_session=${token}`
    const out = await app.request(
      `${APP}/api/auth/logout`,
      { method: 'POST', headers: { cookie, origin: APP } },
      env,
    )
    expect(out.status).toBe(200)
    const me = await app.request(`${APP}/api/me`, { headers: { cookie } }, env)
    expect(me.status).toBe(401)
  })

  it('ログインしていなければ /api/me は 401', async () => {
    const { env } = setup()
    expect((await app.request(`${APP}/api/me`, {}, env)).status).toBe(401)
  })
})

describe('仮公開の URL でのログイン', () => {
  afterEach(() => vi.unstubAllGlobals())

  async function previewFlow(env: TestEnv) {
    // 1. 仮公開で始める → 本番の URL へ
    const p1 = await app.request(`${PREVIEW}/api/auth/login`, {}, env)
    const toApp = p1.headers.get('location') ?? ''
    expect(toApp.startsWith(`${APP}/api/auth/login?`)).toBe(true)
    // 2. 本番の URL → Google
    const a1 = await app.request(toApp, {}, env)
    // 3. Google から本番の URL に戻る → 仮公開の handoff へ
    const cb = await app.request(
      googleReturns(a1.headers.get('location') ?? ''),
      { headers: { cookie: cookieHeader(cookiesOf(a1)) } },
      env,
    )
    return { previewCookies: cookiesOf(p1), handoff: cb.headers.get('location') ?? '' }
  }

  it('本番の URL を経由して、仮公開の URL にセッションができる', async () => {
    const { env } = setup()
    const { previewCookies, handoff } = await previewFlow(env)
    expect(handoff.startsWith(`${PREVIEW}/api/auth/handoff?code=`)).toBe(true)
    const done = await app.request(
      handoff,
      { headers: { cookie: cookieHeader(previewCookies) } },
      env,
    )
    expect(done.headers.get('location')).toBe(`${PREVIEW}/`)
    const token = cookiesOf(done)['__Host-ouchi_session']
    expect(token).toBeTruthy()
    const me = await app.request(
      `${PREVIEW}/api/me`,
      { headers: { cookie: `__Host-ouchi_session=${token}` } },
      env,
    )
    expect(me.status).toBe(200)
  })

  it('合言葉は、始めた端末の控えが無いと使えず、2回も使えない', async () => {
    const { env } = setup()
    const { previewCookies, handoff } = await previewFlow(env)
    // 控えの Cookie が無い（別の端末で踏まされた）
    expect((await app.request(handoff, {}, env)).headers.get('location')).toBe(
      `${PREVIEW}/?login_error=handoff`,
    )
    // 上で消えたので、控えがあっても、もう使えない
    const again = await app.request(
      handoff,
      { headers: { cookie: cookieHeader(previewCookies) } },
      env,
    )
    expect(again.headers.get('location')).toBe(`${PREVIEW}/?login_error=handoff`)
  })

  it('知らない URL には戻さない', async () => {
    const { env } = setup()
    const bad = await app.request(
      `${APP}/api/auth/login?return_origin=${encodeURIComponent('https://evil.example.com')}&handoff=x`,
      {},
      env,
    )
    expect(bad.status).toBe(400)
    const other = await app.request(
      'https://pr-1-other.kondate-home.workers.dev/api/auth/login',
      {},
      env,
    )
    expect(other.status).toBe(400)
  })
})
