import { api, invite, join, setup, setupFamily, type TestEnv } from './test/login'

/* 車の予約（server/car/*・server/events/routes.ts の車の部分。architecture.md の 3.4・4.1） */

// 2027-01-10 14:00（日本時間）
const T = Date.UTC(2027, 0, 10, 5, 0) / 1000
const M = 60
const H = 3600

type Json = Record<string, unknown>

async function family() {
  const s = setup()
  const admin = await setupFamily(s.env)
  const { cookie: spouse } = await join(s.env, await invite(s.env, admin))
  return { ...s, admin, spouse }
}

/** スイミング 14:00〜15:00 に、車 13:30〜15:30 を付けて作る */
async function swimming(env: TestEnv, cookie: string, body: Json = {}) {
  return api(env, cookie, '/events', 'POST', {
    title: 'スイミング',
    location: 'ひみつのプール',
    startAt: T,
    endAt: T + H,
    visibility: 'full',
    car: { startAt: T - 30 * M, endAt: T + H + 30 * M },
    ...body,
  })
}

async function cars(env: TestEnv, cookie: string) {
  const res = await api(env, cookie, `/car?from=${T - 24 * H}&to=${T + 24 * H}`)
  expect(res.status).toBe(200)
  return ((await res.json()) as { reservations: Json[] }).reservations
}

function count(db: ReturnType<typeof setup>['db'], sql: string) {
  return (db.prepare(sql).get() as { n: number }).n
}

describe('重なりの判定（境界）', () => {
  it('15:30 終わりの予約に、15:00 開始は重なり、15:30 開始は重ならない', async () => {
    const { env, admin, spouse } = await family()
    expect((await swimming(env, admin)).status).toBe(201)
    const at15 = await api(env, spouse, '/car', 'POST', { startAt: T + H, endAt: T + 2 * H })
    expect(at15.status).toBe(409)
    const at1530 = await api(env, spouse, '/car', 'POST', {
      startAt: T + H + 30 * M,
      endAt: T + 3 * H,
    })
    expect(at1530.status).toBe(201)
    // 前側の境界：13:30 終わりも重ならない
    const before = await api(env, spouse, '/car', 'POST', { startAt: T - 2 * H, endAt: T - 30 * M })
    expect(before.status).toBe(201)
  })

  it('長さ0・逆転・分にそろっていない時刻は 400 で、何も書かない', async () => {
    const { env, admin, db } = await family()
    for (const t of [
      { startAt: T, endAt: T },
      { startAt: T + H, endAt: T },
      { startAt: T + 1, endAt: T + H },
    ]) {
      expect((await api(env, admin, '/car', 'POST', t)).status).toBe(400)
      expect((await swimming(env, admin, { car: t })).status).toBe(400)
    }
    expect(count(db, 'SELECT count(*) AS n FROM car_reservations')).toBe(0)
    expect(count(db, 'SELECT count(*) AS n FROM events')).toBe(0)
  })
})

describe('家族に見せる項目', () => {
  it('非公開の予定の車も、家族には時間・定型文・予約者だけ。一覧と 409 で同じ形', async () => {
    const { env, admin, spouse } = await family()
    const made = await swimming(env, admin, { visibility: 'private' })
    const { event } = (await made.json()) as { event: Json }
    // 本人には、予定に車が付いて返る
    expect(event.car).toMatchObject({ startAt: T - 30 * M, endAt: T + H + 30 * M })

    const listed = await cars(env, spouse)
    expect(listed).toHaveLength(1)
    expect(Object.keys(listed[0] ?? {}).sort()).toEqual(
      ['endAt', 'id', 'label', 'mine', 'reservedBy', 'startAt'].sort(),
    )
    expect(listed[0]).toMatchObject({ label: '車の予約あり', mine: false })

    const res = await api(env, spouse, '/car', 'POST', { startAt: T, endAt: T + H })
    expect(res.status).toBe(409)
    const body = (await res.json()) as { conflicts: Json[] }
    expect(body.conflicts).toEqual(listed)

    for (const text of [JSON.stringify(listed), JSON.stringify(body)]) {
      for (const s of ['スイミング', 'ひみつのプール', String(event.id), 'occurrence', 'eventId']) {
        expect(text).not.toContain(s)
      }
    }
    // 予定そのものは家族に見えないまま
    const evs = await api(env, spouse, `/events?from=${T - H}&to=${T + 2 * H}`)
    expect(((await evs.json()) as { events: unknown[] }).events).toEqual([])
  })

  it('内容まで共有の予定でも、家族の予定の応答に車との対応は出ない', async () => {
    const { env, admin, spouse } = await family()
    await swimming(env, admin)
    const evs = await api(env, spouse, `/events?from=${T - H}&to=${T + 2 * H}`)
    const text = await evs.text()
    expect(text).toContain('スイミング')
    expect(text).not.toContain('"car"')
  })
})

describe('予定と予約を一緒に保存する', () => {
  it('車が重なれば 409 で、予定も予約も残さない。車なしなら予定だけ保存できる', async () => {
    const { env, admin, spouse, db } = await family()
    await swimming(env, admin)
    const res = await swimming(env, spouse, { title: 'はなの買い出し' })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('car_conflict')
    expect(count(db, "SELECT count(*) AS n FROM events WHERE title = 'はなの買い出し'")).toBe(0)
    expect(count(db, 'SELECT count(*) AS n FROM car_reservations')).toBe(1)
    // 「車を予約せず予定だけ保存」
    const only = await swimming(env, spouse, { title: 'はなの買い出し', car: null })
    expect(only.status).toBe(201)
    expect(count(db, 'SELECT count(*) AS n FROM car_reservations')).toBe(1)
  })

  it('予定の版が不一致なら、予定と予約の両方の時刻・版が変わらない', async () => {
    const { env, admin, db } = await family()
    const { event } = (await (await swimming(env, admin)).json()) as { event: Json }
    await api(env, admin, `/events/${event.id}`, 'PATCH', { version: 1, title: '先の変更' })
    const before = db.prepare('SELECT start_at, end_at, version FROM car_reservations').get()
    const res = await api(env, admin, `/events/${event.id}`, 'PATCH', {
      version: 1,
      startAt: T + 2 * H,
      endAt: T + 3 * H,
      car: { startAt: T + 2 * H, endAt: T + 3 * H },
    })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('conflict')
    expect(db.prepare('SELECT start_at, end_at, version FROM car_reservations').get()).toEqual(
      before,
    )
    expect(db.prepare('SELECT start_at, version FROM events').get()).toEqual({
      start_at: T,
      version: 2,
    })
  })

  it('予約の移動が重なれば、予定の時刻・版・対象の家族も変わらない', async () => {
    const { env, admin, spouse, db } = await family()
    const { event } = (await (await swimming(env, admin)).json()) as { event: Json }
    expect(
      (await api(env, spouse, '/car', 'POST', { startAt: T + 3 * H, endAt: T + 4 * H })).status,
    ).toBe(201)
    const res = await api(env, admin, `/events/${event.id}`, 'PATCH', {
      version: 1,
      startAt: T + 3 * H,
      endAt: T + 4 * H,
      memberIds: [],
      car: { startAt: T + 3 * H, endAt: T + 4 * H },
    })
    expect(res.status).toBe(409)
    const body = (await res.json()) as { error: { code: string }; conflicts: Json[] }
    expect(body.error.code).toBe('car_conflict')
    expect(body.conflicts).toHaveLength(1)
    expect(db.prepare('SELECT start_at, version FROM events').get()).toEqual({
      start_at: T,
      version: 1,
    })
    expect(
      db.prepare('SELECT start_at, version FROM car_reservations WHERE event_id IS NOT NULL').get(),
    ).toEqual({ start_at: T - 30 * M, version: 1 })
  })

  it('予定を動かすと予約も動く。自分の予約とは重ならない扱い', async () => {
    const { env, admin } = await family()
    const { event } = (await (await swimming(env, admin)).json()) as { event: Json }
    const res = await api(env, admin, `/events/${event.id}`, 'PATCH', {
      version: 1,
      startAt: T + 30 * M,
      endAt: T + H + 30 * M,
      car: { startAt: T, endAt: T + 2 * H },
    })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { event: Json }).event).toMatchObject({
      version: 2,
      car: { startAt: T, endAt: T + 2 * H, version: 2 },
    })
  })

  it('車を外すと取り消し、付け直すと同じ行を使い直す。予定を消すと予約も消える', async () => {
    const { env, admin, db } = await family()
    const { event } = (await (await swimming(env, admin)).json()) as { event: Json }
    const off = await api(env, admin, `/events/${event.id}`, 'PATCH', { version: 1, car: null })
    expect(((await off.json()) as { event: Json }).event.car).toBeNull()
    expect(await cars(env, admin)).toEqual([])
    const on = await api(env, admin, `/events/${event.id}`, 'PATCH', {
      version: 2,
      car: { startAt: T, endAt: T + H },
    })
    expect(on.status).toBe(200)
    expect(count(db, 'SELECT count(*) AS n FROM car_reservations')).toBe(1)
    expect(await cars(env, admin)).toHaveLength(1)
    expect((await api(env, admin, `/events/${event.id}?version=3`, 'DELETE')).status).toBe(200)
    expect(await cars(env, admin)).toEqual([])
    expect(db.prepare('SELECT status FROM car_reservations').get()).toEqual({
      status: 'cancelled',
    })
  })
})

describe('予定に紐づかない予約', () => {
  it('本人は動かせ・消せる。家族は 403。予定に付けた車はここから変えられない', async () => {
    const { env, admin, spouse } = await family()
    const made = await api(env, spouse, '/car', 'POST', { startAt: T, endAt: T + H })
    const { reservation } = (await made.json()) as { reservation: Json }
    expect(reservation).toMatchObject({ mine: true, eventId: null, version: 1 })
    const path = `/car/${reservation.id}`
    expect(
      (await api(env, admin, path, 'PATCH', { version: 1, startAt: T, endAt: T + 2 * H })).status,
    ).toBe(403)
    const moved = await api(env, spouse, path, 'PATCH', {
      version: 1,
      startAt: T,
      endAt: T + 2 * H,
    })
    expect(((await moved.json()) as { reservation: Json }).reservation).toMatchObject({
      endAt: T + 2 * H,
      version: 2,
    })
    expect((await api(env, spouse, `${path}?version=1`, 'DELETE')).status).toBe(409)
    expect((await api(env, spouse, `${path}?version=2`, 'DELETE')).status).toBe(200)

    const { event } = (await (await swimming(env, admin)).json()) as { event: Json }
    const linked = (event.car as Json).id
    expect(
      (await api(env, admin, `/car/${linked}`, 'PATCH', { version: 1, startAt: T, endAt: T + H }))
        .status,
    ).toBe(400)
  })

  it('動かす先が重なれば 409 で、元の枠は失わない', async () => {
    const { env, admin, spouse } = await family()
    const a = (await (
      await api(env, admin, '/car', 'POST', { startAt: T, endAt: T + H })
    ).json()) as {
      reservation: Json
    }
    await api(env, spouse, '/car', 'POST', { startAt: T + 2 * H, endAt: T + 3 * H })
    const res = await api(env, admin, `/car/${a.reservation.id}`, 'PATCH', {
      version: 1,
      startAt: T + 2 * H,
      endAt: T + 3 * H,
    })
    expect(res.status).toBe(409)
    expect((await cars(env, admin)).map((r) => r.startAt)).toEqual([T, T + 2 * H])
  })

  it('応答は Cache-Control: no-store。ログインしていなければ 401', async () => {
    const { env, admin } = await family()
    expect((await api(env, admin, `/car?from=${T}&to=${T + H}`)).headers.get('cache-control')).toBe(
      'no-store',
    )
    expect((await api(env, '', `/car?from=${T}&to=${T + H}`)).status).toBe(401)
  })
})
