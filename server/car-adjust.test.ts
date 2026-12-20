import { api, invite, join, setup, setupFamily } from './test/login'

const hour = 3600
const day = 24 * hour
// 日本時間 2027-01-10 23:13 に、前日からの旅行の車を返す。
const today = Date.UTC(2027, 0, 9, 15) / 1000
const now = today + 23 * hour + 13 * 60
const midnight = today + day
const returned = today + 22 * hour
const trip = { startAt: today - day, endAt: midnight }

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(now * 1000)
})
afterEach(() => {
  vi.restoreAllMocks()
})

async function booking(recurring = false) {
  const { db, env } = setup()
  const owner = await setupFamily(env)
  const res = await api(env, owner, '/events', 'POST', {
    title: '家族旅行',
    ...trip,
    allDay: true,
    visibility: 'private',
    car: trip,
    ...(recurring && { rrule: 'FREQ=WEEKLY' }),
  })
  expect(res.status).toBe(201)
  const { event } = (await res.json()) as { event: { id: string } }
  const row = db.prepare('SELECT id FROM car_reservations WHERE start_at = ?').get(trip.startAt)
  const path = `/car/${row?.id}/adjust`
  const adjust = (action: string, endAt: number, version = 1, undoToken?: string) =>
    api(env, owner, path, 'POST', { action, version, endAt, undoToken })
  const read = () => db.prepare('SELECT * FROM events WHERE id = ?').get(event.id)
  return { db, env, owner, event, path, adjust, read }
}

describe('車の返却と延長', () => {
  it('終日予定の内容はそのまま、車だけ22時に返却し、古い予定編集・二重操作を拒否する', async () => {
    const { env, owner, event, adjust, read } = await booking()
    const before = read()
    const response = await adjust('return', returned)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      reservation: { eventId: event.id, startAt: trip.startAt, endAt: returned, version: 2 },
      undoToken: expect.any(String),
    })
    expect(read()).toEqual({ ...before, version: 2 })
    expect((await adjust('extend', midnight + hour)).status).toBe(409)
    expect(
      (await api(env, owner, `/events/${event.id}`, 'PATCH', { version: 1, car: trip })).status,
    ).toBe(409)
    const available = await api(env, owner, `/car?from=${returned}&to=${midnight}`)
    expect(await available.json()).toEqual({ reservations: [] })
    expect((await adjust('return', now, 2)).status).toBe(200)
  })

  it('繰り返しは利用中の1回だけ延長し、戻すと元の終了時刻になる', async () => {
    const { db, adjust } = await booking(true)
    const query = db.prepare('SELECT id, end_at, version FROM car_reservations ORDER BY start_at')
    const before = query.all()
    expect(before.length).toBeGreaterThan(1)
    const res = await adjust('extend', midnight + hour)
    expect(res.status).toBe(200)
    const { undoToken } = (await res.json()) as { undoToken: string }
    expect(query.all()).toEqual([
      { ...before[0], end_at: midnight + hour, version: 2 },
      ...before.slice(1),
    ])
    const undo = await adjust('undo', midnight, 2, undoToken)
    expect(undo.status).toBe(200)
    expect(await undo.json()).not.toHaveProperty('undoToken')
    expect(query.all()).toEqual([{ ...before[0], version: 3 }, ...before.slice(1)])
    expect((await adjust('undo', midnight, 2, undoToken)).status).toBe(409)
  })

  it('家族の非公開の予定に重なる延長は内容を隠して拒否し、ちょうど境界までは延長できる', async () => {
    const { env, owner, adjust, read } = await booking()
    const { cookie } = await join(env, await invite(env, owner))
    const limit = midnight + 30 * 60
    const next = { startAt: limit, endAt: limit + hour }
    const res = await api(env, cookie, '/events', 'POST', {
      ...next,
      title: '非公開',
      visibility: 'private',
      car: next,
    })
    expect(res.status).toBe(201)
    const before = read()
    const overlap = await adjust('extend', midnight + hour)
    expect(overlap.status).toBe(409)
    const body = (await overlap.json()) as { conflicts: Record<string, unknown>[] }
    expect(body).toMatchObject({
      error: { code: 'car_conflict' },
      conflicts: [{ ...next, mine: false }],
    })
    expect(Object.keys(body.conflicts[0]).sort()).toEqual(
      ['id', 'mine', 'label', 'startAt', 'endAt', 'reservedBy'].sort(),
    )
    expect(read()).toEqual(before)
    expect((await adjust('extend', limit)).status).toBe(200)
  })

  it('返却後の訂正・元に戻すでも、新しく入った家族の予約を守る', async () => {
    const { env, owner, adjust, read } = await booking()
    const { cookie } = await join(env, await invite(env, owner))
    const res = await adjust('return', returned)
    const { undoToken } = (await res.json()) as { undoToken: string }
    expect(
      (await api(env, cookie, '/car', 'POST', { startAt: returned, endAt: midnight })).status,
    ).toBe(201)
    expect((await adjust('return', now, 2)).status).toBe(409)
    expect((await adjust('undo', midnight, 2, undoToken)).status).toBe(409)
    expect(read()?.version).toBe(2)
  })

  it('元に戻せるのは署名した終了時刻・版で60秒以内だけ', async () => {
    const { adjust } = await booking()
    const res = await adjust('return', returned)
    const { undoToken } = (await res.json()) as { undoToken: string }
    expect((await adjust('undo', midnight + hour, 2, undoToken)).status).toBe(400)
    expect((await adjust('undo', midnight, 2, 'x'.repeat(43))).status).toBe(400)
    vi.mocked(Date.now).mockReturnValue((now + 60) * 1000)
    expect((await adjust('undo', midnight, 2, undoToken)).status).toBe(400)
  })

  it('未ログイン・予約者以外・子どもは操作できない', async () => {
    const { env, db, owner, path } = await booking()
    const { cookie } = await join(env, await invite(env, owner))
    const submit = (who: string) =>
      api(env, who, path, 'POST', { action: 'return', version: 1, endAt: returned })
    expect((await submit('')).status).toBe(401)
    expect((await submit(cookie)).status).toBe(403)
    db.exec("UPDATE members SET role = 'child' WHERE role = 'admin'")
    expect((await submit(owner)).status).toBe(403)
  })

  it('返却は今日の現在以前に限り、終了後の延長と前日分の訂正は禁止', async () => {
    const { adjust } = await booking()
    for (const t of [now + 60, returned + 1, today - 60, trip.startAt]) {
      expect((await adjust('return', t)).status).toBe(400)
    }
    expect((await adjust('extend', returned)).status).toBe(400)
    expect((await adjust('extend', trip.startAt + 7 * day + 60)).status).toBe(400)
    expect((await adjust('return', returned)).status).toBe(200)
    expect((await adjust('extend', midnight, 2)).status).toBe(400)
    vi.mocked(Date.now).mockReturnValue((midnight + 60) * 1000)
    expect((await adjust('return', midnight, 2)).status).toBe(400)
  })

  it('車だけの予約でも開始前の延長を断り、開始後の返却と取り消しができる', async () => {
    const { env } = setup()
    const owner = await setupFamily(env)
    const res = await api(env, owner, '/car', 'POST', { startAt: now + 60, endAt: midnight })
    const { reservation } = (await res.json()) as { reservation: { id: string } }
    const path = `/car/${reservation.id}/adjust`
    const extend = await api(env, owner, path, 'POST', {
      action: 'extend',
      version: 1,
      endAt: midnight + hour,
    })
    expect(extend.status).toBe(400)
    vi.mocked(Date.now).mockReturnValue((now + 120) * 1000)
    const back = await api(env, owner, path, 'POST', {
      action: 'return',
      version: 1,
      endAt: now + 120,
    })
    const { undoToken } = (await back.json()) as { undoToken: string }
    const undo = await api(env, owner, path, 'POST', {
      action: 'undo',
      version: 2,
      endAt: midnight,
      undoToken,
    })
    expect(await undo.json()).toMatchObject({
      reservation: { eventId: null, version: 3, endAt: midnight },
    })
  })
})
