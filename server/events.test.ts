import { type EventRecord, projectEventFor, type Visibility } from './events/share'
import { api, invite, join, setup, setupFamily, type TestEnv } from './test/login'

/* 予定の API と共有範囲（server/events/*。architecture.md の 3.3・4章） */

// 2027-01-10 10:00（日本時間）
const T = Date.UTC(2027, 0, 10, 1, 0) / 1000
const H = 3600
const DAY = 24 * H
// 2027-01-10 0:00（日本時間）
const MIDNIGHT = Date.UTC(2027, 0, 9, 15, 0) / 1000

type View = Record<string, unknown> & { id: string; mine: boolean }

async function family() {
  const s = setup()
  const admin = await setupFamily(s.env)
  const token = await invite(s.env, admin)
  const { cookie: spouse } = await join(s.env, token)
  const child = await api(s.env, admin, '/family/members', 'POST', {
    displayName: 'こたろう',
    color: '#e9a03b',
    shortLabel: 'こ',
    role: 'child',
  })
  const { id: childId } = (await child.json()) as { id: string }
  return { ...s, admin, spouse, childId }
}

const SECRET = {
  title: '歯医者のひみつ',
  location: 'ひみつ歯科',
  memo: 'ひみつのメモ',
  category: 'medical',
}

async function create(env: TestEnv, cookie: string, body: Record<string, unknown> = {}) {
  const res = await api(env, cookie, '/events', 'POST', {
    ...SECRET,
    startAt: T,
    endAt: T + H,
    visibility: 'full',
    ...body,
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { event: View }).event
}

async function list(env: TestEnv, cookie: string, from = T - DAY, to = T + DAY) {
  const res = await api(env, cookie, `/events?from=${from}&to=${to}`)
  expect(res.status).toBe(200)
  return ((await res.json()) as { events: View[] }).events
}

describe('共有範囲の網羅（3つの範囲 × 本人・家族 × 一覧・1件・409）', () => {
  const cases: { v: Visibility; family: 'none' | 'busy' | 'full' }[] = [
    { v: 'private', family: 'none' },
    { v: 'busy', family: 'busy' },
    { v: 'full', family: 'full' },
  ]

  for (const { v, family: expected } of cases) {
    it(`${v}：本人はすべて、家族には決まった項目だけ`, async () => {
      const { env, admin, spouse, childId } = await family()
      const ev = await create(env, admin, { visibility: v, memberIds: [childId] })

      // 本人：すべての項目と版
      const mine = await list(env, admin)
      expect(mine).toEqual([
        expect.objectContaining({ ...SECRET, mine: true, visibility: v, version: 1 }),
      ])
      expect(mine[0]?.memberIds).toEqual([childId])

      // 家族：一覧と1件
      const theirs = await list(env, spouse)
      const one = await api(env, spouse, `/events/${ev.id}`)
      const listText = JSON.stringify(theirs)
      const oneText = await one.clone().text()

      if (expected === 'none') {
        expect(theirs).toEqual([])
        expect(one.status).toBe(404)
        expect(listText).not.toContain(ev.id)
      } else if (expected === 'busy') {
        expect(theirs).toEqual([
          { id: ev.id, mine: false, visibility: 'busy', allDay: false, startAt: T, endAt: T + H },
        ])
        expect(one.status).toBe(200)
      } else {
        expect(theirs).toEqual([
          expect.objectContaining({ ...SECRET, mine: false, visibility: 'full' }),
        ])
        expect(theirs[0]).not.toHaveProperty('version')
        expect(theirs[0]?.memberIds).toEqual([childId])
      }

      if (expected !== 'full') {
        // 件名・場所・メモ・カテゴリ・対象の家族・登録者を、どこにも出さない
        for (const text of [listText, oneText]) {
          for (const s of [...Object.values(SECRET), childId, 'ownerMemberId', 'memberIds']) {
            expect(text).not.toContain(s)
          }
        }
      }

      // 家族が変えようとしたとき：見えない予定は 404、見える予定は 403。中身は返さない
      const patch = await api(env, spouse, `/events/${ev.id}`, 'PATCH', {
        version: 1,
        title: 'x',
      })
      const del = await api(env, spouse, `/events/${ev.id}?version=1`, 'DELETE')
      for (const r of [patch, del]) {
        expect(r.status).toBe(expected === 'none' ? 404 : 403)
        expect(await r.text()).not.toContain(SECRET.title)
      }
    })
  }

  it('見えない予定と、無い予定は同じ応答', async () => {
    const { env, admin, spouse } = await family()
    const ev = await create(env, admin, { visibility: 'private' })
    const hidden = await api(env, spouse, `/events/${ev.id}`)
    const missing = await api(env, spouse, `/events/${crypto.randomUUID()}`)
    expect(hidden.status).toBe(missing.status)
    expect(await hidden.json()).toEqual(await missing.json())
  })

  it('家族に変えた後は、家族の一覧から消える（共有をやめた）', async () => {
    const { env, admin, spouse } = await family()
    const ev = await create(env, admin, { visibility: 'full' })
    expect(await list(env, spouse)).toHaveLength(1)
    const res = await api(env, admin, `/events/${ev.id}`, 'PATCH', {
      version: 1,
      visibility: 'private',
    })
    expect(res.status).toBe(200)
    expect(await list(env, spouse)).toEqual([])
  })

  it('別の家族の予定は見えず、変えられない', async () => {
    const { env, admin, db } = await family()
    db.exec(`
      INSERT INTO families VALUES ('f2', 'よその家', 'Asia/Tokyo', 0, 0);
      INSERT INTO users (id, google_sub, email, display_name, created_at, updated_at)
        VALUES ('u2', 'local:u2', '', 'よそ', 0, 0);
      INSERT INTO events (id, family_id, owner_user_id, visibility, title, start_at, end_at, created_at, updated_at)
        VALUES ('e2', 'f2', 'u2', 'full', 'よその予定', ${T}, ${T + H}, 0, 0);
    `)
    expect(await list(env, admin)).toEqual([])
    expect((await api(env, admin, '/events/e2')).status).toBe(404)
    expect((await api(env, admin, '/events/e2', 'PATCH', { version: 1 })).status).toBe(404)
  })

  it('削る関数：知らない共有範囲は出さない', () => {
    const rec = {
      id: 'e',
      ownerUserId: 'u1',
      ownerMemberId: 'm1',
      visibility: 'public',
      title: 't',
      location: null,
      memo: null,
      category: null,
      allDay: false,
      startAt: T,
      endAt: T + H,
      version: 1,
      memberIds: [],
    } as unknown as EventRecord
    expect(projectEventFor('u2', rec)).toBeNull()
    expect(projectEventFor('u1', rec)).not.toBeNull()
  })
})

describe('期間と時刻', () => {
  it('期間 [from, to) に重なる物だけ。終わりちょうど・始まりちょうどは含まない', async () => {
    const { env, admin } = await family()
    const ev = await create(env, admin)
    expect(await list(env, admin, T + H, T + 2 * H)).toEqual([])
    expect(await list(env, admin, T - H, T)).toEqual([])
    expect((await list(env, admin, T + H - 60, T + H)).map((e) => e.id)).toEqual([ev.id])
    // 期間より前に始まり、期間の中で終わる長い予定も拾う
    const long = await create(env, admin, { startAt: T - 3 * DAY, endAt: T + H })
    expect((await list(env, admin, T, T + 60)).map((e) => e.id)).toEqual([long.id, ev.id])
  })

  it('期間が逆・長すぎる・数でないときは 400', async () => {
    const { env, admin } = await family()
    for (const q of [`from=${T}&to=${T}`, `from=${T}&to=${T + 101 * DAY}`, 'from=a&to=b', '']) {
      expect((await api(env, admin, `/events?${q}`)).status).toBe(400)
    }
  })

  it('分にそろっていない・逆転・長さ0・終日が0時でない時刻は断る', async () => {
    const { env, admin, db } = await family()
    const bads = [
      { startAt: T + 30, endAt: T + H },
      { startAt: T, endAt: T },
      { startAt: T + H, endAt: T },
      { startAt: T, endAt: T + 367 * DAY },
      { startAt: String(T), endAt: T + H },
      { startAt: T, endAt: T + DAY, allDay: true },
      { visibility: 'public' },
      { title: '' },
      { title: 'あ'.repeat(101) },
    ]
    for (const b of bads) {
      const res = await api(env, admin, '/events', 'POST', {
        title: 'x',
        startAt: T,
        endAt: T + H,
        visibility: 'full',
        ...b,
      })
      expect([b, res.status]).toEqual([b, 400])
    }
    expect(db.prepare('SELECT count(*) AS n FROM events').get()).toEqual({ n: 0 })
  })

  it('終日の予定は日本時間の0時で入れられる。長い件名（全角40文字）・絵文字も通る', async () => {
    const { env, admin } = await family()
    const title = '運動会'.repeat(13) + '🏃'
    const ev = await create(env, admin, {
      title,
      startAt: MIDNIGHT,
      endAt: MIDNIGHT + DAY,
      allDay: true,
    })
    expect(ev).toMatchObject({ title, allDay: true })
  })

  it('別の家族のプロフィールは対象に選べない', async () => {
    const { env, admin } = await family()
    const res = await api(env, admin, '/events', 'POST', {
      title: 'x',
      startAt: T,
      endAt: T + H,
      visibility: 'full',
      memberIds: ['nobody'],
    })
    expect(res.status).toBe(400)
  })
})

describe('変更と削除', () => {
  it('版が合えば変わり、版が上がる。対象の家族も入れ替わる', async () => {
    const { env, admin, childId } = await family()
    const ev = await create(env, admin, { memberIds: [childId] })
    const res = await api(env, admin, `/events/${ev.id}`, 'PATCH', {
      version: 1,
      title: '耳鼻科',
      location: '',
      memberIds: [],
    })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { event: View }).event).toMatchObject({
      title: '耳鼻科',
      location: null,
      memo: SECRET.memo,
      memberIds: [],
      version: 2,
    })
  })

  it('版が古ければ 409 で、何も変わらない', async () => {
    const { env, admin, db, childId } = await family()
    const ev = await create(env, admin, { memberIds: [childId] })
    await api(env, admin, `/events/${ev.id}`, 'PATCH', { version: 1, title: '1回目' })
    const res = await api(env, admin, `/events/${ev.id}`, 'PATCH', {
      version: 1,
      title: '2回目',
      memberIds: [],
    })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { event: View }).event).toMatchObject({
      title: '1回目',
      version: 2,
    })
    expect(db.prepare('SELECT count(*) AS n FROM event_members').get()).toEqual({ n: 1 })
  })

  it('変更で時刻を逆転させられない（片方だけの変更も）', async () => {
    const { env, admin } = await family()
    const ev = await create(env, admin)
    const res = await api(env, admin, `/events/${ev.id}`, 'PATCH', {
      version: 1,
      startAt: T + 2 * H,
    })
    expect(res.status).toBe(400)
    expect((await list(env, admin))[0]).toMatchObject({ startAt: T, version: 1 })
  })

  it('削除は版が要り、消した後は本人にも 404', async () => {
    const { env, admin } = await family()
    const ev = await create(env, admin)
    expect((await api(env, admin, `/events/${ev.id}`, 'DELETE')).status).toBe(400)
    expect((await api(env, admin, `/events/${ev.id}?version=9`, 'DELETE')).status).toBe(409)
    expect((await api(env, admin, `/events/${ev.id}?version=1`, 'DELETE')).status).toBe(200)
    expect((await api(env, admin, `/events/${ev.id}`)).status).toBe(404)
    expect(await list(env, admin)).toEqual([])
  })
})

describe('守り', () => {
  it('ログインしていなければ 401', async () => {
    const { env } = await family()
    expect((await api(env, '', `/events?from=${T}&to=${T + H}`)).status).toBe(401)
  })

  it('応答は Cache-Control: no-store', async () => {
    const { env, admin } = await family()
    const ev = await create(env, admin)
    for (const path of [`/events?from=${T}&to=${T + H}`, `/events/${ev.id}`, '/events/none']) {
      expect((await api(env, admin, path)).headers.get('cache-control')).toBe('no-store')
    }
  })
})
