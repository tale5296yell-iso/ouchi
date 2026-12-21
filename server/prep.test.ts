import { jstMidnight } from './garbage/days'
import { app } from './index'
import { planPrep, prepDue, prepMessage } from './prep/notify'
import { APP, api, invite, join, login, setup, setupFamily, type TestEnv } from './test/login'
import { forecastOf } from './weather/routes'

/* 明日の準備と天気（server/prep/・server/weather/。段階4の 4-3〜4-5） */

const H = 3600
const DATE = '2027-01-11'
const START = jstMidnight(DATE)

async function family() {
  const s = setup()
  const admin = await setupFamily(s.env)
  const token = await invite(s.env, admin)
  const { cookie: spouse } = await join(s.env, token)
  const idOf = (loginId: string) =>
    (s.db.prepare('SELECT id FROM users WHERE login_id = ?').get(loginId) as { id: string }).id
  return { ...s, admin, spouse, adminId: idOf('iso'), spouseId: idOf('hana') }
}

async function event(env: TestEnv, cookie: string, body: Record<string, unknown> = {}) {
  const res = await api(env, cookie, '/events', 'POST', {
    title: '登校',
    startAt: START + 8 * H,
    endAt: START + 9 * H,
    visibility: 'full',
    ...body,
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { event: { id: string; version: number } }).event
}

/** よその家族に移す（同じ人で別の家族の場面を作る） */
async function moveToOtherFamily(s: Awaited<ReturnType<typeof family>>) {
  s.db
    .prepare(
      "INSERT INTO families (id, name, created_at, updated_at) VALUES ('f2', 'よその家', 0, 0)",
    )
    .run()
  s.db.prepare("UPDATE members SET family_id = 'f2' WHERE user_id = ?").run(s.spouseId)
  return (await login(s.env, 'hana', 'hana-password-1')).cookie
}

afterEach(() => vi.unstubAllGlobals())

describe('明日の準備の手入力', () => {
  it('大人が足し、家族がチェックでき、よその家族からは見えない', async () => {
    const s = await family()
    const { env, admin, spouse } = s
    const add = await api(env, admin, '/prep/items', 'POST', {
      date: DATE,
      kind: 'item',
      title: '体操服',
    })
    expect(add.status).toBe(201)
    const { id } = (await add.json()) as { id: string }
    await api(env, admin, '/prep/items', 'POST', { date: DATE, kind: 'lunch' })
    expect((await api(env, spouse, `/prep/items/${id}`, 'PATCH', { checked: true })).status).toBe(
      200,
    )
    const list = (await (await api(env, admin, `/prep/items?date=${DATE}`)).json()) as {
      items: { title: string; checked: boolean; kind: string }[]
    }
    expect(list.items.map((i) => [i.kind, i.title, i.checked])).toEqual([
      ['item', '体操服', true],
      ['lunch', 'お弁当', false],
    ])
    const other = await moveToOtherFamily(s)
    expect(
      ((await (await api(env, other, `/prep/items?date=${DATE}`)).json()) as { items: [] }).items,
    ).toEqual([])
    expect((await api(env, other, `/prep/items/${id}`, 'PATCH', { checked: false })).status).toBe(
      404,
    )
    expect((await api(env, other, `/prep/items/${id}`, 'DELETE')).status).toBe(404)
  })

  it('夫婦が同じ傘を同時に足しても1件にし、チェック後も重ねて足さない', async () => {
    const { env, admin, spouse } = await family()
    const body = {
      date: DATE,
      suggested: true,
      kind: 'item',
      title: '折りたたみ傘',
      memberId: null,
    }
    const add = (cookie: string) => api(env, cookie, '/prep/items', 'POST', body)
    const responses = await Promise.all([add(admin), add(spouse)])
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409])
    const created = responses[0].ok ? responses[0] : responses[1]
    const { id } = (await created.json()) as { id: string }
    await api(env, admin, `/prep/items/${id}`, 'PATCH', { checked: true })
    expect((await add(spouse)).status).toBe(409)
    const list = await api(env, admin, `/prep/items?date=${DATE}`)
    expect(await list.json()).toEqual({
      items: [
        { id, memberId: null, kind: body.kind, title: body.title, date: DATE, checked: true },
      ],
    })
  })

  it('お弁当は手入力と提案をまとめ、別の対象・日・家族には足せる。子どもは足せない', async () => {
    const s = await family()
    const { db, env, admin, spouse } = s
    const { id } = db.prepare("SELECT id FROM members WHERE role = 'admin'").get() as { id: string }
    const body = { date: DATE, suggested: true, kind: 'lunch', memberId: id }
    const add = (cookie: string, data: object) => api(env, cookie, '/prep/items', 'POST', data)
    expect(
      (await add(admin, { date: DATE, memberId: id, kind: 'item', title: 'お弁当' })).status,
    ).toBe(201)
    expect((await add(spouse, body)).status).toBe(409)
    // 提案を経ない手入力では従来どおり同名でも追加できる。
    expect((await add(admin, { date: DATE, memberId: id, kind: 'lunch' })).status).toBe(201)
    expect((await add(admin, { ...body, date: '2027-01-12' })).status).toBe(201)
    const shared = { ...body, memberId: null }
    expect((await add(admin, shared)).status).toBe(201)
    const other = await moveToOtherFamily(s)
    expect((await add(other, shared)).status).toBe(201)
    db.exec("UPDATE members SET role = 'child' WHERE role = 'adult'")
    expect((await add(other, { ...shared, date: '2027-01-12' })).status).toBe(403)
  })

  it('壊れた中身は 400', async () => {
    const { env, admin } = await family()
    for (const body of [
      { date: '2027-02-30', kind: 'item', title: 'a' },
      { date: DATE, kind: 'x', title: 'a' },
      { date: DATE, kind: 'item', title: '' },
      { date: DATE, kind: 'item', title: 'a', memberId: 'nobody' },
    ]) {
      expect((await api(env, admin, '/prep/items', 'POST', body)).status).toBe(400)
    }
  })
})

describe('予定から家族の持ち物をまとめて準備', () => {
  function viewer(s: Awaited<ReturnType<typeof family>>, user = s.adminId) {
    const member = s.db
      .prepare('SELECT id, family_id FROM members WHERE user_id = ?')
      .get(user) as { id: string; family_id: string }
    return { 'X-Prep-User': user, 'X-Prep-Member': member.id, 'X-Prep-Family': member.family_id }
  }

  function request(
    env: TestEnv,
    cookie: string,
    headers: Record<string, string>,
    path: string,
    method: string,
    body?: unknown,
  ) {
    return app.request(
      `${APP}/api/prep/${path}`,
      {
        method,
        headers: { cookie, origin: APP, 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    )
  }

  it('同日分を一括で追加し、夫婦の同時操作や再送でも重複やチェックの巻き戻りがない', async () => {
    const s = await family()
    const body = { date: DATE, titles: [' 水筒 ', 'お弁当', '水筒'] }
    const add = () => request(s.env, s.admin, viewer(s), 'packing', 'POST', body)
    const res = await Promise.all([
      add(),
      request(s.env, s.spouse, viewer(s, s.spouseId), 'packing', 'POST', body),
    ])
    expect(res.map((r) => r.status)).toEqual([200, 200])
    const { items } = (await res[0].json()) as { items: { id: string }[] }
    expect(items).toEqual([
      expect.objectContaining({ title: '水筒', kind: 'item', memberId: null, checked: false }),
      expect.objectContaining({ title: 'お弁当', kind: 'lunch', memberId: null, checked: false }),
    ])
    s.db.exec("UPDATE members SET role = 'child' WHERE role = 'adult'")
    const headers = viewer(s, s.spouseId)
    expect((await request(s.env, s.spouse, headers, 'packing', 'POST', body)).status).toBe(403)
    expect(
      (await request(s.env, s.spouse, headers, `items/${items[0].id}`, 'PATCH', { checked: true }))
        .status,
    ).toBe(200)
    expect(await (await add()).json()).toEqual({
      items: [{ ...items[0], checked: true }, items[1]],
    })
  })

  it('利用者・所属の切り替えと照合情報の不足では取得・追加・チェックをすべて拒否する', async () => {
    const s = await family()
    const headers = viewer(s, s.spouseId)
    const body = { date: DATE, titles: ['水筒'] }
    const other = await moveToOtherFamily(s)
    const current = viewer(s, s.spouseId)
    const first = await request(s.env, other, current, 'packing', 'POST', body)
    const { items } = (await first.json()) as { items: { id: string }[] }
    for (const stale of [
      headers,
      { ...current, 'X-Prep-User': s.adminId },
      { ...current, 'X-Prep-Member': 'm-old' },
      { 'X-Prep-User': s.spouseId } as Record<string, string>,
    ]) {
      for (const res of [
        await request(s.env, other, stale, `items?date=${DATE}`, 'GET'),
        await request(s.env, other, stale, 'packing', 'POST', { date: DATE, titles: ['着替え'] }),
        await request(s.env, other, stale, `items/${items[0].id}`, 'PATCH', { checked: true }),
      ]) {
        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ error: { code: 'scope_changed' } })
      }
    }
    expect((await request(s.env, other, {}, 'packing', 'POST', body)).status).toBe(403)
    expect(
      await (await request(s.env, other, current, `items?date=${DATE}`, 'GET')).json(),
    ).toEqual({ items })
  })

  it('不正な品や上限超過は1件も保存せず、重複は上限に含めない', async () => {
    const s = await family()
    const add = (titles: string[]) =>
      request(s.env, s.admin, viewer(s), 'packing', 'POST', { date: DATE, titles })
    const titles = Array.from({ length: 49 }, (_, i) => `品${i}`)
    expect((await add(titles)).status).toBe(200)
    for (const bad of [[], ['追加', ' '], ['追加', '別の品']])
      expect((await add(bad)).status).toBe(400)
    const final = await add(['品0', '最後'])
    expect(final.status).toBe(200)
    const { items } = (await final.json()) as { items: { title: string }[] }
    expect(items.map((row) => row.title)).toEqual([...titles, '最後'])
    const extra = await api(s.env, s.admin, '/prep/items', 'POST', {
      date: DATE,
      kind: 'item',
      title: '上限外',
    })
    expect(extra.status).toBe(400)
  })
})

describe('起床の目安', () => {
  const wake = async (env: TestEnv, cookie: string) =>
    (await (await api(env, cookie, `/prep/wake?date=${DATE}`)).json()) as {
      candidates: { eventId: string }[]
      wakeAt: number | null
      stale: boolean
      chosen: unknown
    }

  it('基準の予定と時間を決めると、本人にだけ目安が出る', async () => {
    const { env, admin, spouse } = await family()
    const e = await event(env, admin)
    // 時間が未設定・予定を選ぶ前は目安を出さない
    expect((await wake(env, admin)).wakeAt).toBeNull()
    await api(env, admin, '/prep/wake/settings', 'PUT', {
      travelMin: 20,
      prepMin: 40,
      bufferMin: 10,
    })
    expect(
      (
        await api(env, admin, '/prep/wake/choice', 'PUT', {
          date: DATE,
          eventId: e.id,
          occurrenceKey: 0,
        })
      ).status,
    ).toBe(200)
    expect((await wake(env, admin)).wakeAt).toBe(START + 8 * H - 70 * 60)
    // 家族には出ない（家族は自分の分だけ）
    expect((await wake(env, spouse)).wakeAt).toBeNull()
    expect((await wake(env, spouse)).chosen).toBeNull()
  })

  it('家族の非公開・時間帯のみの予定は選べない', async () => {
    const { env, admin, spouse } = await family()
    const secret = await event(env, admin, { visibility: 'private' })
    const busy = await event(env, admin, { visibility: 'busy' })
    expect((await wake(env, spouse)).candidates).toEqual([])
    for (const e of [secret, busy]) {
      expect(
        (
          await api(env, spouse, '/prep/wake/choice', 'PUT', {
            date: DATE,
            eventId: e.id,
            occurrenceKey: 0,
          })
        ).status,
      ).toBe(404)
    }
  })

  it('選んだ予定を別の日に動かす・消すと、選び直しを求める（古い時刻で計算しない）', async () => {
    for (const change of ['move', 'delete'] as const) {
      const { env, admin } = await family()
      const e = await event(env, admin)
      await api(env, admin, '/prep/wake/settings', 'PUT', {
        travelMin: 0,
        prepMin: 30,
        bufferMin: 0,
      })
      await api(env, admin, '/prep/wake/choice', 'PUT', {
        date: DATE,
        eventId: e.id,
        occurrenceKey: 0,
      })
      if (change === 'move') {
        await api(env, admin, `/events/${e.id}`, 'PATCH', {
          version: e.version,
          title: '登校',
          startAt: START + 32 * H,
          endAt: START + 33 * H,
          visibility: 'full',
        })
      } else {
        await api(env, admin, `/events/${e.id}?version=${e.version}`, 'DELETE')
      }
      const w = await wake(env, admin)
      expect(w.stale).toBe(true)
      expect(w.wakeAt).toBeNull()
    }
  })
})

describe('明日の準備の夜の通知', () => {
  const NIGHT = jstMidnight('2027-01-10') + 21 * H

  it('既定は 21:00 に家族の全員。切った人には届かない', async () => {
    const { env, admin, adminId, spouseId } = await family()
    expect((await prepDue(env.DB, NIGHT - 60, NIGHT + 60)).map((d) => d.userId).sort()).toEqual(
      [adminId, spouseId].sort(),
    )
    await api(env, admin, '/notify/settings/prep_evening', 'PUT', { enabled: false })
    expect((await prepDue(env.DB, NIGHT - 60, NIGHT + 60)).map((d) => d.userId)).toEqual([spouseId])
    expect(await planPrep(env.DB, NIGHT - 60)).toBe(1)
    expect(await planPrep(env.DB, NIGHT)).toBe(0)
  })

  it('明日がゴミの日なら、文にそう書く（件名などは入れない）', async () => {
    const { env, admin, adminId } = await family()
    expect(await prepMessage(env.DB, adminId, DATE)).toBe('明日の準備を確認してください')
    await api(env, admin, '/garbage/rules', 'POST', {
      name: '燃えるゴミ',
      weekdays: [1],
      weeks: null,
    })
    expect(await prepMessage(env.DB, adminId, DATE)).toBe(
      '明日の準備を確認してください（明日はゴミの日です）',
    )
  })
})

describe('天気', () => {
  const BODY = {
    current: { weather_code: 71, is_day: 1 },
    daily: {
      time: ['2027-01-10', '2027-01-11'],
      weather_code: [1, 61],
      temperature_2m_max: [10, 8],
      temperature_2m_min: [2, 3],
      precipitation_probability_max: [10, 80],
    },
  }

  it('地域を決めるまでは出さない。決めると予報を返し、3時間は控えを使う', async () => {
    const { env, admin } = await family()
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return Response.json(BODY)
      }),
    )
    expect(await (await api(env, admin, '/weather')).json()).toEqual({
      area: null,
      days: null,
      current: null,
    })
    expect((await api(env, admin, '/weather/area', 'PUT', { area: '99' })).status).toBe(400)
    expect((await api(env, admin, '/weather/area', 'PUT', { area: '13' })).status).toBe(200)
    const r = (await (await api(env, admin, '/weather')).json()) as {
      areaName: string
      days: { date: string; pop: number }[]
      current: unknown
    }
    expect(r.areaName).toBe('東京都')
    // 今の天気も返す（ホームの演出に使う）
    expect(r.current).toEqual({ code: 71, isDay: true })
    expect(r.days[1]).toEqual({ date: '2027-01-11', code: 61, max: 8, min: 3, pop: 80 })
    await api(env, admin, '/weather')
    expect(urls).toHaveLength(1)
    // 送るのは都道府県庁の所在地の座標だけ
    expect(urls[0]).toContain('latitude=35.69&longitude=139.69')
    expect(urls[0]).toContain('current=weather_code,is_day')
  })

  it('取れないときは 24 時間までの控え、それも無ければ null', async () => {
    const { env } = await family()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(BODY)),
    )
    expect((await forecastOf(env.DB, '13', 1_000_000))?.days).toHaveLength(2)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 500 })),
    )
    expect((await forecastOf(env.DB, '13', 1_000_000 + 4 * H))?.days).toHaveLength(2)
    expect(await forecastOf(env.DB, '13', 1_000_000 + 25 * H)).toBeNull()
    expect(await forecastOf(env.DB, '27', 1_000_000)).toBeNull()
  })

  it('本番の前の版が読む行は、日ごとの配列のまま残す（仮公開と本番は同じ D1）', async () => {
    const { env, db } = await family()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(BODY)),
    )
    await forecastOf(env.DB, '13', 1_000_000)
    const row = db.prepare("SELECT body FROM weather_cache WHERE area = '13'").get() as {
      body: string
    }
    expect(Array.isArray(JSON.parse(row.body))).toBe(true)
  })

  it('前の形（日ごとの配列だけ）の控えも読める', async () => {
    const { env, db } = await family()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 500 })),
    )
    db.prepare("INSERT INTO weather_cache (area, fetched_at, body) VALUES ('13', 1000000, ?)").run(
      JSON.stringify(BODY.daily.time.map((date) => ({ date, code: 1, max: 1, min: 0, pop: 0 }))),
    )
    expect(await forecastOf(env.DB, '13', 1_000_000 + 60)).toEqual({
      days: expect.any(Array),
      current: null,
    })
  })
})
