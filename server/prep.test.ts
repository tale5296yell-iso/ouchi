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

describe('予定ごとの持ち物', () => {
  type Target = {
    eventId: string
    startAt: number
    token: string
    groupId: string
    ambiguous: boolean
  }
  type Item = {
    id: string
    eventId: string
    title: string
    checked: boolean
    token: string
    groupId: string
  }
  type List = { items: Item[]; events: Target[]; hasLegacy: boolean }
  const tomorrow = '2027-01-12'
  const path = 'event-items'

  function client(s: Awaited<ReturnType<typeof family>>, cookie = s.admin) {
    const user = cookie === s.admin ? s.adminId : s.spouseId
    const member = s.db.prepare('SELECT id,family_id FROM members WHERE user_id=?').get(user) as {
      id: string
      family_id: string
    }
    const headers = {
      'X-Prep-User': user,
      'X-Prep-Member': member.id,
      'X-Prep-Family': member.family_id,
    }
    const request = (
      url: string,
      method = 'GET',
      body?: unknown,
      scope: Record<string, string> = headers,
    ) =>
      app.request(
        `${APP}/api/prep/${url}`,
        {
          method,
          headers: { cookie, origin: APP, 'content-type': 'application/json', ...scope },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
        s.env,
      )
    async function list(date = DATE) {
      const res = await request(`${path}?date=${date}`)
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      return (await res.json()) as List
    }
    const add = (target: Target, fields: object, date = DATE) =>
      request(path, 'POST', { date, target, ...fields })
    const check = (item: Item, checked = true) =>
      request(`${path}/${item.id}`, 'PATCH', { checked, token: item.token })
    const remove = (item: Item) => request(`${path}/${item.id}`, 'DELETE', { token: item.token })
    return { request, headers, list, add, check, remove }
  }

  it('旧端末には一覧も変更も更新を案内し、新経路で日付だけの登録も拒否する', async () => {
    const s = await family()
    await event(s.env, s.admin)
    const { request, list } = client(s)
    const body = { date: DATE, kind: 'item', title: '体操服' }
    for (const res of [
      await request(`items?date=${DATE}`, 'GET', undefined, {}),
      await request('items', 'POST', body, {}),
      await request('packing', 'POST', { date: DATE, titles: ['体操服'] }),
      await request('items/old', 'PATCH', { checked: true }),
      await request('items/old', 'DELETE'),
    ]) {
      expect(res.status).toBe(410)
      expect(await res.json()).toMatchObject({
        error: { code: 'upgrade', message: expect.stringContaining('更新') },
      })
    }
    expect((await request(path, 'POST', body)).status).toBe(400)
    expect((await request(path, 'POST', { date: DATE, titles: ['体操服'] })).status).toBe(400)
    expect((await list()).items).toEqual([])
  })

  it('開始時刻も品名も同じ別の予定で、追加・チェック・削除を混ぜない', async () => {
    const s = await family()
    const first = await event(s.env, s.admin)
    const second = await event(s.env, s.spouse, { title: '遠足' })
    const a = client(s)
    const b = client(s, s.spouse)
    const { events } = await a.list()
    expect(events).toHaveLength(2)
    for (const target of events) {
      expect(target.ambiguous).toBe(false)
      expect((await a.add(target, { titles: ['水筒'] })).status).toBe(200)
    }
    const { items } = await b.list()
    expect(items).toHaveLength(2)
    const one = items.find((x) => x.eventId === first.id) as Item
    const two = items.find((x) => x.eventId === second.id) as Item
    expect(one).toMatchObject({ title: '水筒', eventTitle: '登校', startAt: START + 8 * H })
    expect(two).toMatchObject({ title: '水筒', eventTitle: '遠足', startAt: START + 8 * H })
    expect((await b.check({ ...one, token: two.token })).status).toBe(409)
    expect((await b.check(one)).status).toBe(200)
    expect((await a.list()).items).toEqual(expect.arrayContaining([{ ...one, checked: true }, two]))
    expect((await b.remove(two)).status).toBe(200)
    expect((await a.list()).items).toEqual([{ ...one, checked: true }])
  })

  it('個人の提出物・家族の品・お弁当は対象と種別で分け、再送で重複させない', async () => {
    const s = await family()
    await event(s.env, s.admin)
    const { add, list } = client(s)
    const [target] = (await list()).events
    const memberId = client(s, s.spouse).headers['X-Prep-Member']
    const input = [
      { kind: 'submit', title: '書類', memberId },
      { kind: 'item', title: '書類', memberId },
      { kind: 'submit', title: '書類', memberId: null },
      { kind: 'lunch', memberId },
    ]
    for (const fields of input) expect((await add(target, fields)).status).toBe(200)
    expect((await add(target, input[0])).status).toBe(200)
    expect((await add(target, { memberId, titles: ['お弁当'] })).status).toBe(200)
    expect((await list()).items).toMatchObject([
      ...input.slice(0, 3),
      { ...input[3], title: 'お弁当' },
    ])
  })

  it('複数日の予定は初日だけ。共有を狭めると本人も操作できず、再共有では新しい版でチェックを引き継ぐ', async () => {
    const s = await family()
    const { id } = await event(s.env, s.admin, {
      startAt: START,
      endAt: START + 48 * H,
      allDay: true,
    })
    const a = client(s)
    const b = client(s, s.spouse)
    const [target] = (await a.list()).events
    expect((await a.add(target, { titles: ['旅行のしおり'] })).status).toBe(200)
    expect(await b.list(tomorrow)).toEqual({ events: [], items: [], hasLegacy: false })
    const [item] = (await b.list()).items
    expect((await b.check(item)).status).toBe(200)
    const set = async (version: number, visibility: string) => {
      expect(
        (await api(s.env, s.admin, `/events/${id}`, 'PATCH', { version, visibility })).status,
      ).toBe(200)
    }
    await set(1, 'private')
    for (const viewer of [a, b]) {
      expect(await viewer.list()).toEqual({ events: [], items: [], hasLegacy: false })
      const missing = await (await viewer.remove({ ...item, id: 'none' })).json()
      for (const res of [
        await viewer.add(target, { titles: ['旅行のしおり'] }),
        await viewer.remove(item),
        await viewer.check(item, false),
      ]) {
        expect(res.status).toBe(409)
        expect(await res.json()).toEqual(missing)
      }
    }
    await set(2, 'busy')
    expect((await b.list()).items).toEqual([])
    await set(3, 'full')
    const [restored] = (await b.list()).items
    expect(restored).toMatchObject({ id: item.id, title: item.title, checked: true, allDay: true })
    expect((await b.check(item, false)).status).toBe(409)
    expect((await b.remove(item)).status).toBe(409)
    expect((await b.check(restored, false)).status).toBe(200)
  })

  it('同じ開始時刻に移動した回は追加を止め、既存の品は別々にチェックできる。家族に元の時刻や版を出さない', async () => {
    const s = await family()
    const { id } = await event(s.env, s.admin, { rrule: 'FREQ=DAILY;COUNT=2' })
    const b = client(s, s.spouse)
    for (const date of [DATE, tomorrow]) {
      const [target] = (await b.list(date)).events
      expect((await b.add(target, { titles: ['水筒'] }, date)).status).toBe(200)
    }
    const original = START + 32 * H
    const moved = await api(s.env, s.admin, `/events/${id}/occurrences/${original}`, 'PUT', {
      version: 1,
      title: '移動した回',
      startAt: START + 8 * H,
    })
    expect(moved.status).toBe(200)
    expect((await b.list(tomorrow)).items).toEqual([])
    const { events, items } = await b.list()
    expect(events).toHaveLength(2)
    expect(events.every((t) => t.ambiguous)).toBe(true)
    expect(items).toHaveLength(2)
    expect(new Set(items.map((x) => x.groupId)).size).toBe(2)
    expect(JSON.stringify({ events, items })).not.toMatch(
      new RegExp(`${original}|occurrenceKey|version|rrule`),
    )
    expect(items).toContainEqual(
      expect.objectContaining({ eventTitle: '移動した回', startAt: START + 8 * H }),
    )
    expect((await b.add(events[0], { titles: ['タオル'] })).status).toBe(409)
    expect((await b.check(items[0])).status).toBe(200)
    expect((await b.list()).items).toEqual([{ ...items[0], checked: true }, items[1]])
  })

  it('子どももチェックできる。追加・削除は大人だけで、別の家族からは見えず操作もできない', async () => {
    const s = await family()
    await event(s.env, s.admin)
    const a = client(s)
    const b = client(s, s.spouse)
    const [target] = (await a.list()).events
    const fields = { titles: ['体操服'] }
    expect((await a.add(target, fields)).status).toBe(200)
    s.db.exec("UPDATE members SET role='child' WHERE role='adult'")
    const [item] = (await b.list()).items
    expect(item.token).toBeTruthy()
    expect((await b.add(target, fields)).status).toBe(403)
    expect((await b.remove(item)).status).toBe(403)
    expect((await b.check(item)).status).toBe(200)
    s.db.exec("UPDATE members SET role='adult' WHERE role='child'")
    const other = client(s, await moveToOtherFamily(s))
    expect(await other.list()).toEqual({ items: [], events: [], hasLegacy: false })
    for (const response of [
      await other.add(target, fields),
      await other.check(item, false),
      await other.remove(item),
    ]) {
      expect(response.status).toBe(409)
      expect(await response.text()).not.toMatch(/体操服|登校/)
    }
    const wrongFamily = await a.add(target, { ...fields, memberId: other.headers['X-Prep-Member'] })
    expect(wrongFamily.status).toBe(409)
    expect((await a.list()).items).toEqual([{ ...item, checked: true }])
  })

  it('本人・所属の不一致や照合情報の不足では旧品を含む一覧、追加、チェック、削除を拒否する', async () => {
    const s = await family()
    await event(s.env, s.admin)
    const { request, list, headers, add } = client(s)
    const [target] = (await list()).events
    const fields = { titles: ['水筒'] }
    expect((await add(target, fields)).status).toBe(200)
    const [item] = (await list()).items
    for (const stale of [
      {},
      client(s, s.spouse).headers,
      ...Object.keys(headers).map((k) => ({ ...headers, [k]: 'old-scope' })),
    ]) {
      for (const res of [
        await request(`${path}?date=${DATE}`, 'GET', undefined, stale),
        await request('legacy-items', 'GET', undefined, stale),
        await request(path, 'POST', { date: DATE, target, titles: ['着替え'] }, stale),
        await request(`${path}/${item.id}`, 'PATCH', { token: item.token, checked: true }, stale),
        await request(`${path}/${item.id}`, 'DELETE', { token: item.token }, stale),
      ]) {
        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ error: { code: 'scope_changed' } })
      }
    }
    expect((await list()).items).toEqual([item])
  })

  // 対象を照合してから書き込むまでの間に、別端末での操作を挟む。
  function afterRead(env: TestEnv, fn: () => Promise<void> | void) {
    const batch = env.DB.batch.bind(env.DB)
    env.DB.batch = async <T>(statements: D1PreparedStatement[]) => {
      env.DB.batch = batch
      const result = await batch<T>(statements)
      await fn()
      return result
    }
  }

  it('夫婦で同時に追加しても、再送しても、同じ回の品やチェックが重複・初期化されない', async () => {
    const s = await family()
    await event(s.env, s.admin)
    const a = client(s)
    const b = client(s, s.spouse)
    const [target] = (await a.list()).events
    const fields = { titles: [' 水筒 ', 'お弁当', '水筒'] }
    afterRead(s.env, async () => {
      expect((await b.add(target, fields)).status).toBe(200)
    })
    expect((await a.add(target, fields)).status).toBe(200)
    const { items } = await a.list()
    expect(items).toMatchObject([
      { title: '水筒', kind: 'item' },
      { title: 'お弁当', kind: 'lunch' },
    ])
    expect((await b.check(items[0])).status).toBe(200)
    expect((await a.add(target, fields)).status).toBe(200)
    expect((await a.list()).items).toEqual([{ ...items[0], checked: true }, items[1]])
  })

  it.each([
    "UPDATE members SET role='child' WHERE role='adult'",
    "UPDATE members SET deleted_at=1 WHERE role='adult'",
    'UPDATE sessions SET revoked_at=1',
  ])('登録直前の権限変更を検出する（%s）', async (sql) => {
    const s = await family()
    await event(s.env, s.admin)
    const b = client(s, s.spouse)
    const [target] = (await b.list()).events
    afterRead(s.env, () => {
      s.db.exec(sql)
    })
    expect((await b.add(target, { titles: ['水筒'] })).status).toBe(409)
    expect(s.db.prepare('SELECT id FROM event_packing').all()).toEqual([])
  })

  it('照合後に非公開になれば、品を追加せずに再取得を求める', async () => {
    const s = await family()
    const { id } = await event(s.env, s.admin)
    const b = client(s, s.spouse)
    const [target] = (await b.list()).events
    afterRead(s.env, async () => {
      const hidden = await api(s.env, s.admin, `/events/${id}`, 'PATCH', {
        version: 1,
        visibility: 'private',
      })
      expect(hidden.status).toBe(200)
    })
    const res = await b.add(target, { titles: ['水筒'] })
    expect(res.status).toBe(409)
    expect(await res.text()).not.toMatch(/水筒|登校/)
    expect(s.db.prepare('SELECT id FROM event_packing').all()).toEqual([])
  })

  it('上限は予定の回ごとに50件。超過時は一括で見送り、満杯でも再送は成功する', async () => {
    const s = await family()
    await event(s.env, s.admin, { rrule: 'FREQ=DAILY;COUNT=2' })
    const { list, add } = client(s)
    const [target] = (await list()).events
    const titles = Array.from({ length: 49 }, (_, i) => `品${i}`)
    expect((await add(target, { titles })).status).toBe(200)
    expect((await add(target, { titles: ['追加', '別の品'] })).status).toBe(400)
    expect((await list()).items.map((x) => x.title)).toEqual(titles)
    expect((await add(target, { titles: ['品0', '最後'] })).status).toBe(200)
    expect((await add(target, { kind: 'item', title: '超過' })).status).toBe(400)
    expect((await add(target, { titles })).status).toBe(200)
    expect((await list()).items.map((x) => x.title)).toEqual([...titles, '最後'])
    const [next] = (await list(tomorrow)).events
    expect((await add(next, { titles: ['品0'] }, tomorrow)).status).toBe(200)
    expect((await list(tomorrow)).items).toHaveLength(1)
  })

  it('壊れた入力は保存せず、版がない追加・チェック・削除も止める', async () => {
    const s = await family()
    await event(s.env, s.admin)
    const { list, request, add } = client(s)
    const [target] = (await list()).events
    for (const fields of [
      { date: '2027-02-30', titles: ['体操服'] },
      { titles: [] },
      { titles: ['追加', ' '] },
      { titles: ['a\0b'] },
      { titles: ['あ'.repeat(61)] },
      { titles: [null] },
      { titles: '文字列' },
      { titles: ['追加'], memberId: 1 },
      { kind: 'x', title: '提出物' },
      { kind: 'item', title: '' },
    ])
      expect((await add(target, fields)).status).toBe(400)
    expect((await add({ ...target, token: '' }, { titles: ['体操服'] })).status).toBe(409)
    expect((await add(target, { titles: ['体操服'], memberId: 'nobody' })).status).toBe(409)
    expect((await list()).items).toEqual([])
    expect((await add(target, { titles: ['体操服'] })).status).toBe(200)
    const [item] = (await list()).items
    const url = `${path}/${item.id}`
    expect((await request(url, 'PATCH', { token: item.token, checked: 1 })).status).toBe(400)
    expect((await request(url, 'PATCH', { checked: true })).status).toBe(409)
    expect((await request(url, 'DELETE', {})).status).toBe(409)
    expect((await list()).items).toEqual([item])
  })

  it('旧品は同じ家族の大人だけが別経路で参照でき、予定別の一覧には混ざらない', async () => {
    const s = await family()
    await event(s.env, s.admin)
    // テストのメモリDBに移行前のデータを用意。APIの確認前に元の保護を戻す。
    const { sql } = s.db
      .prepare("SELECT sql FROM sqlite_master WHERE name='freeze_prep_insert'")
      .get() as { sql: string }
    s.db.exec(`DROP TRIGGER freeze_prep_insert;
      WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<51)
      INSERT INTO prep_items(id,family_id,date,kind,title,checked,created_by_user_id,created_at,updated_at)
      SELECT 'old'||i,family_id,'${DATE}','item','旧品'||i,1,user_id,i,i FROM seq,members WHERE role='admin';
      ${sql};`)
    const a = client(s)
    const b = client(s, s.spouse)
    expect(await a.list()).toMatchObject({ items: [], hasLegacy: true })
    const first = await b.request('legacy-items')
    expect(first.headers.get('Cache-Control')).toBe('no-store')
    expect(await first.json()).toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ title: '旧品1', checked: true })]),
      more: true,
    })
    expect(await (await a.request('legacy-items?offset=50')).json()).toMatchObject({
      items: [{ title: '旧品51' }],
      more: false,
    })
    expect((await a.request('legacy-items?offset=-1')).status).toBe(400)
    expect((await a.request('legacy-items/old1', 'DELETE')).status).toBe(404)
    s.db.exec("UPDATE members SET role='child' WHERE role='adult'")
    expect((await b.request('legacy-items')).status).toBe(403)
    expect((await b.list()).hasLegacy).toBe(false)
    s.db.exec("UPDATE members SET role='adult' WHERE role='child'")
    const other = client(s, await moveToOtherFamily(s))
    expect(await (await other.request('legacy-items')).json()).toEqual({ items: [], more: false })
    expect((await other.list()).hasLegacy).toBe(false)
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
