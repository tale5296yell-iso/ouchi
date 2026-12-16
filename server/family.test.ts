import { app } from './index'
import { APP, cookiesOf, loginOnApp, PREVIEW, setup, type TestEnv } from './test/login'

/*
 * 家族・プロフィール・招待（server/family/routes.ts・server/family/invite.ts）
 */
const ADMIN = { sub: 'sub-admin', email: 'admin@example.com', name: 'いそ' }
const SPOUSE = { sub: 'sub-spouse', email: 'spouse@example.com', name: 'はな' }

async function sessionCookie(env: TestEnv, who: typeof ADMIN, query = '') {
  const res = await loginOnApp(env, who, query)
  const token = cookiesOf(res)['__Host-ouchi_session']
  return { res, cookie: token ? `__Host-ouchi_session=${token}` : '' }
}

function api(env: TestEnv, cookie: string, path: string, method = 'GET', body?: unknown) {
  return app.request(
    `${APP}/api${path}`,
    {
      method,
      headers: { cookie, origin: APP, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  )
}

const FAMILY = { name: 'いその家', displayName: 'いそ', color: '#3a7bd5', shortLabel: 'い' }

async function adminWithFamily() {
  const s = setup()
  const { cookie } = await sessionCookie(s.env, ADMIN)
  expect((await api(s.env, cookie, '/family', 'POST', FAMILY)).status).toBe(201)
  return { ...s, admin: cookie }
}

async function invite(env: TestEnv, admin: string, body: Record<string, unknown>) {
  const res = await api(env, admin, '/family/invitations', 'POST', { role: 'adult', ...body })
  expect(res.status).toBe(201)
  const { url } = (await res.json()) as { url: string }
  return new URL(url).searchParams.get('invite') ?? ''
}

describe('家族を作る', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('管理者のメールの人が作り、管理者のプロフィールになる', async () => {
    const { env, admin } = await adminWithFamily()
    const me = await (await api(env, admin, '/me')).json()
    expect(me).toMatchObject({
      isAdmin: true,
      member: {
        role: 'admin',
        displayName: 'いそ',
        shortLabel: 'い',
        family: { name: 'いその家' },
      },
    })
    // 2つ目は作れない
    expect((await api(env, admin, '/family', 'POST', FAMILY)).status).toBe(409)
  })

  it('決まった色・1文字でなければ断る', async () => {
    const { env } = setup()
    const { cookie } = await sessionCookie(env, ADMIN)
    for (const patch of [{ color: '#000000' }, { shortLabel: 'いそ' }, { name: '' }]) {
      expect((await api(env, cookie, '/family', 'POST', { ...FAMILY, ...patch })).status).toBe(400)
    }
  })

  it('子どものプロフィールを足せ、家族の一覧に出る', async () => {
    const { env, admin } = await adminWithFamily()
    const add = await api(env, admin, '/family/members', 'POST', {
      displayName: 'たろう',
      color: '#e9a03b',
      shortLabel: 'た',
      role: 'child',
    })
    expect(add.status).toBe(201)
    const list = (await (await api(env, admin, '/family')).json()) as {
      members: { displayName: string; hasAccount: boolean }[]
    }
    expect(list.members.map((m) => [m.displayName, m.hasAccount])).toEqual([
      ['いそ', true],
      ['たろう', false],
    ])
  })
})

describe('招待', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('宛先のメールの人は、招待のリンクから家族に入れる', async () => {
    const { env, admin } = await adminWithFamily()
    const token = await invite(env, admin, { email: 'Spouse@Example.com' })
    const { res, cookie } = await sessionCookie(env, SPOUSE, `?invite=${token}`)
    expect(res.headers.get('location')).toBe(`${APP}/`)
    const me = (await (await api(env, cookie, '/me')).json()) as { member: Record<string, unknown> }
    expect(me).toMatchObject({
      isAdmin: false,
      member: {
        role: 'adult',
        displayName: 'はな',
        shortLabel: 'は',
        family: { name: 'いその家' },
      },
    })
    // 色は家族でまだ使っていない色
    expect(me.member.color).not.toBe(FAMILY.color)
  })

  it('宛先と違うアカウントでは入れず、招待も残る（何も見えない）', async () => {
    const { env, admin, db } = await adminWithFamily()
    const token = await invite(env, admin, { email: 'spouse@example.com' })
    const other = { sub: 'sub-other', email: 'other@example.com', name: 'だれか' }
    const { res, cookie } = await sessionCookie(env, other, `?invite=${token}`)
    expect(res.headers.get('location')).toBe(`${APP}/?login_error=invite_mismatch`)
    expect(cookie).toBe('')
    expect(db.prepare('SELECT status FROM invitations').get()).toEqual({ status: 'open' })
    expect(
      db.prepare("SELECT count(*) AS n FROM users WHERE google_sub = 'sub-other'").get(),
    ).toEqual({ n: 0 })
  })

  it('同じ招待は1回だけ使える', async () => {
    const { env, admin } = await adminWithFamily()
    const token = await invite(env, admin, { email: 'spouse@example.com' })
    await sessionCookie(env, SPOUSE, `?invite=${token}`)
    // 同じ人がもう一度：すでに家族なのでふつうに入れる
    const again = await sessionCookie(env, SPOUSE, `?invite=${token}`)
    expect(again.res.headers.get('location')).toBe(`${APP}/`)
    // 別の人（宛先が同じでも別の Google アカウント）は、使用済みなので入れない
    const twin = { ...SPOUSE, sub: 'sub-twin' }
    const r = await sessionCookie(env, twin, `?invite=${token}`)
    expect(r.res.headers.get('location')).toBe(`${APP}/?login_error=invite_invalid`)
  })

  it('取り消した招待・期限の切れた招待では入れない', async () => {
    const { env, admin, db } = await adminWithFamily()
    const t1 = await invite(env, admin, { email: 'spouse@example.com' })
    const list = (await (await api(env, admin, '/family/invitations')).json()) as {
      invitations: { id: string }[]
    }
    expect(
      (await api(env, admin, `/family/invitations/${list.invitations[0].id}`, 'DELETE')).status,
    ).toBe(200)
    expect((await sessionCookie(env, SPOUSE, `?invite=${t1}`)).res.headers.get('location')).toBe(
      `${APP}/?login_error=invite_invalid`,
    )

    const t2 = await invite(env, admin, { email: 'spouse@example.com' })
    db.prepare("UPDATE invitations SET expires_at = 1 WHERE status = 'open'").run()
    expect((await sessionCookie(env, SPOUSE, `?invite=${t2}`)).res.headers.get('location')).toBe(
      `${APP}/?login_error=invite_invalid`,
    )
  })

  it('先に作ったプロフィールに結び付けられる', async () => {
    const { env, admin } = await adminWithFamily()
    const add = await api(env, admin, '/family/members', 'POST', {
      displayName: 'はなこ',
      color: '#e0607e',
      shortLabel: 'は',
      role: 'adult',
    })
    const { id } = (await add.json()) as { id: string }
    const token = await invite(env, admin, { email: 'spouse@example.com', memberId: id })
    const { cookie } = await sessionCookie(env, SPOUSE, `?invite=${token}`)
    const me = (await (await api(env, cookie, '/me')).json()) as { member: Record<string, unknown> }
    expect(me.member).toMatchObject({ id, displayName: 'はなこ', color: '#e0607e' })
  })

  it('仮公開の URL の招待のリンクでも入れる', async () => {
    const { env, admin } = await adminWithFamily()
    const token = await invite(env, admin, { email: 'spouse@example.com' })
    const p1 = await app.request(`${PREVIEW}/api/auth/login?invite=${token}`, {}, env)
    const toApp = new URL(p1.headers.get('location') ?? '')
    expect(toApp.searchParams.get('invite')).toBe(token)
  })
})

describe('権限', () => {
  afterEach(() => vi.unstubAllGlobals())

  async function familyOfTwo() {
    const s = await adminWithFamily()
    const token = await invite(s.env, s.admin, { email: 'spouse@example.com' })
    const { cookie } = await sessionCookie(s.env, SPOUSE, `?invite=${token}`)
    return { ...s, spouse: cookie }
  }

  it('管理者でない大人は、招待もプロフィールの追加もできない', async () => {
    const { env, spouse } = await familyOfTwo()
    expect(
      (
        await api(env, spouse, '/family/invitations', 'POST', {
          email: 'x@example.com',
          role: 'adult',
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await api(env, spouse, '/family/members', 'POST', {
          displayName: 'x',
          color: '#4caf50',
          shortLabel: 'x',
          role: 'child',
        })
      ).status,
    ).toBe(403)
  })

  it('自分のプロフィールは直せ、ほかの人のは直せない', async () => {
    const { env, spouse, admin } = await familyOfTwo()
    const fam = (await (await api(env, admin, '/family')).json()) as {
      members: { id: string; displayName: string }[]
    }
    const [isoId, hanaId] = fam.members.map((m) => m.id)
    const edit = { displayName: 'はなちゃん', color: '#7a5cc4', shortLabel: 'は' }
    expect((await api(env, spouse, `/family/members/${hanaId}`, 'PATCH', edit)).status).toBe(200)
    expect((await api(env, spouse, `/family/members/${isoId}`, 'PATCH', edit)).status).toBe(403)
  })

  it('別の家族のプロフィールは 404', async () => {
    const { env, admin, db } = await adminWithFamily()
    db.prepare("INSERT INTO families VALUES ('f2', 'よその家', 'Asia/Tokyo', 0, 0)").run()
    db.prepare(
      "INSERT INTO members (id, family_id, role, display_name, color, short_label, created_at, updated_at) VALUES ('m9', 'f2', 'adult', 'よそ', '#4caf50', 'よ', 0, 0)",
    ).run()
    const edit = { displayName: 'x', color: '#4caf50', shortLabel: 'x' }
    expect((await api(env, admin, '/family/members/m9', 'PATCH', edit)).status).toBe(404)
  })

  it('家族に入っていない人は、家族の API を使えない', async () => {
    const { env } = setup()
    const { cookie } = await sessionCookie(env, ADMIN)
    expect((await api(env, cookie, '/family')).status).toBe(403)
  })
})
