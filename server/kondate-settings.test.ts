import { api, invite, join, setup, setupFamily } from './test/login'

/*
 * こんだての家族の設定（K-3。docs/plans/kondate-merge.md の 4.7・4.10・4.13）
 */

type View = {
  members: { id: string; name: string; kind: string; age: number | null }[]
  ngFoods: { id: string; name: string; severity: string }[]
  noNgFoodsConfirmed: boolean
  budget: string
  onboarded: boolean
  version: number
}

async function family() {
  const { env, db } = setup()
  const admin = await setupFamily(env)
  const familyId = (db.prepare('SELECT id FROM families').get() as { id: string }).id
  db.prepare(
    `INSERT INTO kondate_settings (family_id, enabled_at, version, created_at, updated_at)
     VALUES (?, 1, 1, 1, 1)`,
  ).run(familyId)
  const view = async (cookie = admin) =>
    (await (await api(env, cookie, '/kondate/household')).json()) as View
  const save = (cookie: string, body: Record<string, unknown>) =>
    api(env, cookie, '/kondate/household', 'PUT', body)
  return { env, db, admin, familyId, view, save }
}

const base = (v: View) => ({
  version: v.version,
  budget: v.budget,
  noNgFoodsConfirmed: v.noNgFoodsConfirmed,
  ngFoods: v.ngFoods,
  ages: {},
})

describe('こんだての設定', () => {
  it('家族一覧と同じ登録順で表示し、同じ秒に登録した子どもの年齢もIDごとに保存する', async () => {
    const f = await family()
    // 管理者より古い時刻で追加し、同じ秒の2人はID順と逆にする。
    const add = f.db.prepare(
      `INSERT INTO members (id, family_id, role, display_name, color, short_label, created_at, updated_at)
       VALUES (?, ?, 'child', ?, '#2a9d8f', 'こ', 2, 2)`,
    )
    add.run('kid-z', f.familyId, 'そら')
    add.run('kid-a', f.familyId, 'あお')
    const { members } = (await (await api(f.env, f.admin, '/family')).json()) as {
      members: { id: string }[]
    }
    const ids = members.map((m) => m.id)
    expect(ids.slice(0, 2)).toEqual(['kid-z', 'kid-a'])
    const v = await f.view()
    expect(v.members.map((m) => m.id)).toEqual(ids)
    const res = await f.save(f.admin, {
      ...base(v),
      noNgFoodsConfirmed: true,
      ages: { 'kid-a': 5, 'kid-z': 9 },
    })
    expect(res.status).toBe(200)
    const saved = (await res.json()) as View
    expect(saved.members.map((m) => m.id)).toEqual(ids)
    expect(saved.members.map((m) => m.age)).toEqual([9, 5, null])
  })

  it('家族はおうちの members から出し、子どもの年齢だけを書き、ID とほかの列は変えない', async () => {
    const f = await family()
    // 子どもはアカウントの無いプロフィール（おうちの「暮らし」で足す）
    f.db
      .prepare(
        `INSERT INTO members (id, family_id, role, display_name, color, short_label, created_at, updated_at)
         VALUES ('m-kid', ?, 'child', 'こども', '#2a9d8f', 'こ', 2, 2)`,
      )
      .run(f.familyId)
    const before = f.db.prepare('SELECT * FROM members ORDER BY id').all()
    const v = await f.view()
    const child = v.members.find((m) => m.kind === 'child')
    const adult = v.members.find((m) => m.kind === 'adult')
    expect(child && adult).toBeTruthy()
    const res = await f.save(f.admin, {
      ...base(v),
      noNgFoodsConfirmed: true,
      ages: { [child?.id ?? '']: 7, [adult?.id ?? '']: 10 },
    })
    expect(res.status).toBe(200)
    const after = (await res.json()) as View
    expect(after.members.find((m) => m.id === child?.id)?.age).toBe(7)
    // 大人の年齢は書かない
    expect(after.members.find((m) => m.id === adult?.id)?.age).toBeNull()
    const rows = f.db.prepare('SELECT * FROM members ORDER BY id').all() as Record<
      string,
      unknown
    >[]
    expect(rows.map((r) => r.id)).toEqual(before.map((r) => (r as { id: string }).id))
    expect(rows.map((r) => r.display_name)).toEqual(
      before.map((r) => (r as { display_name: string }).display_name),
    )
  })

  it('NG は項目ごとに足す・変える・消す。残る物の ID は変わらない', async () => {
    const f = await family()
    let v = await f.view()
    let res = await f.save(f.admin, {
      ...base(v),
      ngFoods: [
        { id: 'tmp-1', name: '卵', severity: 'dislike' },
        { id: 'tmp-2', name: 'えび', severity: 'allergy' },
      ],
    })
    v = (await res.json()) as View
    expect(v.ngFoods.map((n) => n.name)).toEqual(['卵', 'えび'])
    const egg = v.ngFoods[0]
    res = await f.save(f.admin, {
      ...base(v),
      ngFoods: [{ ...egg, severity: 'allergy' }],
    })
    v = (await res.json()) as View
    expect(v.ngFoods).toEqual([{ id: egg?.id, name: '卵', severity: 'allergy' }])
  })

  it('古い版からの保存は 409 で、何も変えない', async () => {
    const f = await family()
    const v = await f.view()
    expect(
      (
        await f.save(f.admin, {
          ...base(v),
          ngFoods: [{ id: 'a', name: '卵', severity: 'allergy' }],
        })
      ).status,
    ).toBe(200)
    // 同じ秒の、別の端末の古い画面から「NG なし」にしようとする
    const res = await f.save(f.admin, { ...base(v), noNgFoodsConfirmed: true })
    expect(res.status).toBe(409)
    expect((await f.view()).ngFoods.map((n) => n.name)).toEqual(['卵'])
  })

  it('NG も「なし」の確認も無い保存は断る', async () => {
    const f = await family()
    const v = await f.view()
    expect((await f.save(f.admin, base(v))).status).toBe(400)
  })

  it('初回設定の完了で、見本のレシピを1回だけ入れる。消した後に再び完了しても戻らない', async () => {
    const f = await family()
    let v = await f.view()
    expect((await (await api(f.env, f.admin, '/kondate/recipes')).json()) as unknown[]).toEqual([])
    v = (await (
      await f.save(f.admin, { ...base(v), noNgFoodsConfirmed: true, onboard: true })
    ).json()) as View
    expect(v.onboarded).toBe(true)
    const list = (await (await api(f.env, f.admin, '/kondate/recipes')).json()) as { id: string }[]
    expect(list.length).toBeGreaterThan(3)
    for (const r of list) await api(f.env, f.admin, `/kondate/recipes/${r.id}`, 'DELETE')
    v = await f.view()
    await f.save(f.admin, { ...base(v), onboard: true })
    expect(await (await api(f.env, f.admin, '/kondate/recipes')).json()).toEqual([])
  })

  it('子どもは設定を変えられない', async () => {
    const f = await family()
    const kid = (await join(f.env, await invite(f.env, f.admin))).cookie
    f.db.prepare("UPDATE members SET role = 'child' WHERE role = 'adult'").run()
    const v = await f.view(kid)
    expect((await f.save(kid, { ...base(v), noNgFoodsConfirmed: true })).status).toBe(403)
  })
})
