import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { route } from '@/test/route'
import { DAY, startOfDay } from './date'
import { EventForm } from './EventForm'
import type { DetailedEvent } from './types'

const day = { y: 2026, m: 12, d: 21 }
const startAt = startOfDay(day) + 10 * 3600
const viewer = { userId: 'u1', memberId: 'm1', familyId: 'f1' }
const event: DetailedEvent = {
  id: 'e1',
  title: '遠足',
  visibility: 'full',
  mine: true,
  memberIds: [],
  ownerMemberId: 'm1',
  allDay: false,
  startAt,
  endAt: startAt + 3600,
  location: null,
  memo: null,
  category: null,
  version: 1,
}
const prepTarget = { eventId: 'e1', startAt, token: 'v1' }
const choices = [{ name: 'お茶', itemId: 's-1' }]
const ok = () => Response.json({ ok: true })
const clicked = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const enter = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } })
const endpoint = 'POST /api/kondate/event-shopping'

function form(extra: Parameters<typeof route>[0] = {}, edit = false) {
  const calls = route({
    'GET /api/notify/reminders/e1': () => Response.json({ minutesBefore: null }),
    'GET /api/kondate/event-shopping': () => Response.json({ viewer, choices, links: [] }),
    'POST /api/events': () => Response.json({ event, prepTarget }),
    'POST /api/prep/event-items': ok,
    [endpoint]: ok,
    ...extra,
  })
  const done = vi.fn()
  const mismatch = vi.fn()
  const cancel = vi.fn()
  render(
    <EventForm
      day={day}
      members={[]}
      event={edit ? event : undefined}
      prepScope={{ ...viewer, onMismatch: mismatch }}
      onSaved={done}
      onCancel={cancel}
      onDeleted={vi.fn()}
    />,
  )
  if (!edit) enter('件名', event.title)
  const writes = () => calls.filter((c) => !c.key.startsWith('GET'))
  return { done, calls, writes, cancel, mismatch }
}

afterEach(() => vi.unstubAllGlobals())

it('保存まで書き込まず、予定と持ち物の成功後に未完了の買い物だけ同じIDで再試行する', async () => {
  let attempts = 0
  const { writes, done } = form({ [endpoint]: () => (++attempts === 1 ? Response.error() : ok()) })
  clicked('持ち物・買い物')
  clicked('水筒')
  clicked('買い物')
  await screen.findByLabelText('買うもの')
  enter('買うもの', 'おにぎり')
  fireEvent.keyDown(screen.getByLabelText('買うもの'), { key: 'Enter' })
  expect(writes()).toEqual([])
  clicked('保存する')
  await screen.findByText('予定は保存しました')
  expect(done).not.toHaveBeenCalled()
  expect(writes().map((c) => c.key)).toEqual([
    'POST /api/events',
    'POST /api/prep/event-items',
    endpoint,
  ])
  expect(writes()[0].body).not.toHaveProperty('shopping')
  expect(writes()[1].body).toEqual({ date: '2026-12-21', titles: ['水筒'], target: prepTarget })
  expect(writes()[2].body).toMatchObject({
    ...prepTarget,
    action: 'add',
    name: 'おにぎり',
    itemId: expect.stringMatching(/^s-/),
  })
  clicked('残りの準備だけ再試行')
  await waitFor(() => expect(done).toHaveBeenCalledTimes(1))
  expect(writes()).toHaveLength(4)
  expect(writes()[3]).toEqual(writes()[2])
})

it('選んだ既存品が先に購入されても、後の品は保存する', async () => {
  const { writes } = form({
    [endpoint]: (init) =>
      JSON.parse(String(init?.body)).action === 'link'
        ? Response.json({ error: { message: '購入済み' } }, { status: 409 })
        : ok(),
  })
  clicked('持ち物・買い物')
  clicked('買い物')
  await screen.findByLabelText('買うもの')
  enter('買うもの', 'お茶')
  expect(screen.getByRole('button', { name: '追加' })).toBeDisabled()
  clicked('お茶')
  enter('買うもの', 'のり')
  clicked('追加')
  clicked('保存する')
  await screen.findByText('購入済み')
  expect(writes()[1].body).toMatchObject({ action: 'link', itemId: 's-1' })
  expect(writes()[2].body).toMatchObject({ action: 'add', name: 'のり' })
  expect(screen.queryByText(/のり/)).toBeNull()
})

it('入力途中は保存を止め、やめると既存品を外す操作も取り消す', async () => {
  const { cancel, writes } = form(
    {
      'GET /api/kondate/event-shopping': () =>
        Response.json({
          viewer,
          choices,
          links: [{ ...prepTarget, ...choices[0], checked: false }],
        }),
    },
    true,
  )
  clicked('持ち物・買い物')
  clicked('買い物')
  await screen.findByLabelText('買うもの')
  clicked('お茶を予定から外す')
  enter('買うもの', 'のり')
  clicked('保存する')
  expect(screen.getByRole('alert')).toHaveTextContent('入力中')
  clicked('やめる')
  expect(cancel).toHaveBeenCalled()
  expect(writes()).toEqual([])
})

it.each(['時間帯のみ共有', '完全非公開'])('%sに切り替えたら品物は送らない', async (name) => {
  const { writes, done } = form()
  clicked('持ち物・買い物')
  clicked('帽子')
  fireEvent.click(screen.getByLabelText(name))
  expect(screen.queryByText('持ち物・買い物')).toBeNull()
  clicked('保存する')
  await waitFor(() => expect(done).toHaveBeenCalled())
  expect(writes()).toHaveLength(1)
  expect(JSON.stringify(writes())).not.toContain('帽子')
})

it('買い物の所属が違ったら品物を表示しない', async () => {
  const { mismatch } = form({
    'GET /api/kondate/event-shopping': () =>
      Response.json({ viewer: { ...viewer, familyId: 'other' }, choices, links: [] }),
  })
  clicked('持ち物・買い物')
  clicked('買い物')
  await waitFor(() => expect(mismatch).toHaveBeenCalled())
  expect(screen.queryByText('「いつでも」から選ぶ')).toBeNull()
})

it('ほかの端末の変更を読み直したら、移動後の予定の品を表示する', async () => {
  const latest = { ...event, startAt: startAt + DAY, endAt: event.endAt + DAY, version: 2 }
  const { calls } = form(
    { 'PATCH /api/events/e1': () => Response.json({ event: latest }, { status: 409 }) },
    true,
  )
  clicked('持ち物・買い物')
  clicked('保存する')
  fireEvent.click(await screen.findByText('最新の内容で編集し直す'))
  clicked('買い物')
  await screen.findByLabelText('買うもの')
  expect(calls.at(-1)?.key).toContain(`from=${startOfDay(day) + DAY}`)
})

it('予定の保存に失敗しても選んだ準備は残り、持ち物に失敗したときに対象版が違えば買い物も止める', async () => {
  let attempts = 0
  const { writes } = form({
    'POST /api/events': () =>
      ++attempts === 1
        ? Response.json({ error: { message: '予定を確認' } }, { status: 400 })
        : Response.json({ event, prepTarget }),
    'POST /api/prep/event-items': () =>
      Response.json({ error: { message: '予定が変わりました' } }, { status: 409 }),
  })
  clicked('持ち物・買い物')
  clicked('水筒')
  clicked('買い物')
  await screen.findByLabelText('買うもの')
  enter('買うもの', 'パン')
  clicked('追加')
  clicked('保存する')
  await screen.findByText(/保存できませんでした/)
  expect(writes()).toHaveLength(1)
  clicked('保存する')
  await screen.findByText('予定は保存しました')
  expect(screen.queryByText('残りの準備だけ再試行')).toBeNull()
  expect(writes().map((c) => c.key)).toEqual([
    'POST /api/events',
    'POST /api/events',
    'POST /api/prep/event-items',
  ])
})

it.each(['時間帯のみ共有', '完全非公開'])(
  '既存の予定を%sにすると表示と再共有の扱いを保存前に案内する',
  async (name) => {
    const { writes } = form({}, true)
    fireEvent.click(screen.getByLabelText(name))
    expect(await screen.findByRole('status')).toHaveTextContent(/件数から外れ.*戻すと再び表示/)
    expect(writes()).toHaveLength(0)
  },
)

it('持ち物だけ失敗しても予定を作り直さず、保存した回へ同じ内容で再試行する', async () => {
  let attempts = 0
  const { writes, done } = form({
    'POST /api/prep/event-items': () => (++attempts === 1 ? Response.error() : ok()),
  })
  clicked('持ち物・買い物')
  enter('持ち物の名前', '着替え袋')
  clicked('追加')
  clicked('保存する')
  expect(await screen.findByRole('alert')).toHaveTextContent('着替え袋')
  clicked('残りの準備だけ再試行')
  await waitFor(() => expect(done).toHaveBeenCalledTimes(1))
  expect(writes()).toHaveLength(3)
  expect(writes()[1]).toEqual({
    key: 'POST /api/prep/event-items',
    body: { date: '2026-12-21', titles: ['着替え袋'], target: prepTarget },
  })
  expect(writes()[2]).toEqual(writes()[1])
  for (const [, init] of vi.mocked(fetch).mock.calls) {
    const headers = new Headers(init?.headers)
    expect(headers.get('X-Prep-User')).toBe(viewer.userId)
    expect(headers.get('X-Prep-Member')).toBe(viewer.memberId)
    expect(headers.get('X-Prep-Family')).toBe(viewer.familyId)
  }
})

it('予定の応答で回を特定できなければ、日付から選ばず週表示へ案内する', async () => {
  const { writes } = form({ 'POST /api/events': () => Response.json({ event }) })
  clicked('持ち物・買い物')
  clicked('水筒')
  clicked('保存する')
  expect(await screen.findByRole('alert')).toHaveTextContent(/水筒.*週表示/)
  expect(screen.queryByText('残りの準備だけ再試行')).toBeNull()
  expect(writes()).toHaveLength(1)
})

const confirmation = (count: number) =>
  Response.json(
    {
      error: { code: 'packing_confirmation', message: '非表示の品名' },
      packingConfirmation: { count, token: `confirmation-${count}` },
    },
    { status: 409 },
  )
const tokenOf = (init?: RequestInit) => new Headers(init?.headers).get('X-Packing-Confirmation')

it('中止すれば予定も品も残し、やり直しでは新しい件数と確認値を使う', async () => {
  const tokens: (string | null)[] = []
  const { writes } = form(
    {
      'DELETE /api/events/e1?version=1': (init) => {
        tokens.push(tokenOf(init))
        return tokens.length === 3 ? ok() : confirmation(tokens.length)
      },
    },
    true,
  )
  clicked('この予定を消す')
  clicked('消す')
  expect(await screen.findByRole('alert')).toHaveTextContent('持ち物も1点消えます')
  clicked('中止する')
  expect(writes()).toHaveLength(1)
  expect(screen.queryByRole('alert')).toBeNull()
  clicked('この予定を消す')
  clicked('消す')
  expect(await screen.findByRole('alert')).toHaveTextContent('持ち物も2点消えます')
  clicked('持ち物も消す')
  await waitFor(() => expect(tokens).toEqual([null, null, 'confirmation-2']))
  expect(writes()[2]).toEqual(writes()[0])
})

it('子ども本人が共有を狭めた予定の一回を取り消すときは件数だけで再確認する', async () => {
  const tokens: (string | null)[] = []
  const calls = route({
    [`PUT /api/events/e1/occurrences/${startAt}`]: (init) => {
      tokens.push(tokenOf(init))
      return tokens.length === 3 ? ok() : confirmation(tokens.length)
    },
  })
  const deleted = vi.fn()
  render(
    <EventForm
      day={day}
      members={[]}
      mode="occurrence"
      event={{ ...event, visibility: 'private', rrule: 'FREQ=DAILY', occurrenceKey: startAt }}
      onSaved={vi.fn()}
      onDeleted={deleted}
      onCancel={vi.fn()}
    />,
  )
  expect(screen.queryByText('持ち物・買い物')).toBeNull()
  clicked('この回を取り消す')
  clicked('消す')
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'この回を取り消すと、持ち物も1点消えます',
  )
  expect(screen.queryByText(/非表示の品名/)).toBeNull()
  clicked('持ち物も消す')
  expect(await screen.findByRole('alert')).toHaveTextContent('持ち物も2点消えます')
  expect(deleted).not.toHaveBeenCalled()
  clicked('持ち物も消す')
  await waitFor(() => expect(deleted).toHaveBeenCalledTimes(1))
  expect(tokens).toEqual([null, 'confirmation-1', 'confirmation-2'])
  expect(calls.map((c) => c.body)).toEqual(Array(3).fill({ version: 1, cancelled: true }))
})

it('確認後の入力変更で確認を破棄する。確定時も例外の確認とは区別する', async () => {
  const tokens: (string | null)[] = []
  const { writes, done } = form(
    {
      'PATCH /api/events/e1': (init) => {
        tokens.push(tokenOf(init))
        return tokens.length === 3
          ? Response.json({ event, prepTarget })
          : confirmation(tokens.length)
      },
    },
    true,
  )
  clicked('持ち物・買い物')
  clicked('タオル')
  clicked('保存する')
  expect(await screen.findByRole('alert')).toHaveTextContent('持ち物も1点消えます')
  expect(screen.getByRole('button', { name: '保存する' })).toBeDisabled()
  enter('件名', '新しい予定')
  expect(screen.queryByRole('alert')).toBeNull()
  clicked('保存する')
  expect(await screen.findByRole('alert')).toHaveTextContent('持ち物も2点消えます')
  clicked('持ち物を消して保存する')
  await waitFor(() => expect(done).toHaveBeenCalledOnce())
  expect(tokens).toEqual([null, null, 'confirmation-2'])
  expect(writes()[1].body).toMatchObject({ title: '新しい予定', confirm: false })
  expect(writes()[2]).toEqual(writes()[1])
  expect(writes()[3].body).toEqual({ date: '2026-12-21', titles: ['タオル'], target: prepTarget })
  expect(tokenOf(vi.mocked(fetch).mock.calls.at(-1)?.[1])).toBeNull()
})

it('この回以降の分割で例外と持ち物を順に確認し、新しい系列の先頭に追加する', async () => {
  const tokens: (string | null)[] = []
  const target = { eventId: 'new', startAt, token: 'new-version' }
  const calls = route({
    'POST /api/events/e1/split': (init) => {
      tokens.push(tokenOf(init))
      if (tokens.length === 1) return Response.json({ affected: [startAt + DAY] }, { status: 409 })
      return tokens.length === 2 ? confirmation(2) : Response.json({ prepTarget: target })
    },
    'POST /api/prep/event-items': ok,
  })
  const done = vi.fn()
  render(
    <EventForm
      day={day}
      members={[]}
      mode="split"
      prepScope={viewer}
      event={{ ...event, rrule: 'FREQ=DAILY', occurrenceKey: startAt }}
      onSaved={done}
      onDeleted={vi.fn()}
      onCancel={vi.fn()}
    />,
  )
  clicked('持ち物・買い物')
  expect(screen.getByText(/初回のみ/)).toBeVisible()
  clicked('水筒')
  clicked('保存する')
  await screen.findByRole('alert')
  clicked('消して保存する')
  expect(await screen.findByRole('alert')).toHaveTextContent('持ち物も2点消えます')
  clicked('持ち物を消して保存する')
  await waitFor(() => expect(done).toHaveBeenCalledOnce())
  expect(tokens).toEqual([null, null, 'confirmation-2'])
  expect(calls[1].body).toMatchObject({ confirm: true })
  expect(calls[2]).toEqual(calls[1])
  expect(calls[3].body).toEqual({ date: '2026-12-21', titles: ['水筒'], target })
})

it.each(['POST /api/events', 'POST /api/prep/event-items'])(
  '%s で別タブのログイン変更が判明した場合は品名を消し再試行しない',
  async (key) => {
    const { mismatch } = form({
      [key]: () => Response.json({ error: { code: 'scope_changed' } }, { status: 403 }),
    })
    clicked('持ち物・買い物')
    enter('持ち物の名前', '専用タオル')
    clicked('追加')
    clicked('保存する')
    expect(await screen.findByRole('alert')).toHaveTextContent('ログイン状態')
    expect(mismatch).toHaveBeenCalledOnce()
    expect(screen.queryByText(/専用タオル/)).toBeNull()
    expect(screen.queryByText('残りの準備だけ再試行')).toBeNull()
  },
)
