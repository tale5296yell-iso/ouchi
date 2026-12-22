import type { ShoppingRow } from './kondate/shopping'
import { api, invite, join, setup, setupFamily } from './test/login'

/*
 * 買い物の同期（K-3。docs/plans/kondate-merge.md の 4.7・4.8・4.13）
 */

async function family() {
  const { env, db } = setup()
  const admin = await setupFamily(env)
  const spouse = (await join(env, await invite(env, admin))).cookie
  const familyId = (db.prepare('SELECT id FROM families').get() as { id: string }).id
  db.prepare(
    `INSERT INTO kondate_settings (family_id, enabled_at, version, created_at, updated_at)
     VALUES (?, 1, 1, 1, 1)`,
  ).run(familyId)
  const memberOf = (loginId: string) =>
    (
      db
        .prepare('SELECT m.id FROM members m JOIN users u ON u.id = m.user_id WHERE u.login_id = ?')
        .get(loginId) as { id: string }
    ).id
  const adminScope = { memberId: memberOf('iso'), familyId }
  const spouseScope = { memberId: memberOf('hana'), familyId }
  let n = 0
  const op = (
    scope: { memberId: string; familyId: string },
    kind: string,
    itemId: string,
    payload: Record<string, unknown>,
    createdAt: number,
  ) => ({ opId: `op-${++n}`, itemId, kind, payload, createdAt, scope })
  const push = async (cookie: string, ops: unknown[]) =>
    (await (await api(env, cookie, '/kondate/shopping/ops', 'POST', { ops })).json()) as {
      acceptedOpIds: string[]
      rejectedOpIds: string[]
      items: ShoppingRow[]
    }
  const pull = async (cookie: string, since = 0) =>
    (await (await api(env, cookie, `/kondate/shopping/changes?since=${since}`)).json()) as {
      items: ShoppingRow[]
      cursor: number
    }
  return { env, db, admin, spouse, familyId, adminScope, spouseScope, op, push, pull }
}

const milk = {
  list: 'buy',
  name: '牛乳',
  quantity: 1,
  unit: '本',
  section: 'dairy',
  forRecipes: [],
}

describe('買い物の同期', () => {
  it('11分類は家族で同期し、旧版では見える分類に寄せ、数量変更で売り場を失わない', async () => {
    const f = await family()
    const time = 1_700_000_000_000
    const push = await api(f.env, f.admin, '/kondate/shopping/ops?aisles=11', 'POST', {
      ops: [
        f.op(f.adminScope, 'add', 'a', { ...milk, section: 'drinks' }, time),
        f.op(f.adminScope, 'add', 'next|w|b', { ...milk, list: 'next', section: 'chilled' }, time),
      ],
    })
    expect(push.status).toBe(200)
    expect((await f.pull(f.spouse)).items.map((i) => i.section).sort()).toEqual(['dairy', 'pantry'])
    const old = await f.push(f.spouse, [
      f.op(f.spouseScope, 'update', 'a', { quantity: 3, section: 'pantry' }, time + 1),
    ])
    expect(old.items[0]).toMatchObject({ quantity: 3, section: 'pantry' })
    const res = await api(f.env, f.spouse, '/kondate/shopping/changes?since=0&aisles=11')
    const { items } = (await res.json()) as { items: ShoppingRow[] }
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'a', quantity: 3, section: 'drinks' }),
        expect.objectContaining({ id: 'next|w|b', section: 'chilled' }),
      ]),
    )
  })

  it('旧版の送信待ちを新版が送ったときも、旧版で削除を取り消したときも、選んだ売り場を保つ', async () => {
    const f = await family()
    const time = 1_700_000_000_000
    const post = async (ops: unknown[]) => {
      const res = await api(f.env, f.admin, '/kondate/shopping/ops?aisles=11', 'POST', { ops })
      expect(res.status).toBe(200)
      return ((await res.json()) as { items: ShoppingRow[] }).items[0]
    }
    await post([f.op(f.adminScope, 'add', 'a', { ...milk, section: 'drinks' }, time)])
    const saved = { ...milk, quantity: 2, section: 'pantry' }
    const sent = await post([f.op(f.adminScope, 'update', 'a', saved, time + 1)])
    expect(sent).toMatchObject({ section: 'drinks', quantity: 2 })
    await f.push(f.spouse, [
      f.op(f.spouseScope, 'delete', 'a', {}, time + 2),
      f.op(f.spouseScope, 'add', 'a', saved, time + 3),
    ])
    const res = await api(f.env, f.admin, '/kondate/shopping/changes?since=0&aisles=11')
    const { items } = (await res.json()) as { items: ShoppingRow[] }
    expect(items[0]).toMatchObject({ section: 'drinks', quantity: 2, deletedAt: null })
    const changed = await post([f.op(f.adminScope, 'update', 'a', { section: 'snacks' }, time + 4)])
    expect(changed.section).toBe('snacks')
  })

  it('旧版で毎週入れるを切り替えると、登録のIDが変わっても直近の売り場を引き継ぐ', async () => {
    const f = await family()
    const time = 1_700_000_000_000
    const registration = { ...milk, list: 'next', manual: true }
    const once = 'next|m|milk'
    const weekly = 'next|w|milk'
    await f.push(f.admin, [
      f.op(f.adminScope, 'add', once, { ...registration, section: 'drinks' }, time),
    ])
    async function move(from: string, to: string, t: number) {
      await f.push(f.spouse, [
        f.op(f.spouseScope, 'add', to, { ...registration, section: 'pantry' }, t),
        f.op(f.spouseScope, 'delete', from, {}, t),
      ])
      const res = await api(f.env, f.admin, '/kondate/shopping/changes?since=0&aisles=11')
      const { items } = (await res.json()) as { items: ShoppingRow[] }
      return items.find((i) => i.id === to)
    }
    expect(await move(once, weekly, time + 1)).toMatchObject({ section: 'drinks', deletedAt: null })
    await f.push(f.admin, [f.op(f.adminScope, 'update', weekly, { section: 'snacks' }, time + 2)])
    expect(await move(weekly, once, time + 3)).toMatchObject({ section: 'snacks', deletedAt: null })
  })

  it('家族の売り場変更を未受信の旧端末で数量を変えても、11分類の選択が優先される', async () => {
    const f = await family()
    const t = 1_700_000_000_000
    const ids = ['buy-a', 'next|m|a']
    const old = ids.map((_id, i) => ({ ...milk, list: i ? 'next' : 'buy', manual: true }))
    await f.push(
      f.admin,
      ids.map((id, i) => f.op(f.adminScope, 'add', id, old[i], t)),
    )
    await f.push(
      f.admin,
      ids.map((id) => f.op(f.adminScope, 'update', id, { section: 'drinks' }, t + 1)),
    )
    await f.push(
      f.spouse,
      ids.map((id, i) => f.op(f.spouseScope, 'update', id, { ...old[i], quantity: 3 }, t + 2)),
    )
    const read = async () => {
      const res = await api(f.env, f.admin, '/kondate/shopping/changes?since=0&aisles=11')
      return ((await res.json()) as { items: ShoppingRow[] }).items
    }
    for (const id of ids) {
      expect((await read()).find((i) => i.id === id)).toMatchObject({
        quantity: 3,
        section: 'drinks',
      })
    }
    await f.push(f.spouse, [
      f.op(f.spouseScope, 'delete', ids[1], {}, t + 3),
      f.op(
        f.spouseScope,
        'add',
        'next|w|a',
        { ...old[1], section: 'chilled', inheritSection: true },
        t + 3,
      ),
    ])
    expect((await read()).find((i) => i.id === 'next|w|a')).toMatchObject({ section: 'drinks' })
  })

  it.each([true, false])(
    '毎週への切替の書き込み直前に家族が売り場を変えたら、移行先も読み直す（新版 %s）',
    async (modern) => {
      const f = await family()
      const t = 1_700_000_000_000
      const row = { ...milk, list: 'next', manual: true, section: modern ? 'chilled' : 'dairy' }
      const source = 'next|m|a'
      const target = 'next|w|a'
      const initial = [f.op(f.adminScope, 'add', source, row, t)]
      if (!modern) {
        // 以前の登録が残っていれば移行先は新規追加ではなく復元になる。
        initial.push(
          f.op(f.adminScope, 'add', target, row, t),
          f.op(f.adminScope, 'delete', target, {}, t + 1),
        )
      }
      await f.push(f.admin, initial)
      const realBatch = f.env.DB.batch.bind(f.env.DB)
      f.env.DB.batch = async (statements) => {
        f.env.DB.batch = realBatch
        await f.push(f.spouse, [
          f.op(f.spouseScope, 'update', source, { section: 'drinks' }, t + 2),
        ])
        return realBatch(statements)
      }
      const ops = [
        f.op(f.adminScope, 'delete', source, {}, t + 3),
        f.op(f.adminScope, 'add', target, { ...row, inheritSection: modern }, t + 3),
      ]
      await f.push(f.admin, modern ? ops : ops.reverse())
      const res = await api(f.env, f.admin, '/kondate/shopping/changes?since=0&aisles=11')
      const { items } = (await res.json()) as { items: ShoppingRow[] }
      expect(items.find((i) => i.id === source)?.deletedAt).toBe(t + 3)
      expect(items.find((i) => i.id === target)).toMatchObject({
        section: 'drinks',
        deletedAt: null,
      })
    },
  )

  it('足した品目が家族の別の人に届き、チェックした人は認証済みの本人になる', async () => {
    const f = await family()
    const T = 1_700_000_000_000
    await f.push(f.admin, [f.op(f.adminScope, 'add', 's-1', milk, T)])
    // 端末が別の人の ID を送っても、本人になる
    const res = await f.push(f.spouse, [
      f.op(f.spouseScope, 'check', 's-1', { checkedBy: f.adminScope.memberId }, T + 1),
    ])
    expect(res.items[0]?.checked).toBe(true)
    expect(res.items[0]?.checkedBy).toBe(f.spouseScope.memberId)
    const got = await f.pull(f.admin)
    expect(got.items.map((i) => [i.name, i.checked])).toEqual([['牛乳', true]])
    expect(got.cursor).toBeGreaterThan(0)
    // 続きからなら何も来ない
    expect((await f.pull(f.admin, got.cursor)).items).toEqual([])
  })

  it('同じミリ秒の後の時刻で、チェックと取り消しの順が守られる（秒に丸めない）', async () => {
    const f = await family()
    const T = 1_700_000_000_000
    await f.push(f.admin, [
      f.op(f.adminScope, 'add', 's-1', milk, T),
      f.op(f.adminScope, 'check', 's-1', {}, T + 1),
      f.op(f.adminScope, 'uncheck', 's-1', {}, T + 2),
    ])
    expect((await f.pull(f.admin)).items[0]?.checked).toBe(false)
  })

  it('来週用：一方が数量を2本にし、他方が古い表示からチェックの記録（add）を送っても、2本・購入済みが残る', async () => {
    const f = await family()
    const T = 1_700_000_000_000
    const next = { ...milk, list: 'next' }
    await f.push(f.admin, [f.op(f.adminScope, 'add', 'next|w|牛乳', next, T)])
    await f.push(f.admin, [f.op(f.adminScope, 'update', 'next|w|牛乳', { quantity: 2 }, T + 10)])
    // 古い表示（1本）のまま、チェックの記録を送る。送る順が入れ替わっても同じ
    await f.push(f.spouse, [
      f.op(f.spouseScope, 'add', 'next|w|牛乳', { ...next, checked: true }, T + 20),
    ])
    const item = (await f.pull(f.admin)).items[0]
    expect(item?.quantity).toBe(2)
    expect(item?.checked).toBe(true)
  })

  it('作った時の所属が違う送信待ちは、読まず書かず断る', async () => {
    const f = await family()
    const T = 1_700_000_000_000
    const res = await f.push(f.admin, [
      f.op(f.spouseScope, 'add', 's-1', milk, T),
      f.op({ ...f.adminScope, familyId: 'f-other' }, 'add', 's-2', milk, T),
      { opId: 'old', itemId: 's-3', kind: 'add', payload: milk, createdAt: T },
    ])
    expect(res.acceptedOpIds).toEqual([])
    expect(res.rejectedOpIds).toEqual(['op-1', 'op-2', 'old'])
    expect((await f.pull(f.admin)).items).toEqual([])
  })

  it('別の家族の品目は見えず、同じ ID でも別の家族の行は変わらない', async () => {
    const f = await family()
    f.db.exec(`
      INSERT INTO families VALUES ('f2', 'よその家', 'Asia/Tokyo', 0, 0);
      INSERT INTO kondate_shopping_items (family_id, id, list, name, unit, section, manual, checked,
        created_at_ms, check_clock_ms, fields_clock_ms, seq)
        VALUES ('f2', 's-1', 'buy', 'よその牛乳', '本', 'dairy', 1, 0, 1, 1, 1, 1);
    `)
    expect((await f.pull(f.admin)).items).toEqual([])
    await f.push(f.admin, [f.op(f.adminScope, 'add', 's-1', milk, 1_700_000_000_000)])
    const other = f.db
      .prepare("SELECT name FROM kondate_shopping_items WHERE family_id = 'f2'")
      .get()
    expect(other).toEqual({ name: 'よその牛乳' })
    expect((await f.pull(f.admin)).items.map((i) => i.name)).toEqual(['牛乳'])
  })

  it('読んでから書くまでの間に、ほかの書き込みが入っても、両方の変更が残る', async () => {
    const f = await family()
    const T = 1_700_000_000_000
    await f.push(f.admin, [f.op(f.adminScope, 'add', 's-1', milk, T)])
    // 夫の数量の変更を書く直前に、妻のチェックが入った、をまねる
    const realBatch = f.env.DB.batch.bind(f.env.DB)
    let once = true
    f.env.DB.batch = async (stmts) => {
      if (once) {
        once = false
        f.db
          .prepare(
            `UPDATE kondate_shopping_items SET checked = 1, check_clock_ms = ?, checked_by_member_id = ?
              WHERE id = 's-1'`,
          )
          .run(T + 5, f.spouseScope.memberId)
      }
      return realBatch(stmts)
    }
    await f.push(f.admin, [f.op(f.adminScope, 'update', 's-1', { quantity: 3 }, T + 10)])
    f.env.DB.batch = realBatch
    const item = (await f.pull(f.admin)).items[0]
    expect(item?.quantity).toBe(3)
    expect(item?.checked).toBe(true)
  })
})
