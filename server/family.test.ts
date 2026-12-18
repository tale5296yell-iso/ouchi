import { ADMIN, api, invite, join, login, SPOUSE, setup, setupFamily } from './test/login'

/* 家族・プロフィール・招待（server/family/routes.ts・server/auth/routes.ts の join） */

async function adminWithFamily() {
  const s = setup()
  return { ...s, admin: await setupFamily(s.env) }
}

describe('プロフィール', () => {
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

describe('家族のアイコン', () => {
  const child = { role: 'child', displayName: 'たろう', color: '#e9a03b', shortLabel: 'た' }

  async function familyIcons() {
    const { env, admin, db } = await adminWithFamily()
    const add = (avatarKey?: unknown) =>
      api(env, admin, '/family/members', 'POST', { ...child, avatarKey })
    const edit = (id: string, avatarKey?: unknown) =>
      api(env, admin, `/family/members/${id}`, 'PATCH', { ...child, avatarKey })
    const list = async () => {
      const result = (await (await api(env, admin, '/family')).json()) as {
        members: { id: string; avatarKey: string | null }[]
      }
      return result.members
    }
    return { db, add, edit, list }
  }

  it('追加、変更、同じアイコンの再保存ができ、省略は維持、null は1文字に戻す', async () => {
    const { add, edit, list } = await familyIcons()
    const created = await add('cat')
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    const current = async () => (await list()).find((m) => m.id === id)?.avatarKey
    expect(await current()).toBe('cat')
    expect((await edit(id, 'bear')).status).toBe(200)
    expect((await edit(id, 'bear')).status).toBe(200)
    expect((await edit(id)).status).toBe(200)
    expect(await current()).toBe('bear')
    expect((await add('bear')).status).toBe(409)
    expect((await edit(id, null)).status).toBe(200)
    expect(await current()).toBeNull()
    expect((await add('bear')).status).toBe(201)
  })

  it('一覧にないキーと文字列以外は保存しない', async () => {
    const { add, edit, list } = await familyIcons()
    const [{ id }] = await list()
    for (const key of ['unknown', '', 42, ['cat']]) {
      expect((await add(key)).status).toBe(400)
      expect((await edit(id, key)).status).toBe(400)
    }
    expect(await list()).toMatchObject([{ avatarKey: null }])
  })

  it('同時に同じアイコンで追加・更新しても片方しか保存されない', async () => {
    const { add, edit, list } = await familyIcons()
    const created = await Promise.all([add('cute-1'), add('cute-1')])
    expect(created.map((r) => r.status).sort()).toEqual([201, 409])
    const pair = await list()
    expect(pair).toHaveLength(2)
    const updated = await Promise.all(pair.map((m) => edit(m.id, 'cool-8')))
    expect(updated.map((r) => r.status).sort()).toEqual([200, 409])
    expect(await updated.find((r) => r.status === 409)?.json()).toMatchObject({
      error: { code: 'avatar_taken' },
    })
    const saved = await list()
    expect(saved.filter((m) => m.avatarKey === 'cool-8')).toHaveLength(1)
    const i = updated.findIndex((r) => r.status === 409)
    expect(saved).toContainEqual(expect.objectContaining(pair[i]))
  })

  it('別の家族や削除済みの人が使ったアイコンは選べる', async () => {
    const { db, add } = await familyIcons()
    db.prepare("INSERT INTO families VALUES ('f2', 'よその家', 'Asia/Tokyo', 0, 0)").run()
    db.prepare(
      "INSERT INTO members (id, family_id, role, display_name, color, short_label, avatar_key, created_at, updated_at) VALUES ('m9', 'f2', 'adult', 'よそ', '#4caf50', 'よ', 'cat', 0, 0)",
    ).run()
    const r = await add('cat')
    expect(r.status).toBe(201)
    const { id } = (await r.json()) as { id: string }
    db.prepare('UPDATE members SET deleted_at = 1 WHERE id = ?').run(id)
    expect((await add('cat')).status).toBe(201)
  })
})

describe('招待', () => {
  it('招待のリンクで、自分の ID とパスワードを決めて家族に入れる', async () => {
    const { env, admin } = await adminWithFamily()
    const token = await invite(env, admin)
    expect(await (await api(env, '', `/auth/invite?token=${token}`)).json()).toEqual({
      familyName: 'いその家',
    })
    const { res, cookie } = await join(env, token)
    expect(res.status).toBe(201)
    const me = (await (await api(env, cookie, '/me')).json()) as Record<string, unknown>
    expect(me).toMatchObject({
      isAdmin: false,
      member: {
        role: 'adult',
        displayName: 'はな',
        color: '#e0607e',
        family: { name: 'いその家' },
      },
    })
    // その後は ID とパスワードで入れる
    expect((await login(env, 'hana', SPOUSE.password)).res.status).toBe(200)
  })

  it('同じ招待は1回だけ使える', async () => {
    const { env, admin, db } = await adminWithFamily()
    const token = await invite(env, admin)
    expect((await join(env, token)).res.status).toBe(201)
    const second = await join(env, token, { ...SPOUSE, loginId: 'someone' })
    expect(second.res.status).toBe(410)
    expect(db.prepare("SELECT count(*) AS n FROM users WHERE login_id = 'someone'").get()).toEqual({
      n: 0,
    })
  })

  it('使われている ID では入れず、招待も残る', async () => {
    const { env, admin, db } = await adminWithFamily()
    const token = await invite(env, admin)
    const { res } = await join(env, token, { ...SPOUSE, loginId: ADMIN.loginId })
    expect(res.status).toBe(409)
    expect(db.prepare('SELECT status FROM invitations').get()).toEqual({ status: 'open' })
  })

  it('取り消した招待・期限の切れた招待では入れない', async () => {
    const { env, admin, db } = await adminWithFamily()
    const t1 = await invite(env, admin)
    const list = (await (await api(env, admin, '/family/invitations')).json()) as {
      invitations: { id: string }[]
    }
    expect(
      (await api(env, admin, `/family/invitations/${list.invitations[0]?.id}`, 'DELETE')).status,
    ).toBe(200)
    expect((await join(env, t1)).res.status).toBe(410)

    const t2 = await invite(env, admin)
    db.prepare("UPDATE invitations SET expires_at = 1 WHERE status = 'open'").run()
    expect((await join(env, t2)).res.status).toBe(410)
    expect((await api(env, '', `/auth/invite?token=${t2}`)).status).toBe(404)
  })

  it('先に作ったプロフィールに結び付けられる', async () => {
    const { env, admin } = await adminWithFamily()
    const add = await api(env, admin, '/family/members', 'POST', {
      displayName: 'はなこ',
      color: '#2a9d8f',
      shortLabel: 'は',
      role: 'adult',
    })
    const { id } = (await add.json()) as { id: string }
    const token = await invite(env, admin, { memberId: id })
    const { cookie } = await join(env, token)
    const me = (await (await api(env, cookie, '/me')).json()) as { member: Record<string, unknown> }
    expect(me.member).toMatchObject({ id, displayName: 'はな' })
  })
})

describe('権限', () => {
  async function familyOfTwo() {
    const s = await adminWithFamily()
    const token = await invite(s.env, s.admin)
    const { cookie } = await join(s.env, token)
    return { ...s, spouse: cookie }
  }

  it('管理者でない大人は、招待もプロフィールの追加もできない', async () => {
    const { env, spouse } = await familyOfTwo()
    expect((await api(env, spouse, '/family/invitations', 'POST', { role: 'adult' })).status).toBe(
      403,
    )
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
      members: { id: string }[]
    }
    const [isoId, hanaId] = fam.members.map((m) => m.id)
    const edit = { displayName: 'はなちゃん', color: '#7a5cc4', shortLabel: 'は', avatarKey: 'cat' }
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
})

it('家族はプロフィールの登録順。同じ秒の追加でも名前・ID・編集順に左右されない', async () => {
  const { env, admin, db } = await adminWithFamily()
  const insert =
    db.prepare(`INSERT INTO members (id, family_id, role, display_name, color, short_label, created_at, updated_at)
      SELECT ?, family_id, 'child', ?, '#e9a03b', 'こ', created_at+1, created_at+? FROM members WHERE role='admin'`)
  insert.run('z', 'ゆう', 5)
  insert.run('a', 'あお', 2)
  const res = await api(env, admin, '/family')
  const { members } = (await res.json()) as { members: { displayName: string }[] }
  expect(members.map((m) => m.displayName)).toEqual(['いそ', 'ゆう', 'あお'])
})
