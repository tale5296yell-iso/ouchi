import { shoppingToken } from './events/shoppingToken'
import { DAY } from './lib/time'
import { api, invite, join, setup, setupFamily } from './test/login'

const start = Date.UTC(2027, 0, 11, 1) / 1000
const path = '/kondate/event-shopping'
async function family(rrule?: string) {
  const { db, env } = setup()
  const admin = await setupFamily(env)
  const other = (await join(env, await invite(env, admin))).cookie
  const scope = db
    .prepare(`SELECT id AS memberId, family_id AS familyId FROM members WHERE role='admin'`)
    .get() as { memberId: string; familyId: string }
  db.prepare(
    'INSERT INTO kondate_settings(family_id,enabled_at,version,created_at,updated_at) VALUES(?,1,1,1,1)',
  ).run(scope.familyId)
  const created = await api(env, admin, '/events', 'POST', {
    title: '家族で遠足',
    visibility: 'full',
    startAt: start,
    endAt: start + 3600,
    rrule,
  })
  expect(created.status).toBe(201)
  const { event } = (await created.json()) as { event: { id: string } }
  const token = await shoppingToken(env.SESSION_PEPPER, event.id, 1)
  const data = {
    token,
    ...scope,
    eventId: event.id,
    startAt: start,
    action: 'add',
    itemId: 's-1',
    name: 'たまご',
  }
  const get = (cookie = admin, from = start, to = from + 7 * DAY) =>
    api(env, cookie, `${path}?from=${from}&to=${to}`)
  const list = async (cookie = admin, from = start, to = from + 7 * DAY) => {
    const r = await get(cookie, from, to)
    expect(r.status).toBe(200)
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    return (await r.json()) as { viewer: typeof scope; links: unknown[]; choices: unknown[] }
  }
  const post = (params: Record<string, unknown> = {}, cookie = admin) =>
    api(env, cookie, path, 'POST', { ...data, ...params })
  return { token, admin, other, db, env, scope, eventId: event.id, get, list, post }
}

describe('家族の予定に「いつでも」の買い物を紐づける', () => {
  it('同じ名前を2台で同時追加しても1回だけ。明示的な選択なしに既存の品へは結び付けない', async () => {
    const { post, list, other, db } = await family()
    const { memberId, familyId } = (await list(other)).viewer
    const results = await Promise.all([post(), post({ memberId, familyId, itemId: 's-2' }, other)])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    const stored = await list()
    expect(stored.choices).toHaveLength(1)
    expect(stored.links).toHaveLength(1)
    const { itemId } = stored.choices[0] as { itemId: string }
    expect((await post({ itemId, action: 'unlink' })).status).toBe(200)
    expect((await post({ itemId })).status).toBe(409)
    expect((await post({ itemId: 's-3' })).status).toBe(409)
    expect((await post({ itemId, name: '別の品', action: 'link' })).status).toBe(409)
    expect((await list()).links).toHaveLength(0)
    expect(db.prepare("SELECT v FROM kondate_counters WHERE k='shop'").get()).toMatchObject({
      v: 1,
    })
  })
  it('新しい品に在庫の対応を作らず、紐づけた既存の日用品は購入と取消が従来どおり反映される', async () => {
    const { db, post, env, admin, scope, list } = await family()
    expect((await post()).status).toBe(200)
    expect(
      db.prepare("SELECT stock_item_id FROM kondate_shopping_items WHERE id='s-1'").get(),
    ).toEqual({ stock_item_id: null })
    const made = await api(env, admin, '/kondate/items', 'POST', {
      name: 'ティッシュ',
      mode: 'count',
      quantity: 1,
      reorderPoint: 1,
    })
    const { item } = (await made.json()) as { item: { id: string } }
    const { id } = db
      .prepare("SELECT id FROM kondate_shopping_items WHERE stock_item_id=? AND list='buy'")
      .get(item.id) as { id: string }
    expect((await post({ action: 'link', itemId: id, name: 'ティッシュ' })).status).toBe(200)
    const at = Date.now() + 1000
    for (const checked of [true, false]) {
      const time = checked ? at : at + 1000
      const kind = checked ? 'check' : 'uncheck'
      const changed = await api(env, admin, '/kondate/shopping/ops', 'POST', {
        ops: [
          {
            opId: kind,
            itemId: id,
            kind,
            createdAt: time,
            scope,
            payload: { checked, checkedAt: checked ? time : null },
          },
        ],
      })
      expect(changed.status).toBe(200)
      expect((await list()).links).toContainEqual(expect.objectContaining({ itemId: id, checked }))
      expect(
        db.prepare('SELECT quantity FROM kondate_shopping_items WHERE id=?').get(item.id),
      ).toEqual({ quantity: checked ? 2 : 1 })
    }
  })
  it('新規の品名は整え、取込済みの品は前後の空白も含めて照合する', async () => {
    const { db, post, list } = await family()
    expect((await post({ name: '　 ' })).status).toBe(400)
    expect((await post({ name: '　たまご ' })).status).toBe(200)
    expect((await list()).links).toMatchObject([{ name: 'たまご' }])
    const name = '　牛乳 '
    db.prepare("UPDATE kondate_shopping_items SET name=? WHERE id='s-1'").run(name)
    expect((await post({ name: '牛乳', action: 'unlink' })).status).toBe(409)
    expect((await post({ name, action: 'unlink' })).status).toBe(200)
    expect((await post({ name, action: 'link' })).status).toBe(200)
    expect((await list()).links).toMatchObject([{ name }])
  })
  it('古い版やトークンのない要求は保存しない', async () => {
    const { post, db, list } = await family()
    expect((await post({ token: undefined })).status).toBe(400)
    db.exec('UPDATE events SET version=version+1')
    expect((await post()).status).toBe(409)
    expect((await list()).choices).toEqual([])
  })
  it('追加は1品だけ。再送しても購入済みを変えず、一覧の削除にも追従する', async () => {
    const { token, list, post, env, admin, other, scope, eventId } = await family()
    expect((await post()).status).toBe(200)
    const expected = {
      token,
      eventId,
      startAt: start,
      itemId: 's-1',
      name: 'たまご',
      quantity: null,
      unit: '',
      checked: false,
    }
    expect((await list(other)).links).toEqual([expected])
    expect((await list()).viewer).toMatchObject(scope)
    expect((await list(admin, start + DAY)).links).toEqual([])
    const pulled = await api(env, other, '/kondate/shopping/changes?since=0')
    expect(await pulled.json()).toMatchObject({
      cursor: 1,
      items: [
        { id: 's-1', name: 'たまご', manual: true, list: 'buy', section: 'dairy', checked: false },
      ],
    })
    const change = async (kind: string) => {
      const r = await api(env, admin, '/kondate/shopping/ops', 'POST', {
        ops: [
          {
            opId: `op-${kind}`,
            itemId: 's-1',
            kind,
            createdAt: Date.now() + 1000 + (kind === 'delete' ? 1 : 0),
            scope,
            payload: {},
          },
        ],
      })
      expect(r.status).toBe(200)
    }
    await change('check')
    expect((await post()).status).toBe(200)
    expect((await post({ name: '牛乳' })).status).toBe(409)
    expect(await list(other)).toMatchObject({
      links: [{ ...expected, checked: true }],
      choices: [],
    })
    await change('delete')
    expect((await list(other)).links).toEqual([])
    expect((await post()).status).toBe(409)
  })
  it('関連を外しても品物は残り、未購入なら選び直せる。購入済みと「来週用」は新しい関連を断る', async () => {
    const { post, list, db } = await family()
    await post()
    const unlink = () => post({ action: 'unlink' })
    const link = () => post({ action: 'link' })
    expect((await unlink()).status).toBe(200)
    expect(await list()).toMatchObject({ links: [], choices: [{ itemId: 's-1', name: 'たまご' }] })
    expect((await link()).status).toBe(200)
    expect((await list()).links).toHaveLength(1)
    await unlink()
    db.exec('UPDATE kondate_shopping_items SET checked=1')
    expect((await link()).status).toBe(409)
    db.exec("UPDATE kondate_shopping_items SET checked=0,list='next'")
    expect((await link()).status).toBe(409)
    expect((await list()).choices).toEqual([])
  })
  it('数量と単位を表示し、品名が変わったら古い画面から解除させない', async () => {
    const { post, db, list } = await family()
    expect((await post()).status).toBe(200)
    db.exec("UPDATE kondate_shopping_items SET name='牛乳',quantity=2,unit='本'")
    expect((await post({ action: 'unlink' })).status).toBe(409)
    expect((await post({ action: 'unlink', name: undefined })).status).toBe(400)
    const item = { itemId: 's-1', name: '牛乳', quantity: 2, unit: '本' }
    expect(await list()).toMatchObject({ links: [item], choices: [item] })
    db.exec('UPDATE kondate_shopping_items SET checked=1')
    expect((await post({ action: 'unlink', name: '牛乳' })).status).toBe(200)
    expect((await list()).links).toHaveLength(0)
  })
  it('繰り返しのこの回だけを追い、移動前の時刻を漏らさない。同時刻の2回はどちらにも出さない', async () => {
    const { env, admin, other, eventId, post, list } = await family('FREQ=DAILY;COUNT=3')
    expect((await post()).status).toBe(200)
    expect((await list()).links).toHaveLength(1)
    const move = (version: number, body: object) =>
      api(env, admin, `/events/${eventId}/occurrences/${start}`, 'PUT', { version, ...body })
    const after = start + 10 * DAY
    expect((await move(1, { startAt: after })).status).toBe(200)
    expect((await list()).links).toEqual([])
    expect((await post({ action: 'unlink' })).status).toBe(409)
    expect((await list(other, after)).links).toEqual([
      {
        token: await shoppingToken(env.SESSION_PEPPER, eventId, 2),
        eventId,
        startAt: after,
        itemId: 's-1',
        name: 'たまご',
        quantity: null,
        unit: '',
        checked: false,
      },
    ])
    expect((await move(2, { startAt: start + DAY })).status).toBe(200)
    expect((await list()).links).toEqual([])
    expect(
      (
        await post({
          token: await shoppingToken(env.SESSION_PEPPER, eventId, 3),
          startAt: start + DAY,
          itemId: 's-2',
        })
      ).status,
    ).toBe(409)
    expect((await move(3, { cancelled: true })).status).toBe(200)
    expect((await list()).links).toEqual([])
  })
  it.each(['private', 'busy'])(
    '共有範囲が%sになったら、本人にも対応関係を返さない',
    async (visibility) => {
      const { db, admin, other, post, list } = await family()
      await post()
      db.prepare('UPDATE events SET visibility=?').run(visibility)
      for (const user of [admin, other]) expect((await list(user)).links).toEqual([])
      expect((await post({ itemId: 's-2' })).status).toBe(404)
      expect((await list()).choices).toHaveLength(1)
    },
  )
  it('他の家族、所属違い、子ども、利用停止中、未ログインからは扱えない', async () => {
    const { db, get, post, other } = await family()
    expect((await get('')).status).toBe(401)
    expect((await post({}, other)).status).toBe(403)
    expect((await post({ familyId: 'other' })).status).toBe(403)
    db.exec(`INSERT INTO families VALUES ('f2','別家族','Asia/Tokyo',1,1);
 UPDATE events SET family_id='f2'`)
    expect((await post()).status).toBe(404)
    db.exec("UPDATE members SET role='child' WHERE role='admin'")
    expect((await get()).status).toBe(403)
    expect((await post()).status).toBe(403)
    db.exec('UPDATE kondate_settings SET enabled_at=NULL')
    expect((await get(other)).status).toBe(403)
  })
  it('追加直前に予定を非公開に変えたら、古い要求で買い物も関連も作らない', async () => {
    const { env, post, db } = await family()
    const batch = env.DB.batch.bind(env.DB)
    let read = false
    env.DB.batch = async (stmts) => {
      if (read) db.exec("UPDATE events SET visibility='private', version=version+1")
      read = true
      return batch(stmts)
    }
    expect((await post()).status).toBe(409)
    for (const table of ['kondate_counters', 'kondate_shopping_items', 'event_shopping'])
      expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
  })
})

it('週画面で取得した照合値をそのまま使える。時間だけの予定には値を付けない', async () => {
  const { admin, env, other, post, eventId } = await family()
  const res = await api(env, admin, '/events', 'POST', {
    title: '時間だけの用事',
    visibility: 'busy',
    startAt: start + 3600,
    endAt: start + 7200,
  })
  expect(res.status).toBe(201)
  const url = `/events?calendar=1&from=${start}&to=${start + 7 * DAY}`
  const before = await api(env, other, url)
  expect(await before.json()).not.toHaveProperty('shoppingTokens')
  const week = await api(env, other, `${url}&preparation=1`)
  const { shoppingTokens } = (await week.json()) as {
    shoppingTokens: { eventId: string; token: string }[]
  }
  expect(shoppingTokens).toEqual([{ eventId, token: expect.any(String) }])
  expect((await post({ token: shoppingTokens[0].token })).status).toBe(200)
})
