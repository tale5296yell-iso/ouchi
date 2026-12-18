import { api, invite, join, setup, setupFamily, type TestEnv } from './test/login'

const path = '/home/schedule'
const hour = 3600
const day = 24 * hour
const midnight = Date.parse('2027-01-10T00:00:00+09:00') / 1000
const start = midnight + 10 * hour
const slot = { startAt: start, endAt: start + hour }
const car = { startAt: start - 1800, endAt: start + 5400 }
const daily = 'FREQ=DAILY;COUNT=4'

beforeEach(() => {
  // UTC ではまだ前日。繰り返しの予約が作られるよう最初の回より前に固定する。
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime((midnight + hour) * 1000)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function family() {
  const { env, db } = setup()
  const admin = await setupFamily(env)
  const { cookie: adult } = await join(env, await invite(env, admin))
  return { env, db, admin, adult }
}

async function create(env: TestEnv, cookie: string, fields: Record<string, unknown> = {}) {
  const res = await api(env, cookie, '/events', 'POST', {
    title: '習い事',
    visibility: 'full',
    ...slot,
    car,
    ...fields,
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { event: { id: string } }).event.id
}

async function changeOccurrence(
  env: TestEnv,
  cookie: string,
  id: string,
  key: number,
  fields: Record<string, unknown>,
) {
  const res = await api(env, cookie, `/events/${id}/occurrences/${key}`, 'PUT', {
    version: 1,
    ...fields,
  })
  expect(res.status).toBe(200)
}

type Schedule = {
  viewer: { userId: string; memberId: string; familyId: string }
  events: { id?: string; title?: string; startAt: number }[]
  cars: { startAt: number }[]
  pairs: { eventIndex: number; carIndex: number }[]
}

// test/d1 の batch は書き込み専用。読み取りの1回だけ同じ SQLite で全行を返す。
const readAll = (stmts: D1PreparedStatement[]) => Promise.all(stmts.map((s) => s.all()))
async function schedule(env: TestEnv, cookie: string, query = '') {
  const batch = vi.spyOn(env.DB, 'batch').mockImplementationOnce(readAll)
  const res = await api(env, cookie, path + query)
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('no-store')
  expect(batch).toHaveBeenCalledTimes(1)
  expect(batch.mock.calls[0][0].length).toBeLessThanOrEqual(5)
  batch.mockRestore()
  return (await res.json()) as Schedule
}

describe('ホームの予定と車の対応', () => {
  it('認証した所属だけを使う。未認証・未所属なら拒否し、失敗時も保存させない', async () => {
    const { env, db, admin, adult } = await family()
    await create(env, admin)
    const { viewer } = await schedule(env, admin)
    const me = (await (await api(env, admin, '/me')).json()) as {
      user: { id: string }
      member: { id: string; family: { id: string } }
    }
    expect(viewer).toEqual({
      userId: me.user.id,
      memberId: me.member.id,
      familyId: me.member.family.id,
    })
    db.exec(`INSERT INTO families VALUES ('other','別の家族','Asia/Tokyo',0,0);
      UPDATE members SET family_id = 'other' WHERE role = 'adult'`)
    const other = await schedule(env, adult, `?familyId=${viewer.familyId}&userId=${viewer.userId}`)
    expect(other).toMatchObject({ viewer: { familyId: 'other' }, events: [], cars: [], pairs: [] })
    db.exec("UPDATE members SET deleted_at = 1 WHERE role = 'adult'")
    for (const [cookie, status] of [
      ['', 401],
      [adult, 403],
    ] as const) {
      const res = await api(env, cookie, path)
      expect(res.status).toBe(status)
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
  })

  it('認証から予定の読み取りまでに役割が変わっていたら何も見せない', async () => {
    const { env, db, admin, adult } = await family()
    await create(env, admin)
    vi.spyOn(env.DB, 'batch').mockImplementationOnce((stmts) => {
      db.exec("UPDATE members SET role='child' WHERE role='adult'")
      return readAll(stmts)
    })
    const res = await api(env, adult, path)
    expect(res.status).toBe(403)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.text()).not.toContain('習い事')
  })

  it('繰り返しの回を増やしても問い合わせ数は一定', async () => {
    const { env, admin, adult } = await family()
    const prepare = vi.spyOn(env.DB, 'prepare')
    await schedule(env, adult)
    const count = prepare.mock.calls.length
    for (let i = 0; i < 12; i++) {
      await create(env, admin, { title: `教室${i}`, rrule: daily, car: null })
    }
    prepare.mockClear()
    expect((await schedule(env, adult)).events).toHaveLength(24)
    expect(prepare).toHaveBeenCalledTimes(count)
  })

  it('本人と内容共有の大人だけが対応を見る。対象者や管理者でも時間帯のみ・非公開では単独予約と同じ応答', async () => {
    const { env, db, admin, adult } = await family()
    const { viewer } = await schedule(env, admin)
    const id = await create(env, adult, { memberIds: [viewer.memberId] })
    const shared = await schedule(env, admin)
    expect(shared).toMatchObject({
      date: '2027-01-10',
      viewer,
      events: [{ title: '習い事', memberIds: [viewer.memberId] }],
      cars: [car],
      pairs: [{ eventIndex: 0, carIndex: 0 }],
    })
    expect(JSON.stringify(shared)).not.toContain(id)
    expect(JSON.stringify(shared)).not.toMatch(/version|occurrenceKey|rrule|carRule|eventId/)
    db.exec("UPDATE members SET role = 'child' WHERE role = 'admin'")
    expect(await schedule(env, admin)).toEqual({ ...shared, pairs: [] })
    db.exec("UPDATE members SET role = 'admin' WHERE role = 'child'")
    for (const visibility of ['full', 'busy', 'private']) {
      db.prepare('UPDATE events SET visibility = ?').run(visibility)
      const mine = await schedule(env, adult)
      expect(mine).toMatchObject({
        events: [{ id, recurring: false, title: '習い事' }],
        pairs: shared.pairs,
      })
      if (visibility === 'full') continue
      const hidden = await schedule(env, admin)
      expect(hidden.events).toEqual(
        visibility === 'private'
          ? []
          : [{ ...slot, visibility: 'busy', mine: false, allDay: false }],
      )
      expect(hidden.pairs).toEqual([])
      db.exec('UPDATE car_reservations SET event_id = NULL, occurrence_key = NULL')
      expect(await schedule(env, admin)).toEqual(hidden)
      db.prepare('UPDATE car_reservations SET event_id = ?, occurrence_key = 0').run(id)
    }
  })

  it('明後日の回を今日に移しても元のキーで照合する。同時刻の別予定と混ぜず、元の日時を漏らさない', async () => {
    const { env, adult, admin } = await family()
    const id = await create(env, admin, { rrule: daily })
    const key = start + 2 * day
    const moved = start + 4 * hour
    await changeOccurrence(env, admin, id, key, {
      title: '変更した回',
      startAt: moved,
    })
    await create(env, admin, {
      title: '同時刻の別予定',
      startAt: moved,
      endAt: moved + hour,
      car: null,
    })
    const shared = await schedule(env, adult)
    const { events, cars, pairs } = shared
    expect(events).toHaveLength(4)
    expect(
      pairs.map(({ eventIndex: i, carIndex: j }) => [events[i].title, cars[j].startAt]),
    ).toEqual([
      ['習い事', car.startAt],
      ['変更した回', moved - 1800],
      ['習い事', car.startAt + day],
    ])
    for (const value of [id, String(key), 'rrule', 'occurrenceKey', 'recurring', 'version'])
      expect(JSON.stringify(shared)).not.toContain(value)
    expect((await schedule(env, admin)).events).toContainEqual(
      expect.objectContaining({ id, recurring: true }),
    )
  })

  it('分割後の回は新しい予定だけに対応し、取り消した回や範囲外へ移した回は消える', async () => {
    const { env, admin, adult } = await family()
    const id = await create(env, admin, { rrule: daily })
    const key = start + day
    const res = await api(env, admin, `/events/${id}/split`, 'POST', {
      version: 1,
      key,
      title: '新しい教室',
      rrule: daily,
    })
    expect(res.status).toBe(201)
    const split = await schedule(env, admin)
    expect(split.events).toMatchObject([{ id }, { title: '新しい教室' }])
    expect(split.pairs).toEqual([
      { eventIndex: 0, carIndex: 0 },
      { eventIndex: 1, carIndex: 1 },
    ])
    const next = split.events[1].id
    if (!next) throw new Error('分割後の予定がありません')
    expect(next).not.toBe(id)
    await changeOccurrence(env, admin, next, key, {
      cancelled: true,
    })
    await changeOccurrence(env, admin, id, start, {
      version: 2,
      startAt: start + 5 * day,
    })
    expect(await schedule(env, adult)).toMatchObject({ events: [], cars: [], pairs: [] })
  })

  it('車なしの回・競合中・予約者が異なる枠・未作成は組にしない', async () => {
    const { env, db, admin, adult } = await family()
    const id = await create(env, admin, { rrule: daily })
    db.prepare('INSERT INTO car_exceptions VALUES (?, ?, 0)').run(id, start)
    db.prepare("UPDATE car_reservations SET status='conflict' WHERE occurrence_key=?").run(
      start + day,
    )
    const shared = await schedule(env, adult)
    expect(shared.events).toHaveLength(2)
    expect(shared.cars).toHaveLength(1)
    expect(shared.pairs).toEqual([])
    db.exec(`DELETE FROM car_exceptions;
      UPDATE car_reservations SET user_id = (SELECT user_id FROM members WHERE role='adult')`)
    expect((await schedule(env, admin)).pairs).toEqual([])
    db.exec('DELETE FROM car_reservations')
    expect(await schedule(env, adult)).toMatchObject({ cars: [], pairs: [] })
  })

  it('この回だけを延ばした予約は、開始から7日を超えていても消さない', async () => {
    const { env, admin, adult } = await family()
    const id = await create(env, admin, { rrule: 'FREQ=WEEKLY' })
    await changeOccurrence(env, admin, id, start, { startAt: start - 8 * day, endAt: slot.endAt })
    expect(await schedule(env, adult)).toMatchObject({
      events: [{ startAt: start - 8 * day }],
      cars: [{ startAt: car.startAt - 8 * day, endAt: car.endAt }],
      pairs: [{ eventIndex: 0, carIndex: 0 }],
    })
  })

  it('日本時間の2日間で照合し、0時で終わる前日の枠と明後日の開始は含めない', async () => {
    const { env, admin, adult } = await family()
    const cross = { startAt: midnight + day - 1200, endAt: midnight + day + 5400 }
    const event = { startAt: midnight + day + 600, endAt: midnight + day + hour }
    await create(env, admin, { ...event, car: cross })
    for (const t of [midnight - hour, midnight + 2 * day]) {
      const range = { startAt: t, endAt: t + hour }
      await create(env, admin, { ...range, car: range })
    }
    expect(await schedule(env, adult, '?from=0&to=1')).toMatchObject({
      date: '2027-01-10',
      events: [event],
      cars: [cross],
      pairs: [{ eventIndex: 0, carIndex: 0 }],
    })
  })
})
