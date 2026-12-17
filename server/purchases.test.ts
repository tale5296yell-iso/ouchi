import type { Purchase, StockItem } from './kondate/items'
import { api, invite, join, setup, setupFamily } from './test/login'

/* 日用品の購入の反映（段階5の 5-2。server/kondate/purchases.ts） */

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
  const scopes: Record<string, { memberId: string; familyId: string }> = {
    [admin]: { memberId: memberOf('iso'), familyId },
    [spouse]: { memberId: memberOf('hana'), familyId },
  }
  const call = async <T>(cookie: string, path: string, method = 'GET', body?: unknown) => {
    const res = await api(env, cookie, `/kondate${path}`, method, body)
    return { status: res.status, body: (await res.json()) as T }
  }
  let n = 0
  /** 端末から買い物の行のチェックを送る（at は端末の操作の時刻） */
  const check = (cookie: string, rowId: string, checked: boolean, at = Date.now()) =>
    call(cookie, '/shopping/ops', 'POST', {
      ops: [
        {
          opId: `op-${++n}`,
          itemId: rowId,
          kind: checked ? 'check' : 'uncheck',
          payload: { checked, checkedAt: checked ? at : null },
          createdAt: at,
          scope: scopes[cookie],
        },
      ],
    })
  const item = async (id: string) =>
    (await call<{ item: StockItem; purchases: Purchase[] }>(admin, `/items/${id}`)).body
  /** 個数の日用品を作り、目安以下にして買い物の行を足す。買い物の行の ID を返す */
  const lowCount = async (quantity: number) => {
    const created = (
      await call<{ item: StockItem }>(admin, '/items', 'POST', {
        name: 'ティッシュ',
        mode: 'count',
        quantity,
        reorderPoint: 1,
      })
    ).body.item
    const row = db
      .prepare("SELECT id FROM kondate_shopping_items WHERE list = 'buy' AND stock_item_id = ?")
      .get(created.id) as { id: string }
    age()
    return { itemId: created.id, rowId: row.id }
  }
  /** サーバーが足した買い物の行の時刻を昔にする（テストの操作の時刻が必ず新しくなるように） */
  const age = () =>
    db
      .prepare(
        "UPDATE kondate_shopping_items SET check_clock_ms = 1000, fields_clock_ms = 1000 WHERE list = 'buy'",
      )
      .run()
  const active = () =>
    (
      db.prepare('SELECT count(*) n FROM kondate_purchases WHERE undone_at IS NULL').get() as {
        n: number
      }
    ).n
  return { env, db, admin, spouse, call, check, item, lowCount, active, age }
}

describe('購入の反映', () => {
  it('自動で足した行にチェックすると、在庫に1回だけ足す（夫婦が同時にチェックしても1回）', async () => {
    const f = await family()
    const { itemId, rowId } = await f.lowCount(1)
    await Promise.all([f.check(f.admin, rowId, true), f.check(f.spouse, rowId, true)])
    const { item, purchases } = await f.item(itemId)
    expect(item.quantity).toBe(2)
    expect(item.inList).toBe(false)
    expect(purchases).toHaveLength(1)
    expect(purchases[0]).toMatchObject({ quantity: 1, undoneAt: null })
    expect(f.active()).toBe(1)
    // 同じチェックがもう一度届いても（再送）、足さない
    await f.check(f.admin, rowId, true)
    expect((await f.item(itemId)).item.quantity).toBe(2)
  })

  it('10分以内にチェックを外すと戻し、もう一度チェックすると新しい購入で1回分だけ足す', async () => {
    const f = await family()
    const { itemId, rowId } = await f.lowCount(1)
    const t = Date.now() - 10_000
    await f.check(f.admin, rowId, true, t)
    await f.check(f.admin, rowId, false, t + 1000)
    let r = await f.item(itemId)
    expect(r.item).toMatchObject({ quantity: 1, inList: true })
    expect(r.purchases[0]?.undoneAt).not.toBeNull()
    // 取消の後に、別の端末から取消より前の古いチェックが届いても、足さない
    await f.check(f.spouse, rowId, true, t + 500)
    expect((await f.item(itemId)).item.quantity).toBe(1)
    // 読み直した後のもう一度の完了は、新しい購入
    await f.check(f.spouse, rowId, true, t + 2000)
    r = await f.item(itemId)
    expect(r.item.quantity).toBe(2)
    expect(r.purchases).toHaveLength(2)
    expect(f.active()).toBe(1)
  })

  it('完了の後に在庫が変わっていたら、取消で戻さずに「確かめてください」にする（訂正した数を壊さない）', async () => {
    const f = await family()
    const { itemId, rowId } = await f.lowCount(0)
    const t = Date.now() - 10_000
    await f.check(f.admin, rowId, true, t)
    // 2個買った扱いの後、棚を見て実数 0 に直した、のと同じ（−で 0 にする）
    await f.call(f.admin, `/items/${itemId}/count`, 'POST', { delta: -1 })
    await f.check(f.admin, rowId, false, t + 1000)
    const r = await f.item(itemId)
    expect(r.item).toMatchObject({ quantity: 0, needsCheck: true })
    // 確かめたら消える
    const c = await f.call<{ item: StockItem }>(f.admin, `/items/${itemId}/confirm`, 'POST')
    expect(c.body.item.needsCheck).toBe(false)
  })

  it('10分を過ぎてからチェックを外しても、購入は取り消さない', async () => {
    const f = await family()
    const { itemId, rowId } = await f.lowCount(1)
    const t = Date.now() - 10_000
    await f.check(f.admin, rowId, true, t)
    f.db.prepare('UPDATE kondate_purchases SET purchased_at = purchased_at - 601').run()
    await f.check(f.admin, rowId, false, t + 1000)
    expect((await f.item(itemId)).item.quantity).toBe(2)
    expect(f.active()).toBe(1)
  })

  it('3段階：完了で「十分」、取消で元の段階（在庫なし）に戻す', async () => {
    const f = await family()
    const created = (
      await f.call<{ item: StockItem }>(f.admin, '/items', 'POST', {
        name: '洗剤',
        mode: 'level',
        level: 'out',
      })
    ).body.item
    const row = f.db
      .prepare("SELECT id FROM kondate_shopping_items WHERE list = 'buy' AND stock_item_id = ?")
      .get(created.id) as { id: string }
    f.age()
    const t = Date.now() - 10_000
    await f.check(f.spouse, row.id, true, t)
    expect((await f.item(created.id)).item.level).toBe('enough')
    await f.check(f.spouse, row.id, false, t + 1000)
    expect((await f.item(created.id)).item.level).toBe('out')
  })

  it('手で足した行（日用品に紐づかない）は在庫を変えない', async () => {
    const f = await family()
    const { itemId } = await f.lowCount(1)
    await f.call(f.admin, '/shopping/ops', 'POST', {
      ops: [
        {
          opId: 'm1',
          itemId: 'manual-1',
          kind: 'add',
          payload: {
            list: 'buy',
            name: 'ティッシュ',
            quantity: 1,
            unit: '個',
            section: 'household',
            manual: true,
            checked: true,
          },
          createdAt: Date.now(),
          scope: await (async () => {
            const m = f.db
              .prepare(
                "SELECT m.id, m.family_id FROM members m JOIN users u ON u.id = m.user_id WHERE u.login_id = 'iso'",
              )
              .get() as { id: string; family_id: string }
            return { memberId: m.id, familyId: m.family_id }
          })(),
        },
      ],
    })
    expect((await f.item(itemId)).item.quantity).toBe(1)
    expect(f.active()).toBe(0)
  })

  it('圏外でチェックして「購入済みを消す」まで同じ同期で届いても、在庫に1回だけ足す', async () => {
    const f = await family()
    const { itemId, rowId } = await f.lowCount(1)
    const t = Date.now() - 10_000
    const scope = f.db
      .prepare(
        "SELECT m.id, m.family_id FROM members m JOIN users u ON u.id = m.user_id WHERE u.login_id = 'iso'",
      )
      .get() as { id: string; family_id: string }
    await f.call(f.admin, '/shopping/ops', 'POST', {
      ops: [
        {
          opId: 'c1',
          itemId: rowId,
          kind: 'check',
          payload: { checked: true, checkedAt: t },
          createdAt: t,
          scope: { memberId: scope.id, familyId: scope.family_id },
        },
        {
          opId: 'd1',
          itemId: rowId,
          kind: 'delete',
          payload: {},
          createdAt: t + 1,
          scope: { memberId: scope.id, familyId: scope.family_id },
        },
      ],
    })
    expect((await f.item(itemId)).item.quantity).toBe(2)
    expect(f.active()).toBe(1)
  })

  it('取消のときに、購入の間に自動で足された同じ日用品の行があれば、そちらを残して未購入を1行にする（編集を失わない）', async () => {
    const f = await family()
    // 在庫0・目安1：買って1になっても目安以下なので、もう1行足される
    const { itemId, rowId } = await f.lowCount(0)
    const t = Date.now() - 10_000
    await f.check(f.admin, rowId, true, t)
    const open = () =>
      f.db
        .prepare(
          "SELECT id FROM kondate_shopping_items WHERE list = 'buy' AND stock_item_id = ? AND checked = 0 AND deleted_at_ms IS NULL",
        )
        .all(itemId) as { id: string }[]
    const added = open()
    expect(added).toHaveLength(1)
    await f.check(f.admin, rowId, false, t + 1000)
    expect(open().map((r) => r.id)).toEqual(added.map((r) => r.id))
    expect((await f.item(itemId)).item.quantity).toBe(0)
  })
})
