import { app } from './index'
import { fail, reserve, settle } from './kondate/ai/budget'
import { setClaudeCallerForTest } from './kondate/ai/claude'
import { api, setup, setupFamily } from './test/login'

/*
 * こんだての AI（K-4。docs/plans/kondate-merge.md の 4.9・4.13）
 * - 本物の AI を呼ぶのは本番の公開先だけ。仮公開では外への送信も費用の予約も 0 件
 * - 上限の判定と予約は1つの書き込み
 * - 予約を解くのは、課金されていないと分かったときだけ
 */

const RECIPE_TEXT = `親子丼
材料（2人分）
鶏もも肉 200g
卵 3個
玉ねぎ 1/2個
作り方
1. 煮る`

async function family(key = 'sk-test') {
  const { env, db } = setup()
  const cookie = await setupFamily(env)
  const familyId = (db.prepare('SELECT id FROM families').get() as { id: string }).id
  db.prepare(
    `INSERT INTO kondate_settings (family_id, enabled_at, ng_confirmed_at, version, created_at, updated_at)
     VALUES (?, 1, 1, 1, 1, 1)`,
  ).run(familyId)
  const userId = (db.prepare('SELECT id FROM users').get() as { id: string }).id
  return {
    env: { ...env, ANTHROPIC_API_KEY: key, AI_MONTHLY_LIMIT_YEN: '100' },
    db,
    cookie,
    familyId,
    userId,
  }
}

/** 仮公開の URL（本番と同じ D1・秘密の値） */
function preview(env: object, cookie: string, path: string, body: unknown) {
  const origin = 'https://pr-39-ouchi.kondate-home.workers.dev'
  return app.request(
    `${origin}/api${path}`,
    {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    env,
  )
}

const calls = (db: ReturnType<typeof setup>['db']) =>
  db.prepare('SELECT status, cost_yen AS cost FROM kondate_ai_calls').all()

afterEach(() => setClaudeCallerForTest(null))

describe('AI を呼ぶ所', () => {
  it('仮公開では、鍵があっても外へ送らず、費用も予約しない（簡易な読み取りで答える）', async () => {
    const f = await family()
    const fake = vi.fn()
    setClaudeCallerForTest(fake)
    const res = await preview(f.env, f.cookie, '/kondate/recipes/parse', { text: RECIPE_TEXT })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { source: string }).source).toBe('rule')
    const img = await preview(f.env, f.cookie, '/kondate/recipes/parse-image', {
      images: [{ mediaType: 'image/jpeg', data: 'AAAA' }],
    })
    expect(img.status).toBe(422)
    const chat = await preview(f.env, f.cookie, '/kondate/chat', {
      messages: [{ role: 'user', text: '牛乳を買い物リストに' }],
      today: '2026-12-17',
      pantryNames: [],
      shoppingNames: [],
    })
    expect(((await chat.json()) as { source: string }).source).toBe('rule')
    expect(fake).not.toHaveBeenCalled()
    expect(calls(f.db)).toEqual([])
  })

  it('本番の公開先では AI を呼び、実際の額に精算する。使用額に出る', async () => {
    const f = await family()
    setClaudeCallerForTest(async () => ({
      ok: true,
      value: {
        name: '親子丼',
        minutes: 20,
        servings: 2,
        servingsWritten: true,
        ingredients: [{ raw: '卵 3個', name: '卵', quantity: 3, unit: '個', section: 'dairy' }],
        steps: ['煮る'],
        tags: [],
      } as never,
      model: 'claude-opus-5-5',
      inputTokens: 1000,
      outputTokens: 1000,
    }))
    const res = await api(f.env, f.cookie, '/kondate/recipes/parse', 'POST', { text: RECIPE_TEXT })
    expect(((await res.json()) as { source: string }).source).toBe('ai')
    expect(calls(f.db)).toEqual([{ status: 'done', cost: 4.5 }])
    const usage = await (await api(f.env, f.cookie, '/kondate/ai/usage')).json()
    expect(usage).toEqual({ monthYen: 4.5, limitYen: 100, enabled: true })
  })

  it('鍵が無ければ、本番でも AI を呼ばない', async () => {
    const f = await family('')
    const fake = vi.fn()
    setClaudeCallerForTest(fake)
    await api(f.env, f.cookie, '/kondate/recipes/parse', 'POST', { text: RECIPE_TEXT })
    expect(fake).not.toHaveBeenCalled()
    expect(
      ((await (await api(f.env, f.cookie, '/kondate/ai/usage')).json()) as { enabled: boolean })
        .enabled,
    ).toBe(false)
  })
})

describe('月の上限と精算', () => {
  it('残り 50 円に同時に 40 円を2件は、片方が必ず断られる', async () => {
    const f = await family()
    const b = { db: f.env.DB, familyId: f.familyId, userId: f.userId, limitYen: 100 }
    await reserve(b, { kind: 'chat', model: 'm', maxYen: 50 })
    const [x, y] = await Promise.all([
      reserve(b, { kind: 'chat', model: 'm', maxYen: 40 }),
      reserve(b, { kind: 'chat', model: 'm', maxYen: 40 }),
    ])
    expect([x, y].filter(Boolean)).toHaveLength(1)
  })

  it('上限は家族ごと', async () => {
    const f = await family()
    f.db.exec("INSERT INTO families VALUES ('f2', 'よその家', 'Asia/Tokyo', 0, 0)")
    const mine = { db: f.env.DB, familyId: f.familyId, userId: f.userId, limitYen: 100 }
    const other = { ...mine, familyId: 'f2' }
    expect(await reserve(mine, { kind: 'chat', model: 'm', maxYen: 100 })).toBeTruthy()
    expect(await reserve(other, { kind: 'chat', model: 'm', maxYen: 100 })).toBeTruthy()
    expect(await reserve(mine, { kind: 'chat', model: 'm', maxYen: 1 })).toBeNull()
  })

  it('API が断った（状態つき）ときだけ予約を解き、つながらなかったときは予約のまま', async () => {
    const f = await family()
    const b = { db: f.env.DB, familyId: f.familyId, userId: f.userId, limitYen: 100 }
    const rejected = await reserve(b, { kind: 'chat', model: 'm', maxYen: 30 })
    const unknown = await reserve(b, { kind: 'chat', model: 'm', maxYen: 30 })
    await fail(b, rejected ?? '', Object.assign(new Error('overloaded'), { status: 529 }))
    await fail(b, unknown ?? '', new Error('timeout'))
    const rows = f.db
      .prepare('SELECT id, status, cost_yen AS cost FROM kondate_ai_calls ORDER BY created_at, id')
      .all() as { id: string; status: string; cost: number }[]
    expect(rows.find((r) => r.id === rejected)).toMatchObject({ status: 'failed', cost: 0 })
    expect(rows.find((r) => r.id === unknown)).toMatchObject({ status: 'reserved', cost: 30 })
  })

  it('精算した額は、後の失敗で減らさない', async () => {
    const f = await family()
    const b = { db: f.env.DB, familyId: f.familyId, userId: f.userId, limitYen: 100 }
    const id = (await reserve(b, { kind: 'chat', model: 'm', maxYen: 30 })) ?? ''
    await settle(b, id, { model: 'm', inputTokens: 1000, outputTokens: 1000 })
    await fail(b, id, Object.assign(new Error('x'), { status: 500 }))
    expect(calls(f.db)).toEqual([{ status: 'done', cost: 4.5 }])
  })
})
