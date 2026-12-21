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
    'POST /api/prep/packing': ok,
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
    'POST /api/prep/packing',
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
    'POST /api/prep/packing': () =>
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
    'POST /api/prep/packing',
  ])
})
