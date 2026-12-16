import { api, invite, join, setup, setupFamily, type TestEnv } from './test/login'

/* 繰り返しの「この回以降」（分割。PR 2-5b） */

const jst = (y: number, m: number, d: number, h = 0, min = 0) =>
  Date.UTC(y, m - 1, d, h - 9, min) / 1000
const H = 3600
const DAY = 24 * H
const WEEK = 7 * DAY

type View = Record<string, unknown> & { id: string; startAt: number; title?: string }

async function family() {
  const s = setup()
  const admin = await setupFamily(s.env)
  const { cookie: spouse } = await join(s.env, await invite(s.env, admin))
  return { ...s, admin, spouse }
}

// 毎週水曜 16:00〜17:00 の送迎（2027-01-06 から）
const START = jst(2027, 1, 6, 16)

async function pickup(env: TestEnv, cookie: string, rrule = 'FREQ=WEEKLY') {
  const res = await api(env, cookie, '/events', 'POST', {
    title: '送迎',
    startAt: START,
    endAt: START + H,
    visibility: 'full',
    rrule,
  })
  return ((await res.json()) as { event: View }).event
}

async function range(env: TestEnv, cookie: string, from: number, to: number) {
  const res = await api(env, cookie, `/events?from=${from}&to=${to}`)
  return ((await res.json()) as { events: View[] }).events
}

function split(env: TestEnv, cookie: string, id: string, body: Record<string, unknown>) {
  return api(env, cookie, `/events/${id}/split`, 'POST', body)
}

describe('この回以降', () => {
  it('取り消した先の回は、開始を1時間遅らせても取り消されたまま。旧の枠は残らない', async () => {
    const { env, admin } = await family()
    const ev = await pickup(env, admin)
    const cancelled = START + 5 * WEEK // 2/10
    await api(env, admin, `/events/${ev.id}/occurrences/${cancelled}`, 'PUT', {
      version: 1,
      cancelled: true,
    })
    const key = START + 2 * WEEK // 1/20 から
    const res = await split(env, admin, ev.id, {
      version: 2,
      key,
      startAt: key + H,
      endAt: key + 2 * H,
      rrule: 'FREQ=WEEKLY',
    })
    expect(res.status).toBe(201)
    const list = await range(env, admin, START, START + 7 * WEEK)
    expect(list.map((e) => e.startAt)).toEqual([
      START,
      START + WEEK,
      key + H,
      START + 3 * WEEK + H,
      START + 4 * WEEK + H,
      // 2/10 は取り消されたまま
      START + 6 * WEEK + H,
    ])
  })

  it('件名を変えると、分割点からだけ変わる。旧の繰り返しは前の日まで', async () => {
    const { env, admin } = await family()
    const ev = await pickup(env, admin)
    const key = START + 2 * WEEK
    await split(env, admin, ev.id, {
      version: 1,
      key,
      title: '送迎（新しい教室）',
      rrule: 'FREQ=WEEKLY',
    })
    const list = await range(env, admin, START, START + 4 * WEEK)
    expect(list.map((e) => e.title)).toEqual([
      '送迎',
      '送迎',
      '送迎（新しい教室）',
      '送迎（新しい教室）',
    ])
    const old = (await (await api(env, admin, `/events/${ev.id}`)).json()) as { event: View }
    expect(old.event.rrule).toBe('FREQ=WEEKLY;UNTIL=20270119')
  })

  it('曜日を変えて対応の決まらない変更があれば、確かめるまで保存しない', async () => {
    const { env, admin, db } = await family()
    const ev = await pickup(env, admin)
    const moved = START + 3 * WEEK
    await api(env, admin, `/events/${ev.id}/occurrences/${moved}`, 'PUT', {
      version: 1,
      title: '送迎（発表会）',
    })
    const key = START + 2 * WEEK
    // 水曜 → 木曜（1日ずらす）で、毎月の規則に変える：先の週の回は当てはまらない
    const body = {
      version: 2,
      key,
      startAt: key + DAY,
      endAt: key + DAY + H,
      rrule: 'FREQ=MONTHLY',
    }
    const res = await split(env, admin, ev.id, body)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ error: { code: 'split_confirm' }, affected: [moved] })
    expect(db.prepare('SELECT count(*) AS n FROM events').get()).toEqual({ n: 1 })
    expect((await split(env, admin, ev.id, { ...body, confirm: true })).status).toBe(201)
    expect(db.prepare('SELECT count(*) AS n FROM event_exceptions').get()).toEqual({ n: 0 })
  })

  it('繰り返しを外すと、分割点の回の変更も確かめの対象になる', async () => {
    const { env, admin } = await family()
    const ev = await pickup(env, admin)
    const key = START + 2 * WEEK
    await api(env, admin, `/events/${ev.id}/occurrences/${key}`, 'PUT', {
      version: 1,
      title: '送迎（発表会）',
    })
    const res = await split(env, admin, ev.id, { version: 2, key, rrule: null })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ affected: [key] })
  })

  it('回数で終わる規則は、残りの回数を引き継ぐ', async () => {
    const { env, admin } = await family()
    const ev = await pickup(env, admin, 'FREQ=WEEKLY;COUNT=4')
    const key = START + 2 * WEEK
    await split(env, admin, ev.id, {
      version: 1,
      key,
      startAt: key + H,
      endAt: key + 2 * H,
      rrule: 'FREQ=WEEKLY;COUNT=4',
    })
    const list = await range(env, admin, START, START + 10 * WEEK)
    expect(list.map((e) => e.startAt)).toEqual([START, START + WEEK, key + H, key + WEEK + H])
  })

  it('最初の回・無い回・古い版・家族は分割できない', async () => {
    const { env, admin, spouse } = await family()
    const ev = await pickup(env, admin)
    expect((await split(env, admin, ev.id, { version: 1, key: START })).status).toBe(400)
    expect((await split(env, admin, ev.id, { version: 1, key: START + DAY })).status).toBe(404)
    expect((await split(env, admin, ev.id, { version: 5, key: START + WEEK })).status).toBe(409)
    expect((await split(env, spouse, ev.id, { version: 1, key: START + WEEK })).status).toBe(403)
  })
})

describe('すべての回の時刻・規則を変える', () => {
  it('取り消した回は、開始を1時間遅らせても取り消されたまま。件名の変更もついてくる', async () => {
    const { env, admin } = await family()
    const ev = await pickup(env, admin)
    const cancelled = START + 2 * WEEK
    const renamed = START + 3 * WEEK
    await api(env, admin, `/events/${ev.id}/occurrences/${cancelled}`, 'PUT', {
      version: 1,
      cancelled: true,
    })
    await api(env, admin, `/events/${ev.id}/occurrences/${renamed}`, 'PUT', {
      version: 2,
      title: '送迎（発表会）',
    })
    const res = await api(env, admin, `/events/${ev.id}`, 'PATCH', {
      version: 3,
      startAt: START + H,
      endAt: START + 2 * H,
    })
    expect(res.status).toBe(200)
    const list = await range(env, admin, START, START + 5 * WEEK)
    expect(list.map((e) => [e.startAt - START, e.title])).toEqual([
      [H, '送迎'],
      [WEEK + H, '送迎'],
      [3 * WEEK + H, '送迎（発表会）'],
      [4 * WEEK + H, '送迎'],
    ])
  })

  it('1週ずらしても、例外どうしがぶつからない', async () => {
    const { env, admin } = await family()
    const ev = await pickup(env, admin)
    await api(env, admin, `/events/${ev.id}/occurrences/${START + WEEK}`, 'PUT', {
      version: 1,
      title: 'A',
    })
    await api(env, admin, `/events/${ev.id}/occurrences/${START + 2 * WEEK}`, 'PUT', {
      version: 2,
      title: 'B',
    })
    const res = await api(env, admin, `/events/${ev.id}`, 'PATCH', {
      version: 3,
      startAt: START + WEEK,
      endAt: START + WEEK + H,
    })
    expect(res.status).toBe(200)
    const list = await range(env, admin, START, START + 4 * WEEK)
    expect(list.map((e) => e.title)).toEqual(['送迎', 'A', 'B'])
  })

  it('規則を変えて当てはまらない回があれば、確かめるまで保存しない', async () => {
    const { env, admin, db } = await family()
    const ev = await pickup(env, admin)
    await api(env, admin, `/events/${ev.id}/occurrences/${START + WEEK}`, 'PUT', {
      version: 1,
      cancelled: true,
    })
    const body = { version: 2, rrule: 'FREQ=MONTHLY' }
    const res = await api(env, admin, `/events/${ev.id}`, 'PATCH', body)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ affected: [START + WEEK] })
    expect(db.prepare('SELECT rrule FROM events').get()).toEqual({ rrule: 'FREQ=WEEKLY' })
    const ok = await api(env, admin, `/events/${ev.id}`, 'PATCH', { ...body, confirm: true })
    expect(ok.status).toBe(200)
    expect(db.prepare('SELECT count(*) AS n FROM event_exceptions').get()).toEqual({ n: 0 })
  })

  it('件名だけの変更では、例外に触らない', async () => {
    const { env, admin, db } = await family()
    const ev = await pickup(env, admin)
    await api(env, admin, `/events/${ev.id}/occurrences/${START + WEEK}`, 'PUT', {
      version: 1,
      cancelled: true,
    })
    await api(env, admin, `/events/${ev.id}`, 'PATCH', { version: 2, title: '送迎（新）' })
    expect(db.prepare('SELECT occurrence_key AS k FROM event_exceptions').get()).toEqual({
      k: START + WEEK,
    })
  })
})
