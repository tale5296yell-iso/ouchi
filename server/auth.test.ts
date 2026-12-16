import { hashPassword, verifyPassword } from './auth/password'
import { ADMIN, api, join, login, setup, setupFamily } from './test/login'

/* ID とパスワードのログイン（server/auth/routes.ts） */

describe('パスワードの保存', () => {
  it('同じパスワードでも毎回ちがう形になり、照らせる', async () => {
    const a = await hashPassword('secret-pass')
    const b = await hashPassword('secret-pass')
    expect(a).not.toBe(b)
    expect(a.startsWith('pbkdf2$20000$')).toBe(true)
    expect(await verifyPassword('secret-pass', a)).toBe(true)
    expect(await verifyPassword('secret-pasS', a)).toBe(false)
    expect(await verifyPassword('x', null)).toBe(false)
  })
})

describe('最初の家族を作る', () => {
  it('家族が無いときだけ作れ、作るとそのままログインした状態になる', async () => {
    const { env, db } = setup()
    expect(await (await api(env, '', '/auth/status')).json()).toEqual({ setupNeeded: true })
    const admin = await setupFamily(env)
    expect(admin).toMatch(/^__Host-ouchi_session=/)
    expect(await (await api(env, '', '/auth/status')).json()).toEqual({ setupNeeded: false })

    const me = await (await api(env, admin, '/me')).json()
    expect(me).toMatchObject({
      user: { loginId: 'iso', displayName: 'いそ' },
      isAdmin: true,
      member: { role: 'admin', family: { name: 'いその家' } },
    })
    // パスワードはハッシュだけ
    const row = db.prepare('SELECT password_hash FROM users').get() as { password_hash: string }
    expect(row.password_hash).not.toContain(ADMIN.password)

    // 2回目は作れない（だれかが URL を見つけても、家族を作り直せない）
    const again = await api(env, '', '/auth/setup', 'POST', {
      ...ADMIN,
      loginId: 'other',
      familyName: 'よその家',
    })
    expect(again.status).toBe(409)
    expect(db.prepare('SELECT count(*) AS n FROM users').get()).toEqual({ n: 1 })
  })

  it('ID・パスワード・名前の決まりに合わなければ断る', async () => {
    const { env } = setup()
    for (const patch of [{ loginId: 'a' }, { password: 'short' }, { color: '#000000' }]) {
      const res = await api(env, '', '/auth/setup', 'POST', { ...ADMIN, ...patch, familyName: 'x' })
      expect(res.status).toBe(400)
    }
  })
})

describe('ログイン', () => {
  it('正しい ID とパスワードで入れ、Cookie は HttpOnly・Secure・SameSite=Lax', async () => {
    const { env } = setup()
    await setupFamily(env)
    const { res, cookie } = await login(env, 'ISO', ADMIN.password)
    expect(res.status).toBe(200)
    const set = res.headers.getSetCookie().join()
    expect(set).toMatch(/HttpOnly/)
    expect(set).toMatch(/Secure/)
    expect(set).toMatch(/SameSite=Lax/)
    expect((await api(env, cookie, '/me')).status).toBe(200)
  })

  it('パスワードが違う・ID が無いときは、同じ文で断る', async () => {
    const { env } = setup()
    await setupFamily(env)
    const a = await login(env, 'iso', 'wrong-password')
    const b = await login(env, 'nobody', 'wrong-password')
    expect(a.res.status).toBe(401)
    expect(b.res.status).toBe(401)
    expect(await a.res.json()).toEqual(await b.res.json())
    expect(a.cookie).toBe('')
  })

  it('同じ ID で 10 回失敗すると、正しいパスワードでもしばらく入れない', async () => {
    const { env } = setup()
    await setupFamily(env)
    for (let i = 0; i < 10; i++) await login(env, 'iso', 'wrong-password')
    expect((await login(env, 'iso', ADMIN.password)).res.status).toBe(429)
  })

  it('ログアウトすると、その Cookie ではもう読めない', async () => {
    const { env } = setup()
    const admin = await setupFamily(env)
    expect((await api(env, admin, '/auth/logout', 'POST')).status).toBe(200)
    expect((await api(env, admin, '/me')).status).toBe(401)
  })

  it('ログインしていなければ /api/me は 401', async () => {
    const { env } = setup()
    expect((await api(env, '', '/me')).status).toBe(401)
  })

  it('ほかのサイトからのログアウトの書き込みは断る', async () => {
    const { env } = setup()
    const admin = await setupFamily(env)
    const { app } = await import('./index')
    const res = await app.request(
      'https://ouchi.kondate-home.workers.dev/api/auth/logout',
      {
        method: 'POST',
        headers: {
          cookie: admin,
          origin: 'https://evil.example.com',
          'content-type': 'application/x-www-form-urlencoded',
        },
      },
      env,
    )
    expect(res.status).toBe(403)
  })

  it('招待の合言葉が無ければ、家族に入れない', async () => {
    const { env } = setup()
    await setupFamily(env)
    const { res } = await join(env, 'no-such-token')
    expect(res.status).toBe(410)
  })
})
