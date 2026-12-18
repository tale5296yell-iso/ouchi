import { extendCarRules } from './car/cron'
import { HORIZON } from './car/rules'
import { nowSec } from './lib/crypto'
import { api, invite, join, setup, setupFamily, type TestEnv } from './test/login'

/* 繰り返しの予定の車（PR 2-5c。architecture.md の 3.4 の「繰り返しの予定の車」） */

const jst = (y: number, m: number, d: number, h = 0, min = 0) =>
  Date.UTC(y, m - 1, d, h - 9, min) / 1000
const H = 3600
const M = 60
const DAY = 24 * H
const WEEK = 7 * DAY

// 毎週水曜 16:00〜17:00 のスイミング、車は前後30分。今から2週あと以降の水曜から
const now0 = nowSec()
const firstWed = (() => {
  let t = jst(2027, 1, 6, 16)
  while (t < now0 + 2 * WEEK) t += WEEK
  return t
})()

type Json = Record<string, unknown>

async function family() {
  const s = setup()
  const admin = await setupFamily(s.env)
  const { cookie: spouse } = await join(s.env, await invite(s.env, admin))
  return { ...s, admin, spouse }
}

async function swim(env: TestEnv, cookie: string, body: Json = {}) {
  const res = await api(env, cookie, '/events', 'POST', {
    title: 'スイミング',
    startAt: firstWed,
    endAt: firstWed + H,
    visibility: 'private',
    rrule: 'FREQ=WEEKLY',
    car: { startAt: firstWed - 30 * M, endAt: firstWed + H + 30 * M },
    ...body,
  })
  expect(res.status).toBe(201)
  return (await res.json()) as { event: Json & { id: string }; carConflicts: number }
}

function rows(db: ReturnType<typeof setup>['db'], status?: string) {
  return db
    .prepare(
      `SELECT occurrence_key AS k, start_at AS s, end_at AS e, status FROM car_reservations
        WHERE event_id IS NOT NULL ${status ? 'AND status = ?' : ''} ORDER BY occurrence_key`,
    )
    .all(...(status ? [status] : [])) as { k: number; s: number; e: number; status: string }[]
}

async function cars(env: TestEnv, cookie: string, from: number, to: number) {
  const res = await api(env, cookie, `/car?from=${from}&to=${to}`)
  return ((await res.json()) as { reservations: Json[] }).reservations
}

describe('行の作成', () => {
  it('6か月先までの回だけ、前後30分の予約の行を作る。家族には時間と予約者だけ', async () => {
    const { env, admin, spouse, db } = await family()
    const { event, carConflicts } = await swim(env, admin)
    expect(carConflicts).toBe(0)
    expect(event).toMatchObject({ carRule: { beforeMin: 30, afterMin: 30 } })
    const all = rows(db, 'active')
    expect(all[0]).toEqual({
      k: firstWed,
      s: firstWed - 30 * M,
      e: firstWed + H + 30 * M,
      status: 'active',
    })
    expect(all.every((r) => r.k < now0 + HORIZON + DAY)).toBe(true)
    expect(all.length).toBeGreaterThan(20)
    const listed = await cars(env, spouse, firstWed - DAY, firstWed + DAY)
    expect(listed).toHaveLength(1)
    const text = JSON.stringify(listed)
    for (const s of ['スイミング', event.id, String(firstWed)]) expect(text).not.toContain(s)
  })

  it('ほかの予約と重なる回は conflict にし、家族の一覧に出さず、本人の一覧に出す', async () => {
    const { env, admin, spouse, db } = await family()
    // はなが2回目の水曜 15:00〜16:00 に車を予約済み
    expect(
      (
        await api(env, spouse, '/car', 'POST', {
          startAt: firstWed + WEEK - H,
          endAt: firstWed + WEEK,
        })
      ).status,
    ).toBe(201)
    const { carConflicts } = await swim(env, admin)
    expect(carConflicts).toBe(1)
    expect(rows(db, 'conflict').map((r) => r.k)).toEqual([firstWed + WEEK])
    // 家族の一覧には確定の枠だけ（はなの予約1件）
    const listed = await cars(env, spouse, firstWed + WEEK - DAY, firstWed + WEEK + DAY)
    expect(listed).toHaveLength(1)
    const mine = await api(env, admin, '/car/conflicts')
    expect(((await mine.json()) as { conflicts: Json[] }).conflicts).toEqual([
      expect.objectContaining({ occurrenceKey: firstWed + WEEK, title: 'スイミング' }),
    ])
    // はなには、ほかの人の conflict の回は見えない
    const theirs = await api(env, spouse, '/car/conflicts')
    expect(((await theirs.json()) as { conflicts: Json[] }).conflicts).toEqual([])
  })
})

describe('重なった回の解消', () => {
  async function withConflict() {
    const f = await family()
    await api(f.env, f.spouse, '/car', 'POST', {
      startAt: firstWed + WEEK - H,
      endAt: firstWed + WEEK,
    })
    await swim(f.env, f.admin)
    const res = await api(f.env, f.admin, '/car/conflicts')
    const [conflict] = ((await res.json()) as { conflicts: (Json & { id: string })[] }).conflicts
    return { ...f, conflict: conflict as Json & { id: string; version: number } }
  }

  it('空いた時間へ動かすと確定する。重なる時間なら 409 で conflict のまま', async () => {
    const { env, admin, db, conflict } = await withConflict()
    const path = `/car/${conflict.id}/resolve`
    const busy = await api(env, admin, path, 'POST', {
      version: conflict.version,
      startAt: firstWed + WEEK - 30 * M,
      endAt: firstWed + WEEK + H,
    })
    expect(busy.status).toBe(409)
    expect(rows(db, 'conflict')).toHaveLength(1)
    const ok = await api(env, admin, path, 'POST', {
      version: conflict.version,
      startAt: firstWed + WEEK,
      endAt: firstWed + WEEK + H + 30 * M,
    })
    expect(ok.status).toBe(200)
    expect(rows(db, 'conflict')).toEqual([])
  })

  it('「この回は車なし」にすると取り消し、Cron が動いても復活しない', async () => {
    const { env, admin, db, conflict } = await withConflict()
    const ok = await api(env, admin, `/car/${conflict.id}/resolve`, 'POST', {
      version: conflict.version,
      off: true,
    })
    expect(ok.status).toBe(200)
    expect(rows(db).find((r) => r.k === firstWed + WEEK)?.status).toBe('cancelled')
    await extendCarRules(env, nowSec() + 30 * DAY)
    expect(rows(db).filter((r) => r.k === firstWed + WEEK)).toHaveLength(1)
    expect(rows(db).find((r) => r.k === firstWed + WEEK)?.status).toBe('cancelled')
  })

  it('家族は解消できない', async () => {
    const { env, spouse, conflict } = await withConflict()
    expect(
      (await api(env, spouse, `/car/${conflict.id}/resolve`, 'POST', { version: 1, off: true }))
        .status,
    ).toBe(404)
  })
})

describe('この回だけ', () => {
  it('回を取り消すと車も取り消し、動かすと車も動く', async () => {
    const { env, admin, db } = await family()
    const { event } = await swim(env, admin)
    const p = (k: number) => `/events/${event.id}/occurrences/${k}`
    await api(env, admin, p(firstWed), 'PUT', { version: 1, cancelled: true })
    expect(rows(db).find((r) => r.k === firstWed)?.status).toBe('cancelled')
    await api(env, admin, p(firstWed + WEEK), 'PUT', { version: 2, startAt: firstWed + WEEK + H })
    expect(rows(db).find((r) => r.k === firstWed + WEEK)).toMatchObject({
      s: firstWed + WEEK + 30 * M,
      e: firstWed + WEEK + 2 * H + 30 * M,
      status: 'active',
    })
  })

  it('この回だけ車なし → 戻す。一覧の本人の回に印が付く', async () => {
    const { env, admin, db } = await family()
    const { event } = await swim(env, admin)
    const key = firstWed + 2 * WEEK
    const p = `/events/${event.id}/occurrences/${key}`
    await api(env, admin, p, 'PUT', { version: 1, car: false })
    expect(rows(db).find((r) => r.k === key)?.status).toBe('cancelled')
    const list = await api(env, admin, `/events?from=${key - DAY}&to=${key + DAY}`)
    expect(((await list.json()) as { events: Json[] }).events[0]).toMatchObject({ carOff: true })
    await api(env, admin, p, 'PUT', { version: 2, car: true })
    expect(rows(db).find((r) => r.k === key)?.status).toBe('active')
  })

  it('行のまだ無い先の回の「車なし」は、Cron が足すときも守る', async () => {
    const { env, admin, db } = await family()
    const { event } = await swim(env, admin)
    let far = firstWed
    while (far < now0 + HORIZON + WEEK) far += WEEK
    await api(env, admin, `/events/${event.id}/occurrences/${far}`, 'PUT', {
      version: 1,
      car: false,
    })
    await extendCarRules(env, nowSec() + 30 * DAY)
    expect(rows(db).find((r) => r.k === far)).toBeUndefined()
    expect(rows(db).some((r) => r.k === far + WEEK)).toBe(true)
  })
})

describe('すべての回の変更・削除', () => {
  it('開始を1時間遅らせると、先の回の車も作り直し、車なしの回も引き継ぐ', async () => {
    const { env, admin, db } = await family()
    const { event } = await swim(env, admin)
    await api(env, admin, `/events/${event.id}/occurrences/${firstWed + WEEK}`, 'PUT', {
      version: 1,
      car: false,
    })
    const res = await api(env, admin, `/events/${event.id}`, 'PATCH', {
      version: 2,
      startAt: firstWed + H,
      endAt: firstWed + 2 * H,
      car: { startAt: firstWed + 30 * M, endAt: firstWed + 2 * H + 30 * M },
    })
    expect(res.status).toBe(200)
    const all = rows(db)
    expect(all[0]).toMatchObject({ k: firstWed + H, s: firstWed + 30 * M, status: 'active' })
    expect(all.find((r) => r.k === firstWed + WEEK + H)).toBeUndefined()
    expect(all.some((r) => r.k === firstWed)).toBe(false)
  })

  it('車を外すと先の回の行を消し、予定を消すと規則も消える', async () => {
    const { env, admin, db } = await family()
    const { event } = await swim(env, admin)
    await api(env, admin, `/events/${event.id}`, 'PATCH', { version: 1, car: null })
    expect(rows(db)).toEqual([])
    expect(db.prepare('SELECT count(*) AS n FROM car_rules').get()).toEqual({ n: 0 })

    const again = await swim(env, admin)
    expect((await api(env, admin, `/events/${again.event.id}?version=1`, 'DELETE')).status).toBe(
      200,
    )
    expect(rows(db, 'active')).toEqual([])
    expect(db.prepare('SELECT count(*) AS n FROM car_rules').get()).toEqual({ n: 0 })
  })

  it('この回以降の分割：新しい繰り返しに車を引き継ぎ、旧の分割点以降の行は消す', async () => {
    const { env, admin, db } = await family()
    const { event } = await swim(env, admin)
    const key = firstWed + 2 * WEEK
    const res = await api(env, admin, `/events/${event.id}/split`, 'POST', {
      version: 1,
      key,
      startAt: key + H,
      endAt: key + 2 * H,
      rrule: 'FREQ=WEEKLY',
    })
    expect(res.status).toBe(201)
    const all = rows(db)
    expect(all.slice(0, 3).map((r) => r.k)).toEqual([firstWed, firstWed + WEEK, key + H])
    expect(all.some((r) => r.k === key)).toBe(false)
    expect(db.prepare('SELECT count(*) AS n FROM car_rules').get()).toEqual({ n: 2 })
  })
})

describe('Cron と単発の予約', () => {
  it('先へ足す。同じ日に何度動いても結果は同じ', async () => {
    const { env, admin, db } = await family()
    await swim(env, admin)
    const before = rows(db).length
    const later = nowSec() + 30 * DAY
    await extendCarRules(env, later)
    const after = rows(db).length
    expect(after).toBeGreaterThan(before)
    await extendCarRules(env, later)
    expect(rows(db).length).toBe(after)
  })

  it('まだ行の無い先の繰り返しの回と重なる単発の予約は確定しない（決定 9-A）', async () => {
    const { env, admin, spouse } = await family()
    await swim(env, admin)
    let far = firstWed
    while (far < now0 + HORIZON + WEEK) far += WEEK
    const res = await api(env, spouse, '/car', 'POST', { startAt: far, endAt: far + H })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe(
      '繰り返しの車の予約と重なります',
    )
    expect(
      (await api(env, spouse, '/car', 'POST', { startAt: far + DAY, endAt: far + DAY + H })).status,
    ).toBe(201)
  })
})

describe('終日の予定と車（日本時間の0時から、最終日の翌0時まで）', () => {
  const start = firstWed - 16 * H
  function allDay(startAt = start, days = 1) {
    const range = { startAt, endAt: startAt + days * DAY }
    return { ...range, allDay: true, car: range }
  }
  function reserve(env: TestEnv, cookie: string, fields: Json = {}) {
    return api(env, cookie, '/events', 'POST', {
      title: '遠出',
      visibility: 'full',
      ...allDay(),
      ...fields,
    })
  }

  it('前後の0時に接する枠と両立し、当日最後の1分でも重複は拒否する。非公開の内容は漏らさない', async () => {
    const { env, admin, spouse } = await family()
    const made = await reserve(env, admin, { visibility: 'private' })
    expect(made.status).toBe(201)
    const { event } = (await made.json()) as { event: { id: string } }
    expect(event).toMatchObject(allDay())
    for (const [startAt, endAt] of [
      [start - H, start],
      [start + DAY, start + DAY + H],
    ]) {
      expect((await api(env, spouse, '/car', 'POST', { startAt, endAt })).status).toBe(201)
    }
    const listed = await cars(env, spouse, start, start + DAY)
    expect(listed).toMatchObject([allDay().car])
    const res = await api(env, spouse, '/car', 'POST', {
      startAt: start + DAY - M,
      endAt: start + DAY,
    })
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body).toMatchObject({ conflicts: listed })
    for (const value of ['遠出', event.id, 'eventId', 'occurrenceKey'])
      expect(JSON.stringify(body)).not.toContain(value)
    expect((await api(env, spouse, `/events/${event.id}`)).status).toBe(404)
  })

  it('時間指定から複数日の終日に変える。既存の予約と重なれば変更せず、本人の削除で全日を解放する', async () => {
    const { env, admin, spouse } = await family()
    const hours = { startAt: start + H, endAt: start + 3 * H }
    const original = await reserve(env, admin, { allDay: false, ...hours, car: hours })
    const { event } = (await original.json()) as { event: { id: string } }
    const url = `/events/${event.id}`
    const blocked = { startAt: start + 2 * DAY + H, endAt: start + 2 * DAY + 2 * H }
    expect((await api(env, spouse, '/car', 'POST', blocked)).status).toBe(201)
    const update = (days: number, cookie = admin) =>
      api(env, cookie, url, 'PATCH', { version: 1, ...allDay(start, days) })
    expect((await update(2, spouse)).status).toBe(403)
    expect((await update(3)).status).toBe(409)
    expect(await cars(env, admin, start, start + 3 * DAY)).toMatchObject([hours, blocked])
    expect((await update(2)).status).toBe(200)
    expect(await cars(env, admin, start + DAY, start + 2 * DAY)).toMatchObject([
      allDay(start, 2).car,
    ])
    expect((await api(env, admin, `${url}?version=2`, 'DELETE')).status).toBe(200)
    expect(await cars(env, admin, start, start + 3 * DAY)).toMatchObject([blocked])
  })

  it('直接指定は7日間まで。子どもは終日でも車を予約できない', async () => {
    const { env, db, admin, spouse } = await family()
    db.exec("UPDATE members SET role='child' WHERE role='adult'")
    expect((await reserve(env, spouse)).status).toBe(403)
    expect((await reserve(env, admin, allDay(start, 8))).status).toBe(400)
    expect((await reserve(env, admin, allDay(start, 7))).status).toBe(201)
    expect(await cars(env, admin, start + 6 * DAY, start + 7 * DAY)).toMatchObject([
      allDay(start, 7).car,
    ])
    expect(await cars(env, admin, start + 7 * DAY, start + 8 * DAY)).toEqual([])
  })

  it('繰り返しの車を引き継ぐ変更と、この回だけ車を戻す場合も7日が上限', async () => {
    const { env, db, admin } = await family()
    const made = await reserve(env, admin, { rrule: 'FREQ=MONTHLY;COUNT=2' })
    const { event } = (await made.json()) as { event: { id: string } }
    const url = `/events/${event.id}`
    const key = rows(db)[1].k
    expect(
      (await api(env, admin, url, 'PATCH', { version: 1, ...allDay(start, 8).car })).status,
    ).toBe(400)
    expect(
      (await api(env, admin, `${url}/split`, 'POST', { version: 1, key, ...allDay(key, 8).car }))
        .status,
    ).toBe(400)
    const change = (version: number, fields: Json) =>
      api(env, admin, `${url}/occurrences/${key}`, 'PUT', { version, ...fields })
    expect((await change(1, allDay(key, 8).car)).status).toBe(400)
    expect((await change(1, { ...allDay(key, 8).car, car: false })).status).toBe(200)
    expect((await change(2, { car: true })).status).toBe(400)
    expect(rows(db, 'active')).toMatchObject([{ s: start, e: start + DAY }])
    expect((await change(2, { ...allDay(key, 7).car, car: true })).status).toBe(200)
    expect(rows(db, 'active')).toMatchObject([
      { s: start, e: start + DAY },
      { s: key, e: key + 7 * DAY },
    ])
  })

  it('毎日なら前後の余白は0分。既存の予約がある日だけ未確定にして、ほかの回は個別に取り消せる', async () => {
    const { env, db, admin, spouse } = await family()
    const busy = { startAt: start + DAY + H, endAt: start + DAY + 2 * H }
    expect((await api(env, spouse, '/car', 'POST', busy)).status).toBe(201)
    const made = await reserve(env, admin, { rrule: 'FREQ=DAILY;COUNT=3' })
    expect(made.status).toBe(201)
    const result = (await made.json()) as { event: { id: string } }
    expect(result).toMatchObject({
      carConflicts: 1,
      event: { carRule: { beforeMin: 0, afterMin: 0 } },
    })
    expect(rows(db, 'conflict')).toMatchObject([{ k: start + DAY }])
    expect(await cars(env, spouse, start, start + 3 * DAY)).toMatchObject([
      allDay().car,
      busy,
      allDay(start + 2 * DAY).car,
    ])
    expect(
      (
        await api(env, admin, `/events/${result.event.id}/occurrences/${start}`, 'PUT', {
          version: 1,
          cancelled: true,
        })
      ).status,
    ).toBe(200)
    expect(await cars(env, spouse, start, start + 3 * DAY)).toMatchObject([
      busy,
      allDay(start + 2 * DAY).car,
    ])
  })

  it('日中に登録した今日の回も既存の予約と競合し、解除・再設定・削除で残さない', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime((start + 10 * H) * 1000)
      const { env, db, admin, spouse } = await family()
      const busy = { startAt: start + 14 * H, endAt: start + 15 * H }
      expect((await api(env, spouse, '/car', 'POST', busy)).status).toBe(201)
      const res = await reserve(env, admin, { rrule: 'FREQ=DAILY;COUNT=2' })
      const { event } = (await res.json()) as { event: { id: string } }
      const url = `/events/${event.id}`
      expect(rows(db, 'conflict')).toMatchObject([{ k: start }])
      expect(rows(db, 'active')).toMatchObject([{ k: start + DAY }])
      expect((await api(env, admin, url, 'PATCH', { version: 1, car: null })).status).toBe(200)
      expect(rows(db)).toEqual([])
      expect((await api(env, admin, url, 'PATCH', { version: 2, car: allDay().car })).status).toBe(
        200,
      )
      expect(rows(db, 'conflict')).toMatchObject([{ k: start }])
      expect((await api(env, admin, `${url}?version=3`, 'DELETE')).status).toBe(200)
      expect(await cars(env, admin, start, start + 2 * DAY)).toMatchObject([busy])
    } finally {
      vi.useRealTimers()
    }
  })

  it('昨日からの複数日の回を作り直し、0時に終わった回は過去として保持する', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime((start + DAY + 10 * H) * 1000)
      const { env, db, admin } = await family()
      const res = await reserve(env, admin, { ...allDay(start, 2), rrule: 'FREQ=WEEKLY;COUNT=2' })
      const { event } = (await res.json()) as { event: { id: string } }
      const url = `/events/${event.id}`
      expect(rows(db, 'active').map((r) => r.s)).toEqual([start, start + WEEK])
      expect(
        (await api(env, admin, url, 'PATCH', { version: 1, ...allDay(start, 3) })).status,
      ).toBe(200)
      expect(rows(db, 'active').map((r) => r.e)).toEqual([start + 3 * DAY, start + WEEK + 3 * DAY])
      vi.setSystemTime((start + 3 * DAY) * 1000)
      expect((await api(env, admin, url, 'PATCH', { version: 2, car: null })).status).toBe(200)
      expect(rows(db, 'active')).toMatchObject([{ s: start, e: start + 3 * DAY }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('今日の終日から午後の時間指定に変更すると旧終日枠が残らない', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime((start + 10 * H) * 1000)
      const { env, db, admin } = await family()
      const made = await reserve(env, admin, { rrule: 'FREQ=WEEKLY;COUNT=2' })
      const { event } = (await made.json()) as { event: { id: string } }
      expect(rows(db, 'active').map((r) => r.s)).toEqual([start, start + WEEK])
      const time = { startAt: start + 14 * H, endAt: start + 16 * H }
      const changed = await api(env, admin, `/events/${event.id}`, 'PATCH', {
        version: 1,
        ...time,
        allDay: false,
        car: time,
      })
      expect(changed.status).toBe(200)
      expect(rows(db, 'active').map((r) => r.s)).toEqual([time.startAt, time.startAt + WEEK])
      expect(rows(db, 'conflict')).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('時間指定は進行中の回を新たに作らない。完了した終日も作らない', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime((start + 10 * H) * 1000)
      const { env, db, admin } = await family()
      const time = { startAt: start + 9 * H, endAt: start + 11 * H }
      expect(
        (
          await reserve(env, admin, {
            ...time,
            allDay: false,
            car: time,
            rrule: 'FREQ=WEEKLY;COUNT=2',
          })
        ).status,
      ).toBe(201)
      expect(
        (await reserve(env, admin, { ...allDay(start - DAY), rrule: 'FREQ=WEEKLY;COUNT=2' }))
          .status,
      ).toBe(201)
      expect(rows(db).map((r) => r.s)).toEqual([start - DAY + WEEK, start + 9 * H + WEEK])
    } finally {
      vi.useRealTimers()
    }
  })

  it('回同士が重なっても二重に確定しない。定期補充でも同様', async () => {
    const { env, admin, db } = await family()
    const first = start + 30 * WEEK
    for (const day of [start, first]) {
      expect(
        (await reserve(env, admin, { ...allDay(day, 2), rrule: 'FREQ=DAILY;COUNT=3' })).status,
      ).toBe(201)
    }
    expect(rows(db, 'active').map((r) => r.s)).toEqual([start, start + 2 * DAY])
    await extendCarRules(env, first - DAY)
    expect(rows(db, 'active').map((r) => r.s)).toEqual([
      start,
      start + 2 * DAY,
      first,
      first + 2 * DAY,
    ])
    expect(rows(db, 'conflict').map((r) => r.s)).toEqual([start + DAY, first + DAY])
  })

  it('6か月より先でも複数日の最終日を判定し、翌0時からは予約できる', async () => {
    const { env, admin, spouse } = await family()
    expect((await reserve(env, admin, { ...allDay(start, 5), rrule: 'FREQ=WEEKLY' })).status).toBe(
      201,
    )
    const endAt = start + 30 * WEEK + 5 * DAY
    expect((await api(env, spouse, '/car', 'POST', { startAt: endAt - H, endAt })).status).toBe(409)
    expect(
      (await api(env, spouse, '/car', 'POST', { startAt: endAt, endAt: endAt + H })).status,
    ).toBe(201)
  })
})
