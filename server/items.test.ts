import { purgeAttachments } from './attachments/routes'
import type { StockItem } from './kondate/items'
import type { ShoppingRow } from './kondate/shopping'
import { api, invite, join, setup, setupFamily } from './test/login'

/* 日用品の品目（段階5の 5-1。server/kondate/items.ts） */

async function family() {
  const { env, db } = setup()
  const admin = await setupFamily(env)
  const spouse = (await join(env, await invite(env, admin))).cookie
  const familyId = (db.prepare('SELECT id FROM families').get() as { id: string }).id
  db.prepare(
    `INSERT INTO kondate_settings (family_id, enabled_at, version, created_at, updated_at)
     VALUES (?, 1, 1, 1, 1)`,
  ).run(familyId)
  const memberId = (
    db
      .prepare(
        "SELECT m.id FROM members m JOIN users u ON u.id = m.user_id WHERE u.login_id = 'iso'",
      )
      .get() as { id: string }
  ).id
  const call = async <T>(cookie: string, path: string, method = 'GET', body?: unknown) => {
    const res = await api(env, cookie, `/kondate${path}`, method, body)
    return { status: res.status, body: (await res.json()) as T }
  }
  const create = async (body: Record<string, unknown>) =>
    (await call<{ item: StockItem }>(admin, '/items', 'POST', body)).body.item
  const buyRows = () =>
    db
      .prepare(
        `SELECT id, name, stock_item_id AS stock, checked FROM kondate_shopping_items
          WHERE list = 'buy' AND deleted_at_ms IS NULL`,
      )
      .all() as { id: string; name: string; stock: string; checked: number }[]
  const pull = async () =>
    (await call<{ items: ShoppingRow[] }>(spouse, '/shopping/changes?since=0')).body.items
  return { env, db, admin, spouse, familyId, memberId, call, create, buyRows, pull }
}

describe('日用品の品目', () => {
  it('作ると「家にあるもの」の行になり、こんだての同期で家族の端末に届く', async () => {
    const f = await family()
    const item = await f.create({ name: 'ティッシュ', mode: 'count', quantity: 3, reorderPoint: 1 })
    expect(item).toMatchObject({
      name: 'ティッシュ',
      quantity: 3,
      mode: 'count',
      low: false,
      version: 1,
    })
    const rows = await f.pull()
    expect(rows.find((r) => r.id === item.id)).toMatchObject({
      list: 'home',
      section: 'household',
      quantity: 3,
    })
    const list = await f.call<{ items: StockItem[] }>(f.spouse, '/items')
    expect(list.body.items.map((i) => i.name)).toEqual(['ティッシュ'])
  })

  it('個数が目安以下になったら、買い物リストに1行だけ足す（もう一度減らしても重ねない）', async () => {
    const f = await family()
    const item = await f.create({ name: '洗剤', mode: 'count', quantity: 2, reorderPoint: 1 })
    expect(f.buyRows()).toEqual([])
    const r1 = await f.call<{ item: StockItem }>(f.admin, `/items/${item.id}/count`, 'POST', {
      delta: -1,
    })
    expect(r1.body.item).toMatchObject({ quantity: 1, low: true, inList: true })
    await f.call(f.spouse, `/items/${item.id}/count`, 'POST', { delta: -1 })
    const rows = f.buyRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: '洗剤', stock: item.id })
    // 0 より下にはしない
    const r2 = await f.call<{ item: StockItem }>(f.admin, `/items/${item.id}/count`, 'POST', {
      delta: -5,
    })
    expect(r2.body.item.quantity).toBe(0)
    // 買い物の行は端末にも届く
    expect((await f.pull()).filter((r) => r.list === 'buy')).toHaveLength(1)
  })

  it('3段階：残り少ない・在庫なしで足す。十分では足さない', async () => {
    const f = await family()
    const item = await f.create({ name: 'シャンプー', mode: 'level', level: 'enough' })
    expect(f.buyRows()).toEqual([])
    const r = await f.call<{ item: StockItem }>(f.admin, `/items/${item.id}`, 'PATCH', {
      version: 1,
      level: 'low',
    })
    expect(r.body.item).toMatchObject({ level: 'low', version: 2, inList: true })
    await f.call(f.admin, `/items/${item.id}`, 'PATCH', { version: 2, level: 'out' })
    expect(f.buyRows()).toHaveLength(1)
  })

  it('こんだての「家にあるもの」の＋−（端末の同期）で減っても足す', async () => {
    const f = await family()
    const item = await f.create({ name: '電池', mode: 'count', quantity: 2, reorderPoint: 0 })
    const res = await f.call(f.admin, '/shopping/ops', 'POST', {
      ops: [
        {
          opId: 'o1',
          itemId: item.id,
          kind: 'update',
          payload: { quantity: 0 },
          createdAt: Date.now() + 1,
          scope: { memberId: f.memberId, familyId: f.familyId },
        },
      ],
    })
    expect(res.status).toBe(200)
    expect(f.buyRows()).toHaveLength(1)
  })

  it('古い版での変更は断る（ほかの人が先に変えた）', async () => {
    const f = await family()
    const item = await f.create({ name: 'ラップ', mode: 'level' })
    expect(
      (await f.call(f.admin, `/items/${item.id}`, 'PATCH', { version: 1, location: '台所' }))
        .status,
    ).toBe(200)
    const stale = await f.call(f.spouse, `/items/${item.id}`, 'PATCH', {
      version: 1,
      location: '洗面所',
    })
    expect(stale.status).toBe(409)
    expect(
      (await f.call<{ item: StockItem }>(f.admin, `/items/${item.id}`)).body.item.location,
    ).toBe('台所')
  })

  it('こんだてで足した「日用品」の在庫にも、詳細を後から付けられる', async () => {
    const f = await family()
    await f.call(f.admin, '/shopping/ops', 'POST', {
      ops: [
        {
          opId: 'o1',
          itemId: 'p1',
          kind: 'add',
          payload: {
            list: 'home',
            name: '歯ブラシ',
            quantity: 4,
            unit: '本',
            section: 'household',
            manual: true,
          },
          createdAt: Date.now() - 10,
          scope: { memberId: f.memberId, familyId: f.familyId },
        },
      ],
    })
    const before = (await f.call<{ item: StockItem }>(f.admin, '/items/p1')).body.item
    expect(before).toMatchObject({ version: null, mode: 'count', quantity: 4 })
    const r = await f.call<{ item: StockItem }>(f.admin, '/items/p1', 'PATCH', {
      version: null,
      reorderPoint: 4,
      shopUrl: 'https://example.com/brush',
    })
    expect(r.body.item).toMatchObject({ version: 1, reorderPoint: 4, inList: true })
  })

  it('URL は http か https だけ。別の家族の品目は見えない', async () => {
    const f = await family()
    expect(
      (
        await f.call(f.admin, '/items', 'POST', {
          name: 'x',
          mode: 'count',
          shopUrl: 'javascript:alert(1)',
        })
      ).status,
    ).toBe(400)
    const item = await f.create({ name: 'マスク', mode: 'count' })
    // 妻を別の家族に移す（こんだてを使える家族にしておく）
    f.db
      .prepare(
        "INSERT INTO families (id, name, created_at, updated_at) VALUES ('f2', 'よその家', 0, 0)",
      )
      .run()
    f.db
      .prepare(
        `INSERT INTO kondate_settings (family_id, enabled_at, version, created_at, updated_at)
       VALUES ('f2', 1, 1, 1, 1)`,
      )
      .run()
    f.db
      .prepare(
        "UPDATE members SET family_id = 'f2' WHERE user_id = (SELECT id FROM users WHERE login_id = 'hana')",
      )
      .run()
    expect((await api(f.env, f.spouse, `/kondate/items/${item.id}`)).status).toBe(404)
    expect(
      (await api(f.env, f.spouse, `/kondate/items/${item.id}/count`, 'POST', { delta: 1 })).status,
    ).toBe(404)
  })

  it('消すと一覧から消え、写真は毎日の片付けで消す印が付く', async () => {
    const f = await family()
    const item = await f.create({ name: '綿棒', mode: 'count' })
    f.db
      .prepare(
        `INSERT INTO attachments (id, family_id, owner_user_id, parent_type, parent_id, r2_key, mime, bytes, created_at)
       SELECT 'a1', ?, user_id, 'item', ?, 'k1', 'image/jpeg', 1, 1 FROM members LIMIT 1`,
      )
      .run(f.familyId, item.id)
    expect((await f.call(f.admin, `/items/${item.id}`, 'DELETE')).status).toBe(200)
    expect((await f.call<{ items: StockItem[] }>(f.admin, '/items')).body.items).toEqual([])
    const deleted: string[] = []
    await purgeAttachments(
      {
        DB: f.env.DB,
        PRIVATE_ASSETS: {
          delete: async (k: string[]) => void deleted.push(...k),
        } as unknown as R2Bucket,
      },
      100,
    )
    expect(deleted).toEqual(['k1'])
  })

  it('バーコード：紐づけた JAN で品目を開け、在庫は変えない。ほかの品目の JAN は断る', async () => {
    const f = await family()
    const tissue = await f.create({
      name: 'ティッシュ',
      mode: 'count',
      quantity: 3,
      jan: '4901234567894',
    })
    const other = await f.create({ name: '洗剤', mode: 'level' })
    const found = await f.call<{ item: StockItem }>(f.spouse, '/items/barcode/4901234567894')
    expect(found.body.item).toMatchObject({ id: tissue.id, quantity: 3 })
    expect((await f.call(f.spouse, '/items/barcode/4912345678904')).status).toBe(404)
    // チェックデジットの合わない数字は断る
    expect((await f.call(f.spouse, '/items/barcode/4901234567890')).status).toBe(400)
    const taken = await f.call(f.admin, `/items/${other.id}/barcodes`, 'POST', {
      jan: '4901234567894',
    })
    expect(taken.status).toBe(409)
    expect(
      (await f.call(f.admin, `/items/${other.id}/barcodes`, 'POST', { jan: '4912345678904' }))
        .status,
    ).toBe(200)
    const detail = await f.call<{ barcodes: string[] }>(f.admin, `/items/${other.id}`)
    expect(detail.body.barcodes).toEqual(['4912345678904'])
    // 品目を消すと、その JAN はほかの品目に付け替えられる
    await f.call(f.admin, `/items/${tissue.id}`, 'DELETE')
    expect(
      (await f.call(f.admin, `/items/${other.id}/barcodes`, 'POST', { jan: '4901234567894' }))
        .status,
    ).toBe(200)
    // 外す
    await f.call(f.admin, `/items/${other.id}/barcodes/4912345678904`, 'DELETE')
    expect((await f.call(f.admin, '/items/barcode/4912345678904')).status).toBe(404)
  })

  it('バーコード：同じ JAN を別々の品目に紐づけると、後の方は 409 で先の紐づけを上書きしない', async () => {
    const f = await family()
    const a = await f.create({ name: '洗剤A', mode: 'level' })
    const b = await f.create({ name: '洗剤B', mode: 'level' })
    const [r1, r2] = await Promise.all([
      f.call(f.admin, `/items/${a.id}/barcodes`, 'POST', { jan: '4901234567894' }),
      f.call(f.spouse, `/items/${b.id}/barcodes`, 'POST', { jan: '4901234567894' }),
    ])
    expect([r1.status, r2.status].sort()).toEqual([200, 409])
    const winner = r1.status === 200 ? a.id : b.id
    expect(
      (await f.call<{ item: StockItem }>(f.admin, '/items/barcode/4901234567894')).body.item.id,
    ).toBe(winner)
  })

  it('バーコード：JAN 付きで作るとき、ほかの品目に取られていれば品目を作らずに 409', async () => {
    const f = await family()
    await f.create({ name: 'ティッシュ', mode: 'count', jan: '4901234567894' })
    const r = await f.call(f.spouse, '/items', 'POST', {
      name: '別のティッシュ',
      mode: 'count',
      jan: '4901234567894',
    })
    expect(r.status).toBe(409)
    const list = await f.call<{ items: StockItem[] }>(f.admin, '/items')
    expect(list.body.items.map((i) => i.name)).toEqual(['ティッシュ'])
  })

  it('バーコード：同じ JAN で2人が同時に作っても（同じミリ秒でも）、品目・詳細・在庫・買い物リストは1つだけ', async () => {
    const f = await family()
    const fixed = Date.now()
    const spy = vi.spyOn(Date, 'now').mockReturnValue(fixed)
    try {
      // 在庫0・目安1：作るとすぐ買い物リストに足される条件
      const body = (name: string) => ({
        name,
        mode: 'count',
        quantity: 0,
        reorderPoint: 1,
        jan: '4901234567894',
      })
      const [r1, r2] = await Promise.all([
        f.call(f.admin, '/items', 'POST', body('ティッシュA')),
        f.call(f.spouse, '/items', 'POST', body('ティッシュB')),
      ])
      expect([r1.status, r2.status].sort()).toEqual([201, 409])
    } finally {
      spy.mockRestore()
    }
    const live = f.db
      .prepare(
        "SELECT id, name FROM kondate_shopping_items WHERE list = 'home' AND deleted_at_ms IS NULL",
      )
      .all() as { id: string; name: string }[]
    expect(live).toHaveLength(1)
    const any = f.db
      .prepare("SELECT count(*) n FROM kondate_shopping_items WHERE list = 'home'")
      .get() as { n: number }
    expect(any.n).toBe(1) // 負けた方は行そのものを作らない（消した印の行も残らない）
    const details = f.db.prepare('SELECT item_id FROM kondate_item_details').all() as {
      item_id: string
    }[]
    expect(details.map((d) => d.item_id)).toEqual([live[0]?.id])
    const buy = f.db
      .prepare(
        "SELECT stock_item_id AS s FROM kondate_shopping_items WHERE list = 'buy' AND deleted_at_ms IS NULL",
      )
      .all() as { s: string }[]
    expect(buy).toEqual([{ s: live[0]?.id }])
    const found = await f.call<{ item: StockItem }>(f.admin, '/items/barcode/4901234567894')
    expect(found.body.item.id).toBe(live[0]?.id)
  })

  it('作成と買い物リストへの追加は1つのトランザクション：追加に失敗したら、品目も JAN も残らない', async () => {
    const f = await family()
    // 買い物リストへの追加だけを失敗させる
    f.db.exec(`CREATE TRIGGER fail_buy BEFORE INSERT ON kondate_shopping_items
      WHEN NEW.list = 'buy' BEGIN SELECT RAISE(ABORT, 'テストの失敗'); END`)
    const r = await f.call(f.admin, '/items', 'POST', {
      name: '電池',
      mode: 'count',
      quantity: 0,
      reorderPoint: 1,
      jan: '4901234567894',
    })
    expect(r.status).toBe(500)
    const count = (sql: string) => (f.db.prepare(sql).get() as { n: number }).n
    expect(count("SELECT count(*) n FROM kondate_shopping_items WHERE list = 'home'")).toBe(0)
    expect(count('SELECT count(*) n FROM kondate_item_details')).toBe(0)
    expect(count('SELECT count(*) n FROM kondate_item_barcodes')).toBe(0)
    // 失敗が直れば、同じ JAN でそのまま作れる
    f.db.exec('DROP TRIGGER fail_buy')
    const ok = await f.call(f.admin, '/items', 'POST', {
      name: '電池',
      mode: 'count',
      quantity: 0,
      reorderPoint: 1,
      jan: '4901234567894',
    })
    expect(ok.status).toBe(201)
    expect(count("SELECT count(*) n FROM kondate_shopping_items WHERE list = 'buy'")).toBe(1)
  })
})
