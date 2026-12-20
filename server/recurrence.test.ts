import { api, invite, join, setup, setupFamily, type TestEnv } from './test/login'

/* 繰り返しの予定（PR 2-5a）：展開・この回だけの変更と取消・共有範囲・車の制限 */

const jst = (y: number, m: number, d: number, h = 0, min = 0) =>
  Date.UTC(y, m - 1, d, h - 9, min) / 1000
const H = 3600
const DAY = 24 * H

type View = Record<string, unknown> & { id: string; startAt: number; endAt: number }

async function family() {
  const s = setup()
  const admin = await setupFamily(s.env)
  const { cookie: spouse } = await join(s.env, await invite(s.env, admin))
  return { ...s, admin, spouse }
}

/** 第2土曜 8:00〜9:00 のスイミング（2027-01-09 から） */
async function swim(env: TestEnv, cookie: string, body: Record<string, unknown> = {}) {
  const res = await api(env, cookie, '/events', 'POST', {
    title: 'スイミング',
    startAt: jst(2027, 1, 9, 8),
    endAt: jst(2027, 1, 9, 9),
    visibility: 'full',
    rrule: 'FREQ=MONTHLY;BYDAY=2SA',
    ...body,
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { event: View }).event
}

async function month(env: TestEnv, cookie: string, y: number, m: number) {
  const from = jst(y, m, 1)
  const to = m === 12 ? jst(y + 1, 1, 1) : jst(y, m + 1, 1)
  const res = await api(env, cookie, `/events?from=${from}&to=${to}`)
  expect(res.status).toBe(200)
  return ((await res.json()) as { events: View[] }).events
}

describe('繰り返しの展開', () => {
  it('月ごとに、その月の回だけが出る。回の識別子は元の始まりの時刻', async () => {
    const { env, admin } = await family()
    const ev = await swim(env, admin)
    expect(ev).toMatchObject({ rrule: 'FREQ=MONTHLY;BYDAY=2SA', occurrenceKey: null })
    const feb = await month(env, admin, 2027, 2)
    expect(feb).toHaveLength(1)
    expect(feb[0]).toMatchObject({
      id: ev.id,
      startAt: jst(2027, 2, 13, 8),
      occurrenceKey: jst(2027, 2, 13, 8),
      title: 'スイミング',
    })
  })

  it('終わりの日の後の月には出ない', async () => {
    const { env, admin } = await family()
    await swim(env, admin, { rrule: 'FREQ=MONTHLY;BYDAY=2SA;UNTIL=20270228' })
    expect(await month(env, admin, 2027, 2)).toHaveLength(1)
    expect(await month(env, admin, 2027, 3)).toEqual([])
  })

  it('扱わない規則は 400', async () => {
    const { env, admin } = await family()
    const res = await api(env, admin, '/events', 'POST', {
      title: 'x',
      startAt: jst(2027, 1, 9, 8),
      endAt: jst(2027, 1, 9, 9),
      visibility: 'full',
      rrule: 'FREQ=HOURLY',
    })
    expect(res.status).toBe(400)
  })
})

describe('この回だけ', () => {
  it('取り消した回は出ず、ほかの回は残る。版が進む', async () => {
    const { env, admin } = await family()
    const ev = await swim(env, admin)
    const key = jst(2027, 2, 13, 8)
    const res = await api(env, admin, `/events/${ev.id}/occurrences/${key}`, 'PUT', {
      version: 1,
      cancelled: true,
    })
    expect(await res.json()).toEqual({ ok: true, version: 2 })
    expect(await month(env, admin, 2027, 2)).toEqual([])
    expect(await month(env, admin, 2027, 3)).toHaveLength(1)
  })

  it('件名だけの変更は、元の時刻のまま', async () => {
    const { env, admin } = await family()
    const ev = await swim(env, admin)
    const key = jst(2027, 2, 13, 8)
    await api(env, admin, `/events/${ev.id}/occurrences/${key}`, 'PUT', {
      version: 1,
      title: 'スイミング（発表会）',
    })
    const [occ] = await month(env, admin, 2027, 2)
    expect(occ).toMatchObject({ title: 'スイミング（発表会）', startAt: key, endAt: key + H })
    expect((await month(env, admin, 2027, 3))[0]).toMatchObject({ title: 'スイミング' })
  })

  it('開始だけを変えると、元の長さで終わりも決まる。逆転は 400 で保存しない', async () => {
    const { env, admin, db } = await family()
    const ev = await swim(env, admin)
    const key = jst(2027, 2, 13, 8)
    const bad = await api(env, admin, `/events/${ev.id}/occurrences/${key}`, 'PUT', {
      version: 1,
      startAt: key + 2 * H,
      endAt: key + H,
    })
    expect(bad.status).toBe(400)
    expect(db.prepare('SELECT count(*) AS n FROM event_exceptions').get()).toEqual({ n: 0 })
    await api(env, admin, `/events/${ev.id}/occurrences/${key}`, 'PUT', {
      version: 1,
      startAt: key + 2 * H,
    })
    expect((await month(env, admin, 2027, 2))[0]).toMatchObject({
      startAt: key + 2 * H,
      endAt: key + 3 * H,
      occurrenceKey: key,
    })
  })

  it('月末の回を翌月の初めに動かすと、翌月の表示に出て、元の月からは消える', async () => {
    const { env, admin } = await family()
    // 毎月最終金曜 19:00〜20:00（2027-01-29 から）
    const ev = await swim(env, admin, {
      startAt: jst(2027, 1, 29, 19),
      endAt: jst(2027, 1, 29, 20),
      rrule: 'FREQ=MONTHLY;BYDAY=-1FR',
    })
    const key = jst(2027, 1, 29, 19)
    await api(env, admin, `/events/${ev.id}/occurrences/${key}`, 'PUT', {
      version: 1,
      startAt: jst(2027, 2, 1, 19),
    })
    expect(await month(env, admin, 2027, 1)).toEqual([])
    const feb = await month(env, admin, 2027, 2)
    expect(feb.map((e) => e.startAt)).toEqual([jst(2027, 2, 1, 19), jst(2027, 2, 26, 19)])
    expect(feb[0]?.occurrenceKey).toBe(key)
  })

  it('無い回・古い版・家族の予定は変えられない', async () => {
    const { env, admin, spouse } = await family()
    const ev = await swim(env, admin)
    const key = jst(2027, 2, 13, 8)
    const path = (k: number) => `/events/${ev.id}/occurrences/${k}`
    expect(
      (await api(env, admin, path(key + DAY), 'PUT', { version: 1, cancelled: true })).status,
    ).toBe(404)
    expect((await api(env, admin, path(key), 'PUT', { version: 9, cancelled: true })).status).toBe(
      409,
    )
    expect((await api(env, spouse, path(key), 'PUT', { version: 1, cancelled: true })).status).toBe(
      403,
    )
  })
})

describe('共有範囲と車', () => {
  it('家族には回の識別子・規則を出さない。時間帯のみは時間だけ', async () => {
    const { env, admin, spouse } = await family()
    const ev = await swim(env, admin, { visibility: 'busy' })
    const key = jst(2027, 1, 9, 8)
    // 動かした回の元の時刻（識別子）が家族に漏れないこと
    await api(env, admin, `/events/${ev.id}/occurrences/${key}`, 'PUT', {
      version: 1,
      startAt: key + 3 * H,
    })
    const theirs = await month(env, spouse, 2027, 1)
    expect(theirs).toEqual([
      {
        id: ev.id,
        mine: false,
        visibility: 'busy',
        allDay: false,
        startAt: key + 3 * H,
        endAt: key + 4 * H,
      },
    ])
    const full = await swim(env, admin, { title: '水泳教室' })
    const text = JSON.stringify(await month(env, spouse, 2027, 3))
    expect(text).toContain('水泳教室')
    expect(text).not.toContain('FREQ=')
    expect(text).not.toContain('occurrenceKey')
    expect(full.id).toBeTruthy()
  })

  it('非公開の繰り返しは、家族にどの月も出ない', async () => {
    const { env, admin, spouse } = await family()
    await swim(env, admin, { visibility: 'private' })
    for (const m of [1, 2, 3]) expect(await month(env, spouse, 2027, m)).toEqual([])
  })

  it('単発の車の付いた予定を繰り返しにすると、単発の車は外れる', async () => {
    const { env, admin, db } = await family()
    const once = await api(env, admin, '/events', 'POST', {
      title: 'x',
      startAt: jst(2027, 1, 9, 8),
      endAt: jst(2027, 1, 9, 9),
      visibility: 'full',
      car: { startAt: jst(2027, 1, 9, 7), endAt: jst(2027, 1, 9, 10) },
    })
    const { event } = (await once.json()) as { event: View }
    const ok = await api(env, admin, `/events/${event.id}`, 'PATCH', {
      version: 1,
      rrule: 'FREQ=WEEKLY',
    })
    expect(ok.status).toBe(200)
    expect(((await ok.json()) as { event: View }).event).toMatchObject({
      rrule: 'FREQ=WEEKLY',
      car: null,
      carRule: null,
    })
    expect(db.prepare('SELECT status FROM car_reservations').get()).toEqual({
      status: 'cancelled',
    })
  })

  it('繰り返しを「すべて」消すと、どの月にも出ない', async () => {
    const { env, admin } = await family()
    const ev = await swim(env, admin)
    expect((await api(env, admin, `/events/${ev.id}?version=1`, 'DELETE')).status).toBe(200)
    expect(await month(env, admin, 2027, 2)).toEqual([])
  })
})

describe('車の時刻を調整した回', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each(['return', 'extend'])(
    '車を %s した後、予定の件名だけを変えても調整が消えない',
    async (action) => {
      const key = jst(2027, 2, 13)
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime((key + 23 * H) * 1000)
      const { env, admin, db } = await family()
      const startAt = jst(2027, 1, 9)
      const ev = await swim(env, admin, {
        startAt,
        endAt: startAt + DAY,
        allDay: true,
        car: { startAt, endAt: startAt + DAY },
      })
      const car = () =>
        db
          .prepare(
            "SELECT id,event_id AS eventId,end_at AS endAt FROM car_reservations WHERE occurrence_key = ? AND status='active'",
          )
          .get(key) as { id: string; endAt: number }
      const id = car().id
      const endAt = key + (action === 'return' ? 22 : 25) * H
      expect(
        (await api(env, admin, `/car/${id}/adjust`, 'POST', { version: 1, action, endAt })).status,
      ).toBe(200)
      const path = `/events/${ev.id}`
      expect(
        (
          await api(env, admin, `${path}/occurrences/${key}`, 'PUT', {
            version: 2,
            title: '変更',
            car: true,
            startAt: key,
            endAt: key + DAY,
          })
        ).status,
      ).toBe(200)
      expect(car()).toEqual({ id, eventId: ev.id, endAt })
      const split = await api(env, admin, `${path}/split`, 'POST', {
        version: 3,
        key,
        title: '新しい件名',
        car: { startAt: key, endAt: key + DAY },
      })
      expect(split.status).toBe(201)
      const { event } = (await split.json()) as { event: View }
      expect(car()).toEqual({ id, eventId: event.id, endAt })
      expect(event).toMatchObject({ startAt: key, endAt: key + DAY, allDay: true })
    },
  )
})
