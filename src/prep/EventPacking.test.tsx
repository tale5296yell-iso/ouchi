import { render as baseRender, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import type { DetailedEvent } from '@/schedule/types'
import { route } from '@/test/route'
import { EventPacking } from './EventPacking'
import { PackingScope } from './PackingScope'

function render(component: ReactElement, onMismatch?: () => void) {
  return baseRender(component, {
    wrapper: ({ children }) => (
      <PackingScope.Provider
        value={{ userId: 'user', memberId: 'member', familyId: 'family', onMismatch }}
      >
        {children}
      </PackingScope.Provider>
    ),
  })
}
function checkHeaders(index: number) {
  const headers = new Headers(vi.mocked(fetch).mock.calls[index][1]?.headers)
  expect(headers.get('X-Prep-User')).toBe('user')
  expect(headers.get('X-Prep-Member')).toBe('member')
  expect(headers.get('X-Prep-Family')).toBe('family')
}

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
const get = 'GET /api/prep/event-items?date=2027-01-11'
const post = 'POST /api/prep/event-items'
const patch = 'PATCH /api/prep/event-items/water'
const target = { eventId: event.id, startAt, token: 'version' }
const selected = { ...target, title: event.title, allDay: true, ambiguous: false }
const events = [selected]
const item = {
  ...target,
  token: 'item-version',
  id: 'water',
  title: '水筒',
  kind: 'item',
  checked: true,
  memberId: null,
}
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
  const calls = route({
    [get]: () => Response.json({ events: [{ ...selected, title }], items: [] }),
  })
  render(<EventPacking event={{ ...event, title }} canEdit />)
  expect(await button(name)).toHaveAttribute('aria-pressed', 'true')
  expect(await button('この予定に追加')).toBeDisabled()
  expect(calls).toHaveLength(1)
})

it('複数日の初日。セットを切り替え、手書きも一緒に家族に追加する。選択だけでは登録しない', async () => {
  const user = userEvent.setup()
  const titles = ['お弁当', '着替え', '旅のしおり']
  const calls = route({
    [get]: () => Response.json({ events, items: [] }),
    [post]: () =>
      Response.json({
        events,
        items: titles.map((title, i) => ({ ...item, id: String(i), title })),
      }),
  })
  render(<EventPacking event={event} canEdit />)
  await user.click(await button('お弁当'))
  await user.click(await button('旅行'))
  await user.click(await button('着替え'))
  await user.type(screen.getByRole('textbox'), '旅のしおり')
  expect(calls.map((c) => c.key)).toEqual([get])
  await user.click(await button('3点をこの予定に追加'))
  expect(await screen.findAllByRole('checkbox')).toHaveLength(3)
  expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('初日・1月11日')
  expect(calls.slice(1)).toEqual([{ key: post, body: { date: '2027-01-11', titles, target } }])
  checkHeaders(0)
  checkHeaders(1)
})

it('子どもはこの回の家族共通の品だけチェックでき、追加はできない', async () => {
  const user = userEvent.setup()
  const calls = route({
    [get]: () =>
      Response.json({
        events,
        items: [item, { ...item, id: '2', memberId: 'm' }, { ...item, id: '3', kind: 'submit' }],
      }),
    'PATCH /api/prep/event-items/water': () => Response.json({ ok: true }),
  })
  render(<EventPacking event={event} canEdit={false} />)
  const cb = await screen.findByRole('checkbox', { name: '水筒' })
  expect(cb).toBeChecked()
  expect(screen.queryByRole('button')).toBeNull()
  await user.click(cb)
  expect(calls.at(-1)?.body).toEqual({ checked: false, token: item.token })
  expect(cb).not.toBeChecked()
  checkHeaders(1)
})

it('すでにある品と同じ手入力を重ねず、家族との同時追加は戻り値に従う', async () => {
  const user = userEvent.setup()
  const calls = route({
    [get]: () => Response.json({ events, items: [item] }),
    [post]: () => Response.json({ events, items: [item, { ...item, id: '2', title: '帽子' }] }),
  })
  render(<EventPacking event={event} canEdit />)
  await user.click(await button('持ち物を追加'))
  expect(screen.queryByRole('button', { name: '水筒' })).toBeNull()
  await user.type(screen.getByRole('textbox'), ' 水筒 ')
  expect(await button('この予定に追加')).toBeDisabled()
  await user.click(await button('帽子'))
  await user.click(await button('1点をこの予定に追加'))
  expect(await screen.findByRole('checkbox', { name: '帽子' })).toBeChecked()
  expect(calls.map((c) => c.key)).toEqual([get, post])
})

it('一括送信が失敗した場合は選択を保ち、同じ品物を再試行する', async () => {
  const user = userEvent.setup()
  let count = 0
  const calls = route({
    [get]: () => Response.json({ events, items: [] }),
    [post]: () =>
      ++count === 1
        ? Response.json({ error: { message: '通信エラー' } }, { status: 500 })
        : Response.json({ events, items: [item, { ...item, id: '2', title: 'タオル' }] }),
  })
  render(<EventPacking event={event} canEdit />)
  await user.click(await button('水筒'))
  await user.click(await button('タオル'))
  await user.click(await button('2点をこの予定に追加'))
  expect(await screen.findByRole('alert')).toHaveTextContent('最新の内容')
  await user.click(await button('2点をこの予定に追加'))
  expect(calls[1].body).toEqual({ date: '2027-01-11', titles: ['水筒', 'タオル'], target })
  expect(calls[2].key).toEqual(get)
  expect(calls[3].body).toEqual(calls[1].body)
  expect(await screen.findAllByRole('checkbox')).toHaveLength(2)
})

it('本人の確認がない画面では持ち物を取得しない', () => {
  const calls = route({})
  baseRender(<EventPacking event={event} canEdit />)
  expect(screen.getByRole('alert')).toBeVisible()
  expect(calls).toHaveLength(0)
})

it.each([get, post, patch])(
  '%s で所属変更を検出したら表示と入力を消し、再確認する',
  async (key) => {
    const user = userEvent.setup()
    const onMismatch = vi.fn()
    route({
      [get]: () => Response.json({ events, items: [item] }),
      [key]: () => Response.json({ error: { code: 'scope_changed' } }, { status: 403 }),
    })
    render(<EventPacking event={event} canEdit />, onMismatch)
    if (key === post) {
      await user.click(await button('持ち物を追加'))
      await user.type(screen.getByRole('textbox'), '別の家族に出さない')
      await user.click(await button('1点をこの予定に追加'))
    } else if (key === patch) {
      await user.click(await screen.findByRole('checkbox'))
    }
    expect(await screen.findByRole('alert')).toHaveTextContent('ログイン状態')
    expect(onMismatch).toHaveBeenCalledOnce()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
  },
)

it.each([
  { eventId: 'other', startAt },
  { eventId: event.id, startAt: startAt + 3600 },
])('同日の別予定や別の回では同名の品も独立する（%o）', async (other) => {
  const user = userEvent.setup()
  const otherItem = { ...item, id: 'other', ...other, checked: false }
  const firstOnly = { ...item, id: 'hat', title: '帽子' }
  const events = [selected, { ...selected, ...other, token: 'other-token' }]
  const calls = route({
    [get]: () => Response.json({ events, items: [item, otherItem, firstOnly] }),
    [post]: () =>
      Response.json({
        events,
        items: [firstOnly, item, otherItem, { ...otherItem, id: 'new', title: '帽子' }],
      }),
    [patch]: () => Response.json({ ok: true }),
  })
  render(
    <>
      <section aria-label="午前">
        <EventPacking event={event} canEdit />
      </section>
      <section aria-label="午後">
        <EventPacking event={{ ...event, id: other.eventId, startAt: other.startAt }} canEdit />
      </section>
    </>,
  )
  const a = within(screen.getByRole('region', { name: '午前' }))
  const b = within(screen.getByRole('region', { name: '午後' }))
  expect(await a.findByRole('checkbox', { name: '水筒' })).toBeChecked()
  expect(await b.findByRole('checkbox', { name: '水筒' })).not.toBeChecked()
  expect(b.queryByRole('checkbox', { name: '帽子' })).toBeNull()
  await user.click(b.getByRole('button', { name: '持ち物を追加' }))
  await user.click(b.getByRole('button', { name: '帽子' }))
  await user.click(b.getByRole('button', { name: '1点をこの予定に追加' }))
  expect(await b.findByRole('checkbox', { name: '帽子' })).not.toBeChecked()
  expect(calls.at(-1)?.body).toMatchObject({ target: { ...other, token: 'other-token' } })
  expect(a.getByRole('checkbox', { name: '帽子' })).toBeChecked()
  await user.click(a.getByRole('checkbox', { name: '水筒' }))
  expect(calls.at(-1)?.key).toBe(patch)
  expect(a.getByRole('checkbox', { name: '水筒' })).not.toBeChecked()
})

it('同じ予定の開始時刻が重なった回は混ぜず、時刻の調整を案内する', async () => {
  route({
    [get]: () => Response.json({ events: [{ ...selected, ambiguous: true }], items: [item] }),
  })
  render(<EventPacking event={event} canEdit />)
  expect(await screen.findByRole('alert')).toHaveTextContent('時刻をずらして')
  expect(screen.queryByText('水筒')).toBeNull()
  expect(screen.queryByRole('textbox')).toBeNull()
})

it('別の端末で共有が外れたら、チェック時の競合後に再取得して品物を隠す', async () => {
  let changed = false
  const calls = route({
    [get]: () => Response.json(changed ? { events: [], items: [] } : { events, items: [item] }),
    [patch]: () => {
      changed = true
      return Response.json({ error: { message: '品名を出さない' } }, { status: 409 })
    },
  })
  render(<EventPacking event={event} canEdit />)
  fireEvent.click(await screen.findByRole('checkbox'))
  expect(await screen.findByRole('alert')).toHaveTextContent('対象の回を確認できません')
  expect(calls.map((c) => c.key)).toEqual([get, patch, get])
  expect(screen.queryByText(/水筒|品名を出さない/)).toBeNull()
  expect(screen.queryByRole('textbox')).toBeNull()
})

it('通信断で消し、復帰時の読み直しに失敗しても古い品を出さない', async () => {
  let fail = false
  route({ [get]: () => (fail ? Response.error() : Response.json({ events, items: [item] })) })
  render(<EventPacking event={event} canEdit />)
  await screen.findByRole('checkbox')
  fireEvent(window, new Event('offline'))
  expect(screen.queryByText('水筒')).toBeNull()
  fail = true
  fireEvent(window, new Event('online'))
  expect(await screen.findByRole('alert')).toHaveTextContent('読み込めませんでした')
  expect(screen.queryByText('水筒')).toBeNull()
})

it('日付変更時は前の下書きを破棄し、読込エラーから再試行できる', async () => {
  const user = userEvent.setup()
  let fail = true
  route({
    [get]: () => Response.json({ events, items: [] }),
    'GET /api/prep/event-items?date=2027-01-12': () => {
      if (fail) {
        fail = false
        return Response.json({}, { status: 500 })
      }
      return Response.json({ events: [{ ...selected, startAt: startAt + 86400 }], items: [] })
    },
  })
  const { rerender } = render(<EventPacking event={event} canEdit />)
  await user.click(await button('水筒'))
  rerender(<EventPacking event={{ ...event, startAt: startAt + 86400 }} canEdit />)
  await user.click(await button('もう一度読み込む'))
  expect(await button('水筒')).toHaveAttribute('aria-pressed', 'false')
  expect(await button('この予定に追加')).toBeDisabled()
})
