import { DAY } from '../lib/time'
import { api, setup, setupFamily } from '../test/login'

const start = Date.UTC(2027, 0, 11, 1) / 1000
const daily = 'FREQ=DAILY;COUNT=4'
const time = (startAt: number) => ({ startAt, endAt: startAt + 3600 })
async function series(rrule: string | null = daily) {
  const { db, env } = setup()
  const cookie = await setupFamily(env)
  const created = await api(env, cookie, '/events', 'POST', {
    title: '旅行',
    visibility: 'full',
    ...time(start),
    rrule,
  })
  expect(created.status).toBe(201)
  const {
    event: { id },
  } = (await created.json()) as { event: { id: string } }
  db.exec(`INSERT INTO kondate_shopping_items
    (family_id,id,name,unit,section,manual,checked,created_at_ms,check_clock_ms,fields_clock_ms,seq)
    SELECT id,'s-1','水','','pantry',1,0,1,1,1,1 FROM families`)
  const link = (k: number) =>
    db.prepare("INSERT INTO event_shopping SELECT id,?,?,'s-1' FROM families").run(id, k)
  const keys = (eventId = id) =>
    db
      .prepare('SELECT occurrence_key AS k FROM event_shopping WHERE event_id=? ORDER BY k')
      .all(eventId)
      .map((r) => r.k)
  const patch = (version: number, body: object) =>
    api(env, cookie, `/events/${id}`, 'PATCH', { version, ...body })
  const split = (body: object) =>
    api(env, cookie, `/events/${id}/split`, 'POST', { version: 1, key: start + DAY, ...body })
  return { id, cookie, env, db, link, keys, patch, split }
}

describe('繰り返しの変更時の買い物', () => {
  it('日付が重なる全回移動、規則の短縮、延長で別の回に関連を移さない', async () => {
    const { link, keys, patch } = await series()
    link(start)
    link(start + DAY)
    expect((await patch(1, time(start + DAY))).status).toBe(200)
    expect(keys()).toEqual([start + DAY, start + 2 * DAY])
    expect((await patch(2, { rrule: 'FREQ=WEEKLY;COUNT=2' })).status).toBe(200)
    expect((await patch(3, { rrule: daily })).status).toBe(200)
    expect(keys()).toEqual([start + DAY])
  })
  it('この回以降は新しい予定に移し、該当しない回も品物は残す', async () => {
    const { link, keys, split, db } = await series()
    link(start)
    link(start + DAY)
    link(start + 2 * DAY)
    const response = await split({ ...time(start + DAY + 3600), rrule: 'FREQ=WEEKLY;COUNT=2' })
    expect(response.status).toBe(201)
    const { event } = (await response.json()) as { event: { id: string } }
    expect(keys()).toEqual([start])
    expect(keys(event.id)).toEqual([start + DAY + 3600])
    expect(db.prepare('SELECT name FROM kondate_shopping_items').all()).toEqual([{ name: '水' }])
  })
  it('単発を繰り返しに変えたら初回のみ、単発へ戻すときも初回のみ', async () => {
    const { link, keys, patch } = await series(null)
    link(0)
    expect((await patch(1, { rrule: daily })).status).toBe(200)
    expect(keys()).toEqual([start])
    link(start + DAY)
    expect((await patch(2, { rrule: null })).status).toBe(200)
    expect(keys()).toEqual([0])
    expect((await patch(3, { rrule: daily })).status).toBe(200)
    expect(keys()).toEqual([start])
  })
  it('取り消した回の買い物を単発に戻した際に復活させない', async () => {
    const { env, cookie, link, id, keys, patch } = await series()
    link(start)
    expect(
      (
        await api(env, cookie, `/events/${id}/occurrences/${start}`, 'PUT', {
          version: 1,
          cancelled: true,
        })
      ).status,
    ).toBe(200)
    expect((await patch(2, { rrule: null, confirm: true })).status).toBe(200)
    expect(keys()).toEqual([])
  })
  it.each(['全回', '分割'])(
    '%sの同時操作で未確認の回に関連が増えたら予定も含めてやり直す',
    async (mode) => {
      const { env, db, link, keys, patch, split } = await series()
      link(start + DAY)
      const batch = env.DB.batch.bind(env.DB)
      vi.spyOn(env.DB, 'batch').mockImplementationOnce((statements) => {
        link(start + 2 * DAY)
        return batch(statements)
      })
      const response = mode === '全回' ? await patch(1, time(start + DAY)) : await split({})
      expect(response.status).toBe(409)
      expect(keys()).toEqual([start + DAY, start + 2 * DAY])
      expect(db.prepare('SELECT version,start_at FROM events').all()).toEqual([
        { version: 1, start_at: start },
      ])
    },
  )
})
