import { app } from './index'
import { DAY } from './lib/time'
import { APP, api, setup, setupFamily } from './test/login'

const startAt = Date.UTC(2027, 0, 11, 1) / 1000
const outing = { title: '遠足', startAt, endAt: startAt + 3600, visibility: 'full' }
const series = { ...outing, rrule: 'FREQ=DAILY;COUNT=4' }

async function family() {
  const { env, db } = setup()
  const cookie = await setupFamily(env)
  const { memberId, familyId, userId } = db
    .prepare(
      "SELECT id AS memberId, family_id AS familyId, user_id AS userId FROM members WHERE role='admin'",
    )
    .get() as { memberId: string; familyId: string; userId: string }
  db.prepare(
    'INSERT INTO kondate_settings(family_id,enabled_at,version,created_at,updated_at) VALUES(?,1,1,1,1)',
  ).run(familyId)
  const scope = { 'X-Prep-User': userId, 'X-Prep-Member': memberId, 'X-Prep-Family': familyId }
  const send = (
    path: string,
    method: string,
    body: unknown,
    headers: Record<string, string> = scope,
  ) =>
    app.request(
      `${APP}/api/events${path}`,
      {
        method,
        headers: { cookie, origin: APP, 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      },
      env,
    )
  async function save(path: string, method: string, body: unknown) {
    const res = await send(path, method, body)
    expect(res.status).toBe(method === 'POST' ? 201 : 200)
    return (await res.json()) as {
      event: { id: string }
      prepTarget?: { eventId: string; startAt: number; token: string }
    }
  }
  const buy = (target: object | undefined) =>
    api(env, cookie, '/kondate/event-shopping', 'POST', {
      memberId,
      familyId,
      action: 'add',
      name: '卵',
      itemId: 's-1',
      ...target,
    })
  const pack = (target: unknown, date = '2027-01-11') =>
    app.request(
      `${APP}/api/prep/event-items`,
      {
        method: 'POST',
        headers: { cookie, origin: APP, 'content-type': 'application/json', ...scope },
        body: JSON.stringify({ target, date, titles: ['水筒'] }),
      },
      env,
    )
  return { db, scope, send, save, buy, pack, env }
}

describe('予定の保存に続けて準備する', () => {
  it('本人・所属の不一致やヘッダーの不足、大人以外なら予定も書き込まない', async () => {
    const { scope, send, db } = await family()
    for (const headers of [
      { 'X-Prep-Family': scope['X-Prep-Family'] },
      ...Object.keys(scope).map((name) => ({ ...scope, [name]: 'old-scope' })),
    ]) {
      expect((await send('', 'POST', outing, headers)).status).toBe(403)
    }
    db.exec("UPDATE members SET role='child'")
    expect((await send('', 'POST', outing)).status).toBe(403)
    expect(db.prepare('SELECT id FROM events').all()).toEqual([])
    const noPrep = await send('', 'POST', outing, {})
    expect(noPrep.status).toBe(201)
    expect(await noPrep.json()).not.toHaveProperty('prepTarget')
  })

  it('従来の保存・非公開・時間帯のみ共有では追加先を返さない', async () => {
    const { send, save } = await family()
    expect(await (await send('', 'POST', outing, {})).json()).not.toHaveProperty('prepTarget')
    for (const visibility of ['private', 'busy']) {
      expect(await save('', 'POST', { ...outing, visibility })).not.toHaveProperty('prepTarget')
    }
  })

  it('保存した予定の最新版でのみ品を登録できる', async () => {
    const { save, buy } = await family()
    const first = await save('', 'POST', outing)
    const id = first.event.id
    expect(first.prepTarget).toMatchObject({ eventId: id, startAt })
    const updated = await save(`/${id}`, 'PATCH', { version: 1, title: '遊園地' })
    expect((await buy(first.prepTarget)).status).toBe(409)
    expect((await buy(updated.prepTarget)).status).toBe(200)
  })

  it('準備の再送時、初日・開始時刻の違い、日付変更、非公開化を検出して持ち物を止める', async () => {
    const { save, pack, db } = await family()
    const { event, prepTarget } = await save('', 'POST', outing)
    expect((await pack(prepTarget, '2027-01-12')).status).toBe(409)
    expect((await pack({ ...prepTarget, startAt: startAt + 60 })).status).toBe(409)
    const moved = await save(`/${event.id}`, 'PATCH', {
      version: 1,
      startAt: startAt + DAY,
      endAt: outing.endAt + DAY,
    })
    expect((await pack(prepTarget)).status).toBe(409)
    await save(`/${event.id}`, 'PATCH', { version: 2, visibility: 'private' })
    expect((await pack(moved.prepTarget, '2027-01-12')).status).toBe(409)
    expect(db.prepare('SELECT id FROM event_packing').all()).toEqual([])
  })

  it('照合後から一括登録までに予定の版が変わっても持ち物を登録しない', async () => {
    const { save, pack, db, env } = await family()
    const { prepTarget } = await save('', 'POST', outing)
    const batch = env.DB.batch.bind(env.DB)
    env.DB.batch = (statements) => {
      db.exec('UPDATE events SET version = version + 1')
      return batch(statements)
    }
    expect((await pack(prepTarget)).status).toBe(409)
    expect(db.prepare('SELECT id FROM event_packing').all()).toEqual([])
  })

  it('この回の移動後は実際の開始で紐づけ、分割先では新しい予定の初回を使う', async () => {
    const { save, buy, db, pack } = await family()
    const {
      event: { id },
    } = await save('', 'POST', series)
    const key = startAt + DAY
    const moved = await save(`/${id}/occurrences/${key}`, 'PUT', {
      version: 1,
      startAt: key + 3600,
    })
    expect(moved.prepTarget).toMatchObject({ eventId: id, startAt: key + 3600 })
    expect((await pack({ ...moved.prepTarget, startAt: key }, '2027-01-12')).status).toBe(409)
    expect((await pack(moved.prepTarget, '2027-01-12')).status).toBe(200)
    expect((await buy(moved.prepTarget)).status).toBe(200)
    expect(db.prepare('SELECT occurrence_key FROM event_shopping').get()).toEqual({
      occurrence_key: key,
    })
    const split = await save(`/${id}/split`, 'POST', { version: 2, key: key + DAY })
    expect(split.event.id).not.toBe(id)
    expect(split.prepTarget).toMatchObject({ eventId: split.event.id, startAt: key + DAY })
  })

  it('同じ開始時刻に重なる回、取消、別の回だけが初回の時刻にある場合は推測しない', async () => {
    const { save } = await family()
    const {
      event: { id },
    } = await save('', 'POST', series)
    const overlap = await save(`/${id}/occurrences/${startAt + DAY}`, 'PUT', {
      version: 1,
      startAt,
    })
    expect(overlap).not.toHaveProperty('prepTarget')
    const cancelled = await save(`/${id}/occurrences/${startAt}`, 'PUT', {
      version: 2,
      cancelled: true,
    })
    expect(cancelled).not.toHaveProperty('prepTarget')
    const edited = await save(`/${id}`, 'PATCH', { version: 3, title: 'お出かけ' })
    expect(edited).not.toHaveProperty('prepTarget')
  })
})
