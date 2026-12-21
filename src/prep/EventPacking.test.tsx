import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DetailedEvent } from '@/schedule/types'
import { route } from '@/test/route'
import { EventPacking } from './EventPacking'

const startAt = Date.UTC(2027, 0, 10, 15) / 1000
const event: DetailedEvent = {
  id: 'id',
  mine: true,
  title: '動物園',
  memberIds: [],
  ownerMemberId: null,
  allDay: true,
  visibility: 'full',
  location: null,
  memo: null,
  category: null,
  startAt,
  endAt: startAt + 86400 * 3,
}
const get = 'GET /api/prep/items?date=2027-01-11'
const post = 'POST /api/prep/items'
const item = { id: 'water', title: '水筒', kind: 'item', checked: true, memberId: null }
const button = (name: string) => screen.findByRole('button', { name })

afterEach(() => vi.unstubAllGlobals())

it.each(['busy', 'private'] as const)(
  '本人の予定でも %s なら家族の準備に触れない',
  (visibility) => {
    const calls = route({})
    const { container } = render(<EventPacking event={{ ...event, visibility }} canEdit />)
    expect(container).toBeEmptyDOMElement()
    expect(calls).toHaveLength(0)
  },
)

it.each([
  ['家族旅行', '旅行'],
  ['スイミング', '習い事'],
  ['旅行中止', 'お出かけ'],
])('「%s」は%sを開く。品物は未選択で自動追加しない', async (title, name) => {
  const calls = route({ [get]: () => Response.json({ items: [] }) })
  render(<EventPacking event={{ ...event, title }} canEdit />)
  expect(await button(name)).toHaveAttribute('aria-pressed', 'true')
  expect(await button('家族の持ち物に追加')).toBeDisabled()
  expect(calls).toHaveLength(1)
})

it('複数日の初日。セットを切り替え、手書きも一緒に家族に追加する。選択だけでは登録しない', async () => {
  const user = userEvent.setup()
  let id = 0
  const calls = route({
    [get]: () => Response.json({ items: [] }),
    [post]: () => Response.json({ id: String(++id) }),
  })
  render(<EventPacking event={event} canEdit />)
  await user.click(await button('お弁当'))
  await user.click(await button('旅行'))
  await user.click(await button('着替え'))
  await user.type(screen.getByRole('textbox'), '旅のしおり')
  expect(calls.map((c) => c.key)).toEqual([get])
  await user.click(await button('3点を家族の持ち物に追加'))
  expect(await screen.findAllByRole('checkbox')).toHaveLength(3)
  expect(calls.slice(1).map((c) => c.body)).toEqual(
    ['お弁当', '着替え', '旅のしおり'].map((title) => ({
      date: '2027-01-11',
      memberId: null,
      kind: title === 'お弁当' ? 'lunch' : 'item',
      title,
      suggested: true,
    })),
  )
})

it('子どもはこの日の家族共通の品だけチェックでき、追加はできない', async () => {
  const user = userEvent.setup()
  const calls = route({
    [get]: () =>
      Response.json({
        items: [item, { ...item, id: '2', memberId: 'm' }, { ...item, id: '3', kind: 'submit' }],
      }),
    'PATCH /api/prep/items/water': () => Response.json({ ok: true }),
  })
  render(<EventPacking event={event} canEdit={false} />)
  const cb = await screen.findByRole('checkbox', { name: '水筒' })
  expect(cb).toBeChecked()
  expect(screen.queryByRole('button')).toBeNull()
  await user.click(cb)
  expect(calls.at(-1)?.body).toEqual({ checked: false })
  expect(cb).not.toBeChecked()
})

it('すでにある品と同じ手入力を重ねず、家族との同時追加は読み直す', async () => {
  const user = userEvent.setup()
  let added = false
  const calls = route({
    [get]: () =>
      Response.json({ items: added ? [item, { ...item, id: '2', title: '帽子' }] : [item] }),
    [post]: () => {
      added = true
      return Response.json({ error: { code: 'duplicate' } }, { status: 409 })
    },
  })
  render(<EventPacking event={event} canEdit />)
  await user.click(await button('持ち物を追加'))
  expect(screen.queryByRole('button', { name: '水筒' })).toBeNull()
  await user.type(screen.getByRole('textbox'), ' 水筒 ')
  expect(await button('家族の持ち物に追加')).toBeDisabled()
  await user.click(await button('帽子'))
  await user.click(await button('1点を家族の持ち物に追加'))
  expect(await screen.findByRole('checkbox', { name: '帽子' })).toBeChecked()
  expect(calls.map((c) => c.key)).toEqual([get, post, get])
})

it('途中で失敗した場合は残りだけを再試行する', async () => {
  const user = userEvent.setup()
  let id = 0
  const calls = route({
    [get]: () => Response.json({ items: [] }),
    [post]: () =>
      ++id === 2
        ? Response.json({ error: { message: '通信エラー' } }, { status: 500 })
        : Response.json({ id: String(id) }),
  })
  render(<EventPacking event={event} canEdit />)
  await user.click(await button('水筒'))
  await user.click(await button('タオル'))
  await user.click(await button('2点を家族の持ち物に追加'))
  expect(await screen.findByRole('alert')).toHaveTextContent('通信エラー')
  await user.click(await button('1点を家族の持ち物に追加'))
  expect(calls.slice(1).map((c) => (c.body as { title: string }).title)).toEqual([
    '水筒',
    'タオル',
    'タオル',
  ])
  expect(await screen.findAllByRole('checkbox')).toHaveLength(2)
})

it('日付変更時は前の下書きを破棄し、読込エラーから再試行できる', async () => {
  const user = userEvent.setup()
  let fail = true
  route({
    [get]: () => Response.json({ items: [] }),
    'GET /api/prep/items?date=2027-01-12': () => {
      if (fail) {
        fail = false
        return Response.json({}, { status: 500 })
      }
      return Response.json({ items: [] })
    },
  })
  const { rerender } = render(<EventPacking event={event} canEdit />)
  await user.click(await button('水筒'))
  rerender(<EventPacking event={{ ...event, startAt: startAt + 86400 }} canEdit />)
  await user.click(await button('もう一度読み込む'))
  expect(await button('水筒')).toHaveAttribute('aria-pressed', 'false')
  expect(await button('家族の持ち物に追加')).toBeDisabled()
})
