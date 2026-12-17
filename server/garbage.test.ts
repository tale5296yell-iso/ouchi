import {
  addDays,
  type GarbageRule,
  garbageOn,
  isYmd,
  jstMidnight,
  ruleMatches,
} from './garbage/days'
import { garbageDue, planGarbage } from './garbage/notify'
import { dispatchDue } from './push/routes'
import { api, invite, join, setup, setupFamily, type TestEnv } from './test/login'

/* ゴミ出し（server/garbage/。段階4の 4-2） */

const H = 3600

describe('収集日の計算', () => {
  const burn: GarbageRule = { id: 'b', name: '燃えるゴミ', weekdays: [1, 4], weeks: null }
  const can: GarbageRule = { id: 'c', name: 'かん', weekdays: [3], weeks: [2, 4] }

  it('曜日と第何週（2027年1月：第2水曜は13日、第4水曜は27日）', () => {
    expect(ruleMatches(burn, '2027-01-11')).toBe(true) // 月
    expect(ruleMatches(burn, '2027-01-12')).toBe(false)
    expect(ruleMatches(can, '2027-01-13')).toBe(true)
    expect(ruleMatches(can, '2027-01-20')).toBe(false)
    expect(ruleMatches(can, '2027-01-27')).toBe(true)
    expect(ruleMatches(can, '2027-01-06')).toBe(false)
  })

  it('休みの日は出さず、振り替えた先の日に出す', () => {
    const xs = [
      { id: 'x1', ruleId: 'b', date: '2027-01-11', action: 'move' as const, movedTo: '2027-01-12' },
      { id: 'x2', ruleId: 'b', date: '2027-01-14', action: 'skip' as const, movedTo: null },
    ]
    expect(garbageOn([burn, can], xs, '2027-01-11')).toEqual([])
    expect(garbageOn([burn, can], xs, '2027-01-12').map((r) => r.name)).toEqual(['燃えるゴミ'])
    expect(garbageOn([burn, can], xs, '2027-01-14')).toEqual([])
    expect(garbageOn([burn, can], xs, '2027-01-18').map((r) => r.name)).toEqual(['燃えるゴミ'])
  })

  it('日付の確かめと足し算', () => {
    expect(isYmd('2027-02-29')).toBe(false)
    expect(isYmd('2028-02-29')).toBe(true)
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01')
    expect(jstMidnight('2027-01-11')).toBe(Date.UTC(2027, 0, 10, 15) / 1000)
  })
})

const b64u = (b: Uint8Array) => Buffer.from(b).toString('base64url')

async function family() {
  const s = setup()
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const jwk = (await crypto.subtle.exportKey('jwk', kp.privateKey)) as JsonWebKey
  const env = {
    ...s.env,
    VAPID_KEY: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }),
  }
  const admin = await setupFamily(env)
  const token = await invite(env, admin)
  const { cookie: spouse } = await join(env, token)
  const sent: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      sent.push(url)
      return new Response(null, { status: 201 })
    }),
  )
  const keys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer)
  await api(env, admin, '/push/devices', 'POST', {
    endpoint: 'https://push.example.com/send/admin',
    keys: { p256dh: b64u(pub), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) },
    label: 'Android',
  })
  const adminId = (
    s.db.prepare("SELECT id FROM users WHERE login_id = 'iso'").get() as { id: string }
  ).id
  return { ...s, env, admin, spouse, sent, adminId }
}

async function addRule(env: TestEnv, cookie: string, body: Record<string, unknown>) {
  const res = await api(env, cookie, '/garbage/rules', 'POST', body)
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

afterEach(() => vi.unstubAllGlobals())

describe('ゴミ出しの API', () => {
  it('大人が決まりを足し、家族の全員が読める', async () => {
    const { env, admin, spouse } = await family()
    await addRule(env, admin, { name: '燃えるゴミ', weekdays: [1, 4], weeks: null })
    const r = (await (await api(env, spouse, '/garbage')).json()) as {
      rules: { name: string; weekdays: number[]; weeks: null }[]
      canEdit: boolean
    }
    expect(r.rules).toEqual([expect.objectContaining({ name: '燃えるゴミ', weekdays: [1, 4] })])
    expect(r.canEdit).toBe(true)
  })

  it('壊れた中身は 400', async () => {
    const { env, admin } = await family()
    for (const body of [
      { name: '', weekdays: [1], weeks: null },
      { name: 'a', weekdays: [], weeks: null },
      { name: 'a', weekdays: [7], weeks: null },
      { name: 'a', weekdays: [1, 1], weeks: null },
      { name: 'a', weekdays: [1], weeks: [6] },
      { name: 'a', weekdays: [1], weeks: [] },
    ]) {
      expect((await api(env, admin, '/garbage/rules', 'POST', body)).status).toBe(400)
    }
  })

  it('ほかの家族の決まりは変えられない・例外を付けられない', async () => {
    const { env, admin, db } = await family()
    const id = await addRule(env, admin, { name: '燃えるゴミ', weekdays: [1], weeks: null })
    // 別の家族を作る（家族の行と、そこにいる大人）
    db.prepare(
      "INSERT INTO families (id, name, created_at, updated_at) VALUES ('f2', 'よその家', 0, 0)",
    ).run()
    db.prepare(
      "UPDATE members SET family_id = 'f2' WHERE user_id = (SELECT id FROM users WHERE login_id = 'hana')",
    ).run()
    const other = (await import('./test/login')).login
    const { cookie } = await other(env, 'hana', 'hana-password-1')
    expect(
      (
        await api(env, cookie, `/garbage/rules/${id}`, 'PATCH', {
          name: 'x',
          weekdays: [2],
          weeks: null,
        })
      ).status,
    ).toBe(404)
    expect((await api(env, cookie, `/garbage/rules/${id}`, 'DELETE')).status).toBe(404)
    expect(
      (
        await api(env, cookie, '/garbage/exceptions', 'POST', {
          ruleId: id,
          date: '2027-01-11',
          action: 'skip',
        })
      ).status,
    ).toBe(404)
    expect(((await (await api(env, cookie, '/garbage')).json()) as { rules: [] }).rules).toEqual([])
  })

  it('例外は収集日だけに付けられ、同じ日は置き換える', async () => {
    const { env, admin, db } = await family()
    const id = await addRule(env, admin, { name: '燃えるゴミ', weekdays: [1], weeks: null })
    const post = (body: Record<string, unknown>) =>
      api(env, admin, '/garbage/exceptions', 'POST', { ruleId: id, ...body })
    expect((await post({ date: '2027-01-12', action: 'skip' })).status).toBe(400)
    expect((await post({ date: '2027-01-11', action: 'move', movedTo: '2027-01-11' })).status).toBe(
      400,
    )
    expect((await post({ date: '2027-01-11', action: 'skip' })).status).toBe(201)
    expect((await post({ date: '2027-01-11', action: 'move', movedTo: '2027-01-12' })).status).toBe(
      201,
    )
    expect(db.prepare('SELECT action, moved_to FROM garbage_exceptions').all()).toEqual([
      { action: 'move', moved_to: '2027-01-12' },
    ])
  })
})

describe('ゴミ出しの通知', () => {
  // 2027-01-10（日）。燃えるゴミは月曜。前夜の通知は 1/10 20:00、朝は 1/11 7:00
  const EVENING = jstMidnight('2027-01-10') + 20 * H
  const MORNING = jstMidnight('2027-01-11') + 7 * H

  /** 前の晩のゴミの通知は、明日の準備の夜の通知を切った人だけに届く（決定 4-A） */
  const prepOff = (env: TestEnv, cookie: string) =>
    api(env, cookie, '/notify/settings/prep_evening', 'PUT', { enabled: false })

  it('明日の準備の夜の通知がオンなら、前の晩のゴミはそちらにまとめ、朝だけ届く', async () => {
    const { env, admin } = await family()
    await addRule(env, admin, { name: '燃えるゴミ', weekdays: [1], weeks: null })
    const due = await garbageDue(env.DB, EVENING - 60, MORNING + 60)
    expect(due.map((d) => d.kind)).toEqual(['garbage_morning', 'garbage_morning'])
  })

  it('前夜と朝に、家族の全員へ届く。ゴミの無い日は届かない', async () => {
    const { env, admin, spouse } = await family()
    await prepOff(env, admin)
    await prepOff(env, spouse)
    await addRule(env, admin, { name: '燃えるゴミ', weekdays: [1], weeks: null })
    const due = await garbageDue(env.DB, EVENING - 60, MORNING + 60)
    expect(due.map((d) => [d.kind, d.target, d.fireAt])).toEqual([
      ['garbage_evening', '2027-01-11', EVENING],
      ['garbage_morning', '2027-01-11', MORNING],
      ['garbage_evening', '2027-01-11', EVENING],
      ['garbage_morning', '2027-01-11', MORNING],
    ])
    // 火曜の朝は無い
    expect(await garbageDue(env.DB, MORNING + 23 * H, MORNING + 25 * H)).toEqual([])
  })

  it('時刻と オン・オフ は人ごと', async () => {
    const { env, admin, adminId } = await family()
    await prepOff(env, admin)
    await addRule(env, admin, { name: '燃えるゴミ', weekdays: [1], weeks: null })
    await api(env, admin, '/notify/settings/garbage_evening', 'PUT', {
      enabled: true,
      time: '21:30',
    })
    await api(env, admin, '/notify/settings/garbage_morning', 'PUT', { enabled: false })
    const mine = (await garbageDue(env.DB, EVENING - H, MORNING + H)).filter(
      (d) => d.userId === adminId,
    )
    expect(mine).toEqual([
      {
        userId: adminId,
        kind: 'garbage_evening',
        target: '2027-01-11',
        fireAt: EVENING + 1.5 * H,
      },
    ])
  })

  it('送信箱に入った後に休みにすると、送らない', async () => {
    const { env, admin, sent } = await family()
    const id = await addRule(env, admin, { name: '燃えるゴミ', weekdays: [1], weeks: null })
    expect(await planGarbage(env.DB, MORNING - 60)).toBe(2)
    await api(env, admin, '/garbage/exceptions', 'POST', {
      ruleId: id,
      date: '2027-01-11',
      action: 'skip',
    })
    expect(await dispatchDue(env, MORNING)).toBe(0)
    expect(sent).toEqual([])
  })

  it('時刻が来たら1回だけ届く', async () => {
    const { env, admin, sent } = await family()
    await addRule(env, admin, { name: '燃えるゴミ', weekdays: [1], weeks: null })
    await planGarbage(env.DB, MORNING - 60)
    await planGarbage(env.DB, MORNING)
    expect(await dispatchDue(env, MORNING)).toBe(1)
    expect(sent).toEqual(['https://push.example.com/send/admin'])
  })
})
