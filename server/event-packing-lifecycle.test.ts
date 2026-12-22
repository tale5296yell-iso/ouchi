import { app } from './index'
import { DAY } from './lib/time'
import { APP, api, invite, join, setup, setupFamily } from './test/login'

const start = Date.UTC(2027, 0, 11, 1) / 1000
const second = start + DAY
const third = second + DAY
const daily = 'FREQ=DAILY;COUNT=4'
const time = (startAt: number) => ({ startAt, endAt: startAt + 3600 })

async function family(rrule: string | null = daily, child = false) {
  const { env, db } = setup()
  const admin = await setupFamily(env)
  const cookie = child
    ? (await join(env, await invite(env, admin, { role: 'child' }))).cookie
    : admin
  const created = await api(env, cookie, '/events', 'POST', {
    title: '遠足',
    visibility: 'full',
    ...time(start),
    rrule,
  })
  expect(created.status).toBe(201)
  const {
    event: { id },
  } = (await created.json()) as { event: { id: string } }
  const add = (item: string, k: number) =>
    db
      .prepare(`INSERT INTO event_packing
      (id,family_id,event_id,occurrence_key,member_id,kind,title,checked,created_by_user_id,created_at,updated_at)
      SELECT ?,family_id,?,?,id,'item',?,0,user_id,1,1 FROM members WHERE role='admin'`)
      .run(item, id, k, `秘密の品${item}`)
  const items = (eventId = id) =>
    db
      .prepare(`SELECT id, occurrence_key AS k, checked FROM event_packing
    WHERE event_id = ? ORDER BY id`)
      .all(eventId)
  const guards = () => db.prepare('SELECT * FROM event_packing_guard').all()
  const send = (path: string, method: string, body?: object, token?: string) =>
    app.request(
      `${APP}/api/events/${id}${path}`,
      {
        method,
        headers: {
          cookie,
          origin: APP,
          'content-type': 'application/json',
          ...(token ? { 'X-Packing-Confirmation': token } : {}),
        },
        body: JSON.stringify(body),
      },
      env,
    )
  const patch = (version: number, body: object, token?: string) =>
    send('', 'PATCH', { version, ...body }, token)
  const split = (body: object, token?: string) =>
    send('/split', 'POST', { version: 1, key: second, ...body }, token)
  const edit = (version: number, key: number, body: object, token?: string) =>
    send(`/occurrences/${key}`, 'PUT', { version, ...body }, token)
  const del = (version: number, token?: string) =>
    send(`?version=${version}`, 'DELETE', undefined, token)
  const beforeBatch = (fn: () => void) => {
    const batch = env.DB.batch.bind(env.DB)
    vi.spyOn(env.DB, 'batch').mockImplementationOnce((statements) => {
      fn()
      return batch(statements)
    })
  }
  return { id, env, db, admin, add, items, guards, patch, split, edit, del, beforeBatch }
}

async function confirmToken(response: Response, count = 1) {
  expect(response.status).toBe(409)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  const body = (await response.json()) as { packingConfirmation: { token: string; count: number } }
  expect(body).toEqual({
    error: { code: 'packing_confirmation', message: expect.stringContaining(String(count)) },
    packingConfirmation: { token: expect.any(String), count },
  })
  expect(JSON.stringify(body)).not.toContain('秘密の品')
  return body.packingConfirmation.token
}

describe('予定変更時の持ち物', () => {
  it('単発の移動、繰り返し化、同日が重なる全回移動、単発化で先頭とチェックを保つ', async () => {
    const { add, items, patch, db, guards } = await family(null)
    add('a', 0)
    expect((await patch(1, time(second))).status).toBe(200)
    expect(items()).toEqual([{ id: 'a', k: 0, checked: 0 }])
    expect((await patch(2, { rrule: daily })).status).toBe(200)
    add('b', third)
    db.exec("UPDATE event_packing SET checked=1 WHERE id='a'")
    expect((await patch(3, time(third))).status).toBe(200)
    expect(items()).toEqual([
      { id: 'a', k: third, checked: 1 },
      { id: 'b', k: third + DAY, checked: 0 },
    ])
    const token = await confirmToken(await patch(4, { rrule: null }))
    expect(items()).toHaveLength(2)
    expect((await patch(4, { rrule: null }, token)).status).toBe(200)
    expect(items()).toEqual([{ id: 'a', k: 0, checked: 1 }])
    expect(guards()).toEqual([])
  })

  it('この回だけの変更では元のキーを保ち、取消でその回だけ消す。再設定しても復活しない', async () => {
    const { add, items, edit, del, db } = await family()
    add('a', start)
    add('b', second)
    expect((await edit(1, second, time(third))).status).toBe(200)
    const token = await confirmToken(await edit(2, second, { cancelled: true }))
    expect(items().map((x) => x.k)).toEqual([start, second])
    expect(db.prepare('SELECT kind FROM event_exceptions').get()).toEqual({ kind: 'modified' })
    await confirmToken(await del(2, token), 2)
    await confirmToken(await edit(2, start, { cancelled: true }, token))
    expect((await edit(2, second, { cancelled: true }, token)).status).toBe(200)
    expect((await edit(3, second, { title: '再開' })).status).toBe(200)
    expect(items().map((x) => x.k)).toEqual([start])
  })

  it('分割後の回へ移す。消える品が同じでも変更条件が違えば再確認し、確認直前のチェックは引き継ぐ', async () => {
    const { add, items, split, db, beforeBatch, guards } = await family()
    add('a', start)
    add('b', second)
    add('c', third)
    const fields = { ...time(second + 3600), rrule: 'FREQ=WEEKLY;COUNT=2' }
    const token = await confirmToken(await split(fields))
    expect(await confirmToken(await split({ ...fields, visibility: 'private' }, token))).not.toBe(
      token,
    )
    beforeBatch(() => db.exec("UPDATE event_packing SET checked=1 WHERE id='b'"))
    const saved = await split(fields, token)
    expect(saved.status).toBe(201)
    const { event } = (await saved.json()) as { event: { id: string } }
    expect(items()).toEqual([{ id: 'a', k: start, checked: 0 }])
    expect(items(event.id)).toEqual([{ id: 'b', k: second + 3600, checked: 1 }])
    expect(guards()).toEqual([])
  })

  it('子ども本人の非公開予定で例外用の確認だけでは短縮できず、延長しても削除品は戻らない', async () => {
    const { id, env, admin, items, add, patch, edit, del } = await family(daily, true)
    add('a', start)
    add('b', second)
    expect((await api(env, admin, `/events/${id}?version=1`, 'DELETE')).status).toBe(403)
    expect((await edit(1, second, { title: '変更' })).status).toBe(200)
    expect((await patch(2, { visibility: 'private' })).status).toBe(200)
    expect((await api(env, admin, `/events/${id}?version=3`, 'DELETE')).status).toBe(404)
    const shortened = { rrule: 'FREQ=DAILY;COUNT=1' }
    expect(await (await patch(3, shortened)).json()).toMatchObject({
      error: { code: 'split_confirm' },
    })
    const fields = { ...shortened, confirm: true }
    const token = await confirmToken(await patch(3, fields))
    expect(items()).toHaveLength(2)
    expect((await patch(3, fields, token)).status).toBe(200)
    expect((await patch(4, { rrule: daily, visibility: 'full' })).status).toBe(200)
    expect(items().map((x) => x.k)).toEqual([start])
    const stale = await confirmToken(await del(5))
    expect((await patch(5, { visibility: 'busy' })).status).toBe(200)
    const current = await confirmToken(await del(6, stale))
    expect(current).not.toBe(stale)
    expect((await del(6, current)).status).toBe(200)
    expect(items()).toEqual([])
  })

  it('確認後に同じ回の品が入れ替わったら同件数でも再確認する。直前の追加でも中断する', async () => {
    const { add, items, del, db, beforeBatch, guards } = await family()
    add('a', start)
    const token = await confirmToken(await del(1))
    db.exec("DELETE FROM event_packing WHERE id='a'")
    add('b', start)
    const changed = await confirmToken(await del(1, token))
    expect(changed).not.toBe(token)
    beforeBatch(() => add('c', start))
    expect((await del(1, changed)).status).toBe(409)
    expect(items()).toHaveLength(2)
    expect(guards()).toEqual([])
    const latest = await confirmToken(await del(1), 2)
    expect((await del(1, latest)).status).toBe(200)
    expect(items()).toEqual([])
  })

  it.each(['分割', '短縮', '取消', '削除'] as const)(
    '事前0件の%sで書込直前に追加されたら何も変更しない',
    async (mode) => {
      const { db, add, items, patch, split, edit, del, beforeBatch, guards } = await family()
      beforeBatch(() => add('a', second))
      const response = await {
        分割: () => split({ rrule: null, key: second }),
        短縮: () => patch(1, { rrule: null }),
        取消: () => edit(1, second, { cancelled: true }),
        削除: () => del(1),
      }[mode]()
      expect(response.status).toBe(409)
      expect(db.prepare('SELECT version,rrule,deleted_at FROM events').all()).toEqual([
        { version: 1, rrule: daily, deleted_at: null },
      ])
      expect(db.prepare('SELECT * FROM event_exceptions').all()).toEqual([])
      expect(items().map((x) => x.k)).toEqual([second])
      expect(guards()).toEqual([])
    },
  )

  it.each(["UPDATE members SET role='child'", 'UPDATE sessions SET revoked_at=1'])(
    '同時に権限が変われば確認済みでも削除しない（%s）',
    async (query) => {
      const { db, add, items, del, beforeBatch, guards } = await family()
      add('a', start)
      const token = await confirmToken(await del(1))
      beforeBatch(() => db.exec(query))
      expect((await del(1, token)).status).toBe(409)
      expect(items()).toHaveLength(1)
      expect(guards()).toEqual([])
    },
  )
})

describe('予定との一括更新を保護する', () => {
  afterEach(() => vi.restoreAllMocks())

  it('旧版の系列短縮・延長を拒否し、この回だけの取消も親の更新時に巻き戻す', async () => {
    const { db, env, id, add, items, guards } = await family()
    add('a', second)
    for (const rule of ['FREQ=DAILY;COUNT=1', 'FREQ=DAILY;COUNT=6']) {
      expect(() => db.prepare('UPDATE events SET rrule=?,version=version+1').run(rule)).toThrow(
        'event_packing_guard',
      )
    }
    await expect(
      env.DB.batch([
        env.DB.prepare(`INSERT INTO event_exceptions(event_id,occurrence_key,kind,created_at,updated_at)
        VALUES (?,?,'cancelled',1,1)`).bind(id, second),
        env.DB.prepare('UPDATE events SET updated_at=1,version=version+1'),
      ]),
    ).rejects.toThrow('event_packing_guard')
    expect(db.prepare('SELECT version,rrule FROM events').get()).toEqual({
      version: 1,
      rrule: daily,
    })
    expect(db.prepare('SELECT * FROM event_exceptions').all()).toEqual([])
    expect(items().map((x) => x.k)).toEqual([second])
    expect(guards()).toEqual([])
  })

  it('取消回や存在しない回に品が残っている場合は再開・再延長を止める', async () => {
    const { add, edit, patch, db, guards } = await family()
    expect((await edit(1, second, { cancelled: true })).status).toBe(200)
    add('a', second)
    expect((await edit(2, second, { title: '再開' })).status).toBe(409)
    db.prepare('UPDATE event_packing SET occurrence_key=?').run(start + 4 * DAY)
    expect((await patch(2, { rrule: 'FREQ=DAILY;COUNT=5' })).status).toBe(409)
    expect(db.prepare('SELECT version, rrule FROM events').get()).toEqual({
      version: 2,
      rrule: daily,
    })
    expect(guards()).toEqual([])
  })

  it('車の返却で版だけ進み、持ち物を変更せずに古い確認を無効にする', async () => {
    vi.spyOn(Date, 'now').mockReturnValue((start + 1800) * 1000)
    const { db, env, admin, add, patch, del, items, guards } = await family(null)
    add('a', 0)
    expect((await patch(1, { car: time(start) })).status).toBe(200)
    const token = await confirmToken(await del(2))
    const row = db.prepare('SELECT id FROM car_reservations').get()
    const returned = await api(env, admin, `/car/${row?.id}/adjust`, 'POST', {
      action: 'return',
      version: 1,
      endAt: start + 900,
    })
    expect(returned.status).toBe(200)
    expect(await confirmToken(await del(3, token))).not.toBe(token)
    expect(items()).toEqual([{ id: 'a', k: 0, checked: 0 }])
    expect(guards()).toEqual([])
  })

  it('持ち物の移動に失敗したら、予定・例外・車・買い物にも変更を残さない', async () => {
    vi.spyOn(Date, 'now').mockReturnValue((start - 3600) * 1000)
    const { db, add, patch, edit, items, guards } = await family()
    add('a', second)
    expect((await patch(1, { car: time(start) })).status).toBe(200)
    expect((await edit(2, second, { title: '変更' })).status).toBe(200)
    db.exec(`INSERT INTO kondate_shopping_items
      (family_id,id,name,unit,section,manual,checked,created_at_ms,check_clock_ms,fields_clock_ms,seq)
      SELECT id,'s-1','水','','pantry',1,0,1,1,1,1 FROM families;
      INSERT INTO event_shopping SELECT family_id,event_id,occurrence_key,'s-1' FROM event_packing;
      CREATE TRIGGER fail_move BEFORE UPDATE ON event_packing
       BEGIN SELECT RAISE(ABORT,'移動失敗'); END;`)
    const read = () =>
      ['events', 'event_exceptions', 'car_rules', 'car_reservations', 'event_shopping'].map(
        (table) => db.prepare(`SELECT * FROM ${table}`).all(),
      )
    const before = read()
    expect(before.every((rows) => rows.length)).toBe(true)
    expect((await patch(3, time(second))).status).toBe(409)
    expect(read()).toEqual(before)
    expect(items().map((x) => x.k)).toEqual([second])
    expect(guards()).toEqual([])
  })
})
