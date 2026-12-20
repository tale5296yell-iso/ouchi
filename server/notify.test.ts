import { planCarReminders } from './notify/car'
import { dueReminders, planEventReminders } from './notify/events'
import { dispatchDue } from './push/routes'
import * as webpush from './push/webpush'
import { api, invite, join, setup, setupFamily, type TestEnv } from './test/login'

/* 通知の設定と予定の通知（server/notify/。段階4の 4-1・4-6） */

// 2027-01-10 10:00（日本時間）
const T = Date.UTC(2027, 0, 10, 1, 0) / 1000
const H = 3600
const DAY = 24 * H
const MIN = 60

const b64u = (b: Uint8Array) => Buffer.from(b).toString('base64url')

async function vapid() {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const jwk = (await crypto.subtle.exportKey('jwk', kp.privateKey)) as JsonWebKey
  return JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d })
}

async function device(env: TestEnv, cookie: string, name: string) {
  const keys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer)
  const res = await api(env, cookie, '/push/devices', 'POST', {
    endpoint: `https://push.example.com/send/${name}`,
    keys: { p256dh: b64u(pub), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) },
    label: name,
  })
  expect(res.status).toBe(201)
}

async function family() {
  const s = setup()
  const env = { ...s.env, VAPID_KEY: await vapid() }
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
  await device(env, admin, 'admin')
  await device(env, spouse, 'spouse')
  const userOf = (loginId: string) =>
    (s.db.prepare('SELECT id FROM users WHERE login_id = ?').get(loginId) as { id: string }).id
  return { ...s, env, admin, spouse, sent, adminId: userOf('iso'), spouseId: userOf('hana') }
}

async function create(env: TestEnv, cookie: string, body: Record<string, unknown> = {}) {
  const res = await api(env, cookie, '/events', 'POST', {
    title: '歯医者',
    startAt: T,
    endAt: T + H,
    visibility: 'full',
    ...body,
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { event: { id: string; version: number } }).event
}

const remind = (env: TestEnv, cookie: string, id: string, minutesBefore: number | null) =>
  api(env, cookie, `/notify/reminders/${id}`, 'PUT', { minutesBefore })

const jobs = (db: ReturnType<typeof setup>['db']) =>
  db.prepare('SELECT user_id, status, fire_at FROM notification_jobs ORDER BY fire_at').all() as {
    user_id: string
    status: string
    fire_at: number
  }[]

afterEach(() => vi.unstubAllGlobals())

describe('予定の通知', () => {
  it('決めた分前に本人へ1回だけ届く。文に件名を入れない', async () => {
    const { env, db, admin, sent, adminId } = await family()
    const e = await create(env, admin)
    expect((await remind(env, admin, e.id, 15)).status).toBe(200)
    // 早すぎる時刻には入らない
    expect(await planEventReminders(env.DB, T - 30 * MIN)).toBe(0)
    const at = T - 15 * MIN
    expect(await planEventReminders(env.DB, at - 60)).toBe(1)
    // 次の分の Cron でも重ねて入らない
    expect(await planEventReminders(env.DB, at)).toBe(0)
    expect(await dispatchDue(env, at)).toBe(1)
    expect(sent).toEqual(['https://push.example.com/send/admin'])
    expect(jobs(db)).toEqual([{ user_id: adminId, status: 'sent', fire_at: at }])
    expect(await dispatchDue(env, at + 60)).toBe(0)
  })

  it('内容まで共有の家族も自分の分を決められる。非公開・時間帯のみの予定は 404', async () => {
    const { env, admin, spouse } = await family()
    const full = await create(env, admin)
    const busy = await create(env, admin, { visibility: 'busy' })
    const secret = await create(env, admin, { visibility: 'private' })
    expect((await remind(env, spouse, full.id, 10)).status).toBe(200)
    expect((await remind(env, spouse, busy.id, 10)).status).toBe(404)
    expect((await remind(env, spouse, secret.id, 10)).status).toBe(404)
    expect((await api(env, spouse, `/notify/reminders/${secret.id}`)).status).toBe(404)
    // 決めたのは本人の分だけ（登録した人の分は無いまま）
    expect(await (await api(env, admin, `/notify/reminders/${full.id}`)).json()).toEqual({
      minutesBefore: null,
    })
    expect(await (await api(env, spouse, `/notify/reminders/${full.id}`)).json()).toEqual({
      minutesBefore: 10,
    })
  })

  it('時間の範囲の外は 400', async () => {
    const { env, admin } = await family()
    const e = await create(env, admin)
    expect((await remind(env, admin, e.id, 99999)).status).toBe(400)
    expect((await remind(env, admin, e.id, 1.5 as number)).status).toBe(400)
  })

  it('送信箱に入った後に予定を動かす・消す・非公開にする・通知を切ると、古い通知は送らない', async () => {
    for (const change of ['move', 'delete', 'private', 'off', 'unset'] as const) {
      const { env, db, admin, spouse, sent } = await family()
      const e = await create(env, admin)
      await remind(env, spouse, e.id, 10)
      const at = T - 10 * MIN
      expect(await planEventReminders(env.DB, at - 60)).toBe(1)
      if (change === 'move') {
        const r = await api(env, admin, `/events/${e.id}`, 'PATCH', {
          version: e.version,
          title: '歯医者',
          startAt: T + H,
          endAt: T + 2 * H,
          visibility: 'full',
        })
        expect(r.status).toBe(200)
      } else if (change === 'delete') {
        expect(
          (await api(env, admin, `/events/${e.id}?version=${e.version}`, 'DELETE')).status,
        ).toBe(200)
      } else if (change === 'private') {
        const r = await api(env, admin, `/events/${e.id}`, 'PATCH', {
          version: e.version,
          title: '歯医者',
          startAt: T,
          endAt: T + H,
          visibility: 'private',
        })
        expect(r.status).toBe(200)
      } else if (change === 'off') {
        expect(
          (await api(env, spouse, '/notify/settings/event', 'PUT', { enabled: false })).status,
        ).toBe(200)
      } else {
        await remind(env, spouse, e.id, null)
      }
      expect(await dispatchDue(env, at)).toBe(0)
      expect(sent).toEqual([])
      expect(jobs(db).map((j) => j.status)).toEqual(['cancelled'])
    }
  })

  it('動かした予定は、新しい時刻で届く', async () => {
    const { env, admin, sent } = await family()
    const e = await create(env, admin)
    await remind(env, admin, e.id, 10)
    await api(env, admin, `/events/${e.id}`, 'PATCH', {
      version: e.version,
      title: '歯医者',
      startAt: T + H,
      endAt: T + 2 * H,
      visibility: 'full',
    })
    expect(await planEventReminders(env.DB, T - 11 * MIN)).toBe(0)
    expect(await planEventReminders(env.DB, T + H - 11 * MIN)).toBe(1)
    expect(await dispatchDue(env, T + H - 10 * MIN)).toBe(1)
    expect(sent).toHaveLength(1)
  })

  it('繰り返しは回ごとに届き、取り消した回は届かない', async () => {
    const { env, admin, adminId } = await family()
    const e = await create(env, admin, { rrule: 'FREQ=DAILY' })
    await remind(env, admin, e.id, 5)
    // 2日目の回を取り消す
    const r = await api(env, admin, `/events/${e.id}/occurrences/${T + DAY}`, 'PUT', {
      version: e.version,
      cancelled: true,
    })
    expect(r.status).toBe(200)
    const due = await dueReminders(env.DB, T - DAY, T + 3 * DAY)
    expect(due.map((d) => d.fireAt)).toEqual([
      T - 5 * MIN,
      T + 2 * DAY - 5 * MIN,
      T + 3 * DAY - 5 * MIN,
    ])
    expect(due.every((d) => d.userId === adminId)).toBe(true)
  })

  it('「この回以降」で分けても、各人の通知は新しい繰り返しに引き継ぐ', async () => {
    const { env, admin, spouse, spouseId } = await family()
    const e = await create(env, admin, { rrule: 'FREQ=DAILY' })
    await remind(env, spouse, e.id, 5)
    const r = await api(env, admin, `/events/${e.id}/split`, 'POST', {
      version: e.version,
      key: T + 2 * DAY,
      title: '歯医者（新）',
      startAt: T + 2 * DAY + H,
      endAt: T + 2 * DAY + 2 * H,
      visibility: 'full',
      rrule: 'FREQ=DAILY',
    })
    expect(r.status).toBe(201)
    const due = await dueReminders(env.DB, T - DAY, T + 4 * DAY)
    expect(due.every((d) => d.userId === spouseId)).toBe(true)
    expect(due.map((d) => d.fireAt)).toEqual([
      T - 5 * MIN,
      T + DAY - 5 * MIN,
      T + 2 * DAY + H - 5 * MIN,
      T + 3 * DAY + H - 5 * MIN,
    ])
  })

  it('家族から外れた人には届かない', async () => {
    const { env, db, admin, spouse, spouseId } = await family()
    const e = await create(env, admin)
    await remind(env, spouse, e.id, 10)
    db.prepare('UPDATE members SET deleted_at = 1 WHERE user_id = ?').run(spouseId)
    expect(await dueReminders(env.DB, T - DAY, T + DAY)).toEqual([])
  })

  it('15分より前に送り損ねた物は送らない', async () => {
    const { env, db, admin, sent } = await family()
    const e = await create(env, admin)
    await remind(env, admin, e.id, 10)
    await planEventReminders(env.DB, T - 10 * MIN)
    expect(await dispatchDue(env, T + 10 * MIN)).toBe(0)
    expect(sent).toEqual([])
    expect(jobs(db).map((j) => j.status)).toEqual(['cancelled'])
  })
})

describe('通知の設定', () => {
  it('行が無ければオン。本人の物だけを変える', async () => {
    const { env, admin, spouse } = await family()
    const read = async (c: string) =>
      (await (await api(env, c, '/notify/settings')).json()) as {
        settings: { kind: string; enabled: boolean }[]
        devices: number
      }
    expect((await read(admin)).settings).toContainEqual({
      kind: 'event',
      enabled: true,
      time: null,
    })
    expect((await read(admin)).devices).toBe(1)
    await api(env, admin, '/notify/settings/event', 'PUT', { enabled: false })
    expect((await read(admin)).settings.find((s) => s.kind === 'event')?.enabled).toBe(false)
    expect((await read(spouse)).settings.find((s) => s.kind === 'event')?.enabled).toBe(true)
    expect((await api(env, admin, '/notify/settings/nope', 'PUT', { enabled: true })).status).toBe(
      404,
    )
    expect((await api(env, admin, '/notify/settings/event', 'PUT', {})).status).toBe(400)
  })
})

describe('車の予約終了15分前の通知', () => {
  const endAt = T + H
  const at = endAt - 15 * MIN

  afterEach(() => vi.restoreAllMocks())

  it('非公開の予定でも予約本人だけに一度届き、予定の内容は送らない', async () => {
    const { env, admin, db, adminId, sent } = await family()
    const send = vi.spyOn(webpush, 'sendPush')
    await create(env, admin, { visibility: 'private', car: { startAt: T, endAt } })
    const { id } = db.prepare('SELECT id FROM car_reservations').get() as { id: string }
    expect(await planCarReminders(env.DB, at - 120)).toBe(0)
    expect(await planCarReminders(env.DB, at - 60)).toBe(1)
    expect(await dispatchDue(env, at - 1)).toBe(0)
    expect(await planCarReminders(env.DB, at)).toBe(0)
    expect(await dispatchDue(env, at + 10)).toBe(1)
    expect(await dispatchDue(env, at + 60)).toBe(0)
    expect(sent).toEqual(['https://push.example.com/send/admin'])
    expect(jobs(db)).toEqual([{ user_id: adminId, status: 'sent', fire_at: at }])
    expect(send.mock.calls[0]?.[1]).toEqual({
      title: 'おうち',
      body: '車の予約がまもなく終了します',
      url: `/#car-end=${id}&until=${endAt}`,
    })
    expect(send.mock.calls[0]?.[4]).toBe(15 * MIN - 10)
  })

  it('延長したときは変更後の終了時刻に合わせて通知する', async () => {
    const { env, admin, sent } = await family()
    const made = await api(env, admin, '/car', 'POST', { startAt: T, endAt })
    const { reservation } = (await made.json()) as { reservation: { id: string; version: number } }
    expect(await planCarReminders(env.DB, at - 60)).toBe(1)
    expect(
      (
        await api(env, admin, `/car/${reservation.id}`, 'PATCH', {
          startAt: T,
          endAt: endAt + H,
          version: reservation.version,
        })
      ).status,
    ).toBe(200)
    expect(await dispatchDue(env, at)).toBe(0)
    expect(await planCarReminders(env.DB, at + H)).toBe(1)
    expect(await dispatchDue(env, at + H)).toBe(1)
    expect(sent).toEqual(['https://push.example.com/send/admin'])
  })

  it.each(['返却', '取消', '重複', '退会', 'オフ', '終了済み'])(
    '%s のときは送らない',
    async (change) => {
      const { env, db, admin, adminId, sent } = await family()
      await api(env, admin, '/car', 'POST', { startAt: T, endAt })
      expect(await planCarReminders(env.DB, at - 60)).toBe(1)
      if (change === '返却') db.prepare('UPDATE car_reservations SET end_at = ?').run(at)
      if (change === '取消') db.exec("UPDATE car_reservations SET status = 'cancelled'")
      if (change === '重複') db.exec("UPDATE car_reservations SET status = 'conflict'")
      if (change === '退会')
        db.prepare('UPDATE members SET deleted_at = 1 WHERE user_id = ?').run(adminId)
      if (change === 'オフ') {
        expect(
          (await api(env, admin, '/notify/settings/car_end', 'PUT', { enabled: false })).status,
        ).toBe(200)
      }
      expect(await dispatchDue(env, change === '終了済み' ? endAt : at)).toBe(0)
      expect(sent).toEqual([])
      expect(jobs(db).map((j) => j.status)).toEqual(['cancelled'])
    },
  )

  it('返却を元に戻すと、未送信の通知だけが復元される', async () => {
    const { env, db, admin, sent } = await family()
    await api(env, admin, '/car', 'POST', { startAt: T, endAt })
    expect(await planCarReminders(env.DB, at - 60)).toBe(1)
    db.prepare('UPDATE car_reservations SET end_at = ?').run(at)
    expect(await dispatchDue(env, at)).toBe(0)
    db.prepare('UPDATE car_reservations SET end_at = ?').run(endAt)
    expect(await planCarReminders(env.DB, at + MIN)).toBe(1)
    expect(await dispatchDue(env, at + MIN)).toBe(1)
    expect(await planCarReminders(env.DB, at + 2 * MIN)).toBe(0)
    expect(sent).toEqual(['https://push.example.com/send/admin'])
  })

  it('15分未満は開始前に通知せず、15分ちょうどは開始時に通知する', async () => {
    const { env, admin, spouse, sent } = await family()
    await api(env, admin, '/car', 'POST', { startAt: T, endAt: T + 10 * MIN })
    await api(env, spouse, '/car', 'POST', { startAt: at, endAt })
    expect(await planCarReminders(env.DB, T - 5 * MIN)).toBe(0)
    expect(await planCarReminders(env.DB, at - MIN)).toBe(1)
    expect(await dispatchDue(env, at)).toBe(1)
    expect(sent).toEqual(['https://push.example.com/send/spouse'])
  })
})
