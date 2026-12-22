import { app } from './index'
import { APP, api, invite, join, setup, setupFamily, type TestEnv } from './test/login'
import { periodKey } from './todos/share'

/* Todo（PR 3-1。architecture.md の 3.5・4章） */

type Json = Record<string, unknown> & { id: string }

async function family() {
  const s = setup()
  const admin = await setupFamily(s.env)
  const { cookie: spouse } = await join(s.env, await invite(s.env, admin))
  const child = await api(s.env, admin, '/family/members', 'POST', {
    displayName: 'こたろう',
    color: '#e9a03b',
    shortLabel: 'こ',
    role: 'child',
  })
  const { id: childId } = (await child.json()) as { id: string }
  return { ...s, admin, spouse, childId }
}

async function create(env: TestEnv, cookie: string, body: Record<string, unknown>) {
  const res = await api(env, cookie, '/todos', 'POST', { kind: 'shared', title: 'x', ...body })
  expect(res.status).toBe(201)
  return ((await res.json()) as { todo: Json }).todo
}

async function list(env: TestEnv, cookie: string) {
  return ((await (await api(env, cookie, '/todos')).json()) as { todos: Json[] }).todos
}

describe('個人用の出し分け', () => {
  it('個人用は本人だけ。家族の一覧・1件・履歴・変更のどこにも出ない', async () => {
    const { env, admin, spouse } = await family()
    const t = await create(env, admin, {
      kind: 'personal',
      title: 'ひみつの買い物',
      memo: 'ひみつのメモ',
      items: [{ title: 'ひみつの品' }],
    })
    await api(env, admin, `/todos/${t.id}/complete`, 'POST', {})
    expect((await list(env, admin)).map((x) => x.title)).toEqual(['ひみつの買い物'])

    const texts = [
      JSON.stringify(await list(env, spouse)),
      await (await api(env, spouse, `/todos/${t.id}`)).text(),
      await (await api(env, spouse, '/todos/history')).text(),
      await (await api(env, spouse, `/todos/${t.id}`, 'PATCH', { version: 1, title: 'y' })).text(),
      await (await api(env, spouse, `/todos/${t.id}/complete`, 'POST', {})).text(),
    ]
    for (const text of texts) {
      for (const s of ['ひみつ', t.id]) expect(text).not.toContain(s)
    }
    expect((await api(env, spouse, `/todos/${t.id}`)).status).toBe(404)
    expect((await api(env, spouse, `/todos/${t.id}/complete`, 'POST', {})).status).toBe(404)
  })

  it('件数は、ほかの家族の個人用が「ある」ときと「0件」のときで同じ', async () => {
    const { env, admin, spouse } = await family()
    await create(env, admin, { title: '共通', dueAt: 1_699_999_980 })
    const before = await (await api(env, spouse, '/todos/summary')).json()
    await create(env, admin, { kind: 'personal', title: '個人', dueAt: 1_699_999_980 })
    await create(env, admin, { kind: 'personal', title: '個人2' })
    const after = await (await api(env, spouse, '/todos/summary')).json()
    expect(after).toEqual(before)
    expect(before).toEqual({ open: 1, overdue: 1 })
    expect(await (await api(env, admin, '/todos/summary')).json()).toEqual({ open: 3, overdue: 2 })
  })

  it('家族共通・担当者指定は家族が見て完了できる。担当者は家族のプロフィールだけ', async () => {
    const { env, admin, spouse, childId } = await family()
    const t = await create(env, admin, {
      kind: 'assigned',
      assigneeMemberId: childId,
      title: '宿題',
    })
    expect((await list(env, spouse))[0]).toMatchObject({ title: '宿題', assigneeMemberId: childId })
    expect((await api(env, spouse, `/todos/${t.id}/complete`, 'POST', {})).status).toBe(200)
    const bad = await api(env, admin, '/todos', 'POST', {
      kind: 'assigned',
      title: 'x',
      assigneeMemberId: 'nobody',
    })
    expect(bad.status).toBe(400)
  })

  it('種類を変えられるのは作った本人だけ（家族共通をほかの人の個人用にして隠せない）', async () => {
    const { env, admin, spouse } = await family()
    const t = await create(env, admin, { title: '共通' })
    const res = await api(env, spouse, `/todos/${t.id}`, 'PATCH', { version: 1, kind: 'personal' })
    expect(res.status).toBe(403)
    expect(await list(env, admin)).toHaveLength(1)
  })
})

describe('完了', () => {
  it('同時に2人が完了しても1回だけ。取り消し・もう一度ができる', async () => {
    const { env, admin, spouse, db } = await family()
    const t = await create(env, admin, { title: '回覧板' })
    const [a, b] = await Promise.all([
      api(env, admin, `/todos/${t.id}/complete`, 'POST', {}),
      api(env, spouse, `/todos/${t.id}/complete`, 'POST', {}),
    ])
    const r = [(await a.json()) as Json, (await b.json()) as Json]
    expect(r.map((x) => x.already).sort()).toEqual([false, true])
    expect(db.prepare('SELECT count(*) AS n FROM todo_completions').get()).toEqual({ n: 1 })
    expect((await list(env, admin))[0]?.done).toMatchObject({ at: expect.any(Number) })
    await api(env, spouse, `/todos/${t.id}/undo`, 'POST', {})
    expect((await list(env, admin))[0]?.done).toBeNull()
    await api(env, spouse, `/todos/${t.id}/complete`, 'POST', {})
    expect((await list(env, admin))[0]?.done).not.toBeNull()
    expect(db.prepare('SELECT count(*) AS n FROM todo_completions').get()).toEqual({ n: 1 })
  })

  it('完了履歴の取り消しでは、同じ時刻でも家族が完了し直した記録を消さない', async () => {
    const { env, admin, spouse, db } = await family()
    const t = await create(env, admin, {})
    const path = `/todos/${t.id}`
    const done = (await (await api(env, admin, `${path}/complete`, 'POST', {})).json()) as Json
    const request = { key: 'once', completedAt: done.completedAt, completedBy: done.completedBy }
    expect((await api(env, admin, `${path}/undo`, 'POST', request)).status).toBe(200)
    await api(env, spouse, `${path}/complete`, 'POST', {})
    db.prepare('UPDATE todo_completions SET completed_at = ? WHERE todo_id = ?').run(
      done.completedAt as number,
      t.id,
    )
    expect((await api(env, admin, `${path}/undo`, 'POST', request)).status).toBe(409)
    expect((await list(env, admin))[0]?.done).not.toBeNull()
  })

  it('履歴から前の回を誤って取り消さない', async () => {
    const { env, admin } = await family()
    const t = await create(env, admin, { repeat: 'weekly' })
    const key = 'W2020-01-06'
    const done = (await (
      await api(env, admin, `/todos/${t.id}/complete`, 'POST', { key })
    ).json()) as Json
    expect((await api(env, admin, `/todos/${t.id}/undo`, 'POST', { ...done, key })).status).toBe(
      409,
    )
    const history = (await (await api(env, admin, '/todos/history')).json()) as { history: Json[] }
    expect(history.history).toHaveLength(1)
  })

  it('毎週の Todo は、今週の回だけが完了になり、翌週の回は未完了のまま', async () => {
    const { env, admin, db } = await family()
    const t = await create(env, admin, { title: '上履きを洗う', repeat: 'weekly' })
    const thisWeek = periodKey('weekly', Math.floor(Date.now() / 1000))
    expect(t.occurrenceKey).toBe(thisWeek)
    // 先週の回を完了しても、今週は未完了のまま
    await api(env, admin, `/todos/${t.id}/complete`, 'POST', { key: 'W2020-01-06' })
    expect((await list(env, admin))[0]?.done).toBeNull()
    await api(env, admin, `/todos/${t.id}/complete`, 'POST', {})
    expect((await list(env, admin))[0]?.done).not.toBeNull()
    expect(db.prepare('SELECT occurrence_key AS k FROM todo_completions ORDER BY k').all()).toEqual(
      [{ k: 'W2020-01-06' }, { k: thisWeek }],
    )
    // 1回だけの Todo に、回の識別子は付けられない
    const once = await create(env, admin, { title: '1回' })
    expect(
      (await api(env, admin, `/todos/${once.id}/complete`, 'POST', { key: 'W2020-01-06' })).status,
    ).toBe(400)
  })

  it('回の識別子は日本時間で決まる（日曜の夜は、その週の月曜の回）', () => {
    // 2027-01-10（日）23:30 JST = 2027-01-10 14:30 UTC
    const t = Date.UTC(2027, 0, 10, 14, 30) / 1000
    expect(periodKey('weekly', t)).toBe('W2027-01-04')
    expect(periodKey('daily', t)).toBe('D2027-01-10')
    expect(periodKey('monthly', t)).toBe('M2027-01')
    // 2027-01-10 15:30 UTC は JST で月曜 0:30
    expect(periodKey('weekly', t + 3600)).toBe('W2027-01-11')
    expect(periodKey(null, t)).toBe('once')
  })

  it('履歴を名前と日付で探せる', async () => {
    const { env, admin } = await family()
    const a = await create(env, admin, { title: '上履きを洗う' })
    const b = await create(env, admin, { title: '回覧板' })
    await api(env, admin, `/todos/${a.id}/complete`, 'POST', {})
    await api(env, admin, `/todos/${b.id}/complete`, 'POST', {})
    const found = (await (await api(env, admin, '/todos/history?q=上履き')).json()) as {
      history: Json[]
    }
    expect(found.history.map((h) => h.title)).toEqual(['上履きを洗う'])
    const none = (await (await api(env, admin, '/todos/history?from=0&to=1')).json()) as {
      history: Json[]
    }
    expect(none.history).toEqual([])
    // LIKE の記号は文字として扱う
    const pct = (await (await api(env, admin, '/todos/history?q=%25')).json()) as {
      history: Json[]
    }
    expect(pct.history).toEqual([])
  })
})

describe('変更・サブタスク・削除', () => {
  it('版が合えば変わり、サブタスクを入れ替える。古い版は 409', async () => {
    const { env, admin, spouse } = await family()
    const t = await create(env, admin, { title: '旅行の準備', items: [{ title: '水着' }] })
    const res = await api(env, spouse, `/todos/${t.id}`, 'PATCH', {
      version: 1,
      priority: 3,
      items: [{ title: '水着', done: true }, { title: 'タオル' }],
    })
    expect(res.status).toBe(200)
    const after = ((await res.json()) as { todo: Json }).todo
    expect(after).toMatchObject({ priority: 3, version: 2 })
    expect(after.items).toEqual([
      { id: expect.any(String), title: '水着', done: true },
      { id: expect.any(String), title: 'タオル', done: false },
    ])
    expect(
      (await api(env, admin, `/todos/${t.id}`, 'PATCH', { version: 1, title: 'z' })).status,
    ).toBe(409)
  })

  it('サブタスクのチェックは版なしで切り替えられる', async () => {
    const { env, admin } = await family()
    const t = await create(env, admin, { items: [{ title: 'A' }] })
    const item = (t.items as Json[])[0] as Json
    expect(
      (await api(env, admin, `/todos/${t.id}/items/${item.id}`, 'POST', { done: true })).status,
    ).toBe(200)
    expect((await list(env, admin))[0]?.items).toEqual([expect.objectContaining({ done: true })])
    // チェックで版が進むので、古い版の PATCH は 409（保存済みのチェックを戻さない）
    expect(
      (await api(env, admin, `/todos/${t.id}`, 'PATCH', { version: 1, title: 'z' })).status,
    ).toBe(409)
  })

  it('入力の検査と削除', async () => {
    const { env, admin } = await family()
    for (const b of [
      { title: '' },
      { kind: 'public' },
      { priority: 4 },
      { dueAt: 123 },
      { repeat: 'yearly' },
      { kind: 'assigned' },
    ]) {
      const res = await api(env, admin, '/todos', 'POST', { kind: 'shared', title: 'x', ...b })
      expect([b, res.status]).toEqual([b, 400])
    }
    const t = await create(env, admin, {})
    expect((await api(env, admin, `/todos/${t.id}?version=1`, 'DELETE')).status).toBe(200)
    expect(await list(env, admin)).toEqual([])
    expect((await api(env, admin, '/todos')).headers.get('cache-control')).toBe('no-store')
  })
})

describe('予定への紐づけ（3-3）', () => {
  const T = Date.UTC(2027, 0, 10, 5, 0) / 1000

  async function event(env: TestEnv, cookie: string, visibility: string) {
    const res = await api(env, cookie, '/events', 'POST', {
      title: `${visibility}の歯医者`,
      startAt: T,
      endAt: T + 3600,
      visibility,
    })
    return ((await res.json()) as { event: Json }).event
  }

  it('家族には、内容まで共有の予定への紐づけだけを返す', async () => {
    const { env, admin, spouse } = await family()
    for (const v of ['full', 'busy', 'private']) {
      const ev = await event(env, admin, v)
      await create(env, admin, { title: `準備（${v}）`, eventId: ev.id })
    }
    const mine = await list(env, admin)
    expect(mine.map((t) => t.eventTitle).sort()).toEqual([
      'busyの歯医者',
      'fullの歯医者',
      'privateの歯医者',
    ])
    const theirs = await list(env, spouse)
    expect(theirs.map((t) => [t.title, t.eventId === null, t.eventTitle])).toEqual(
      expect.arrayContaining([
        ['準備（full）', false, 'fullの歯医者'],
        ['準備（busy）', true, null],
        ['準備（private）', true, null],
      ]),
    )
    const text = JSON.stringify(theirs)
    expect(text).not.toContain('busyの歯医者')
    expect(text).not.toContain('privateの歯医者')
  })

  it('後から予定を非公開にすると、家族の Todo から予定をたどれなくなる', async () => {
    const { env, admin, spouse } = await family()
    const ev = await event(env, admin, 'full')
    await create(env, admin, { title: '準備', eventId: ev.id })
    expect((await list(env, spouse))[0]?.eventTitle).toBe('fullの歯医者')
    await api(env, admin, `/events/${ev.id}`, 'PATCH', { version: 1, visibility: 'private' })
    expect((await list(env, spouse))[0]).toMatchObject({ eventId: null, eventTitle: null })
  })

  it('見えない予定には紐づけられない。家族が編集しても、見えない紐づけは外れない', async () => {
    const { env, admin, spouse, db } = await family()
    const hidden = await event(env, admin, 'busy')
    const bad = await api(env, spouse, '/todos', 'POST', {
      kind: 'shared',
      title: 'x',
      eventId: hidden.id,
    })
    expect(bad.status).toBe(400)
    const t = await create(env, admin, { title: '準備', eventId: hidden.id })
    await api(env, spouse, `/todos/${t.id}`, 'PATCH', { version: 1, title: '準備（変更）' })
    expect(db.prepare('SELECT event_id AS e FROM todos').get()).toEqual({ e: hidden.id })
  })

  it('消された予定への紐づけは、本人にも返さない', async () => {
    const { env, admin } = await family()
    const ev = await event(env, admin, 'full')
    await create(env, admin, { title: '準備', eventId: ev.id })
    await api(env, admin, `/events/${ev.id}?version=1`, 'DELETE')
    expect((await list(env, admin))[0]).toMatchObject({ eventId: null, eventTitle: null })
  })
})

it('別タブでログインを変えた後のホームからは一覧も完了も扱えない', async () => {
  const { env, admin, spouse, db } = await family()
  const t = await create(env, admin, {})
  const m = db.prepare("SELECT user_id,id,family_id FROM members WHERE role='admin'").get()
  const call = (cookie: string, post = false) =>
    app.request(
      APP + '/api/todos' + (post ? '/' + t.id + '/complete' : ''),
      {
        method: post ? 'POST' : 'GET',
        headers: {
          cookie,
          origin: APP,
          'content-type': 'application/json',
          'X-Todo-Viewer': JSON.stringify([m?.user_id, m?.id, m?.family_id]),
        },
        body: post ? JSON.stringify({ key: 'once' }) : undefined,
      },
      env,
    )
  expect((await call(admin)).status).toBe(200)
  expect((await call(spouse)).status).toBe(403)
  expect((await call(spouse, true)).status).toBe(403)
  expect((await list(env, admin))[0].done).toBeNull()
})
