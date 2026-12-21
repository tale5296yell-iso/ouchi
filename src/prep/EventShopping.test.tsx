import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DetailedEvent } from '@/schedule/types'
import { EventShopping } from './EventShopping'

const event: DetailedEvent = {
  id: 'e1',
  memberIds: [],
  ownerMemberId: null,
  mine: true,
  title: '遠足',
  location: null,
  memo: null,
  category: null,
  allDay: true,
  visibility: 'full',
  startAt: 1797951600,
  endAt: 1798038000,
}
const water = { itemId: 's-1', name: '水', checked: false }
const milk = { itemId: 's-2', name: '牛乳', checked: true }
const props = { event, links: [milk, water], choices: [water, { itemId: 's-3', name: 'お茶' }] }
const button = (name: string) => screen.getByRole('button', { name })

it.each(['private', 'busy'] as const)('本人の予定でも %s なら買い物を出さない', (visibility) => {
  const { container } = render(
    <EventShopping {...props} event={{ ...event, visibility }} onChange={vi.fn()} />,
  )
  expect(container).toBeEmptyDOMElement()
})

it('未購入を先に表示し、購入済みの品を予定からだけ外せる', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn().mockResolvedValue(undefined)
  const { rerender } = render(<EventShopping {...props} onChange={onChange} />)
  expect(screen.getByRole('heading')).toHaveTextContent('あと1品')
  const items = screen.getAllByRole('listitem')
  expect(items[0]).toHaveTextContent('未購入水')
  expect(items[1]).toHaveTextContent('購入済み牛乳')
  expect(screen.getByText(/外しても買い物リストに残り/)).toBeVisible()
  await user.click(button('牛乳を予定から外す'))
  expect(onChange).toHaveBeenCalledWith({ action: 'unlink', itemId: milk.itemId, name: milk.name })
  rerender(<EventShopping {...props} links={[{ ...water, checked: true }]} onChange={onChange} />)
  expect(screen.getByRole('heading')).toHaveTextContent('すべて購入済み')
})

it('候補は開いてから選べる。紐づけ済みの品は除外する', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn().mockResolvedValue(undefined)
  render(<EventShopping {...props} onChange={onChange} />)
  expect(screen.queryByText('お茶')).toBeNull()
  await user.click(button('「いつでも」から選ぶ'))
  expect(screen.queryByRole('button', { name: '水' })).toBeNull()
  await user.click(button('お茶'))
  expect(onChange).toHaveBeenCalledWith({ action: 'link', itemId: 's-3', name: 'お茶' })
})

it('同じ品名の候補は数量と単位で選び分け、解除時にも区別できる', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn().mockResolvedValue(undefined)
  const a = { ...water, quantity: 1, unit: '本' }
  const b = { ...a, itemId: 's-4', quantity: 3 }
  render(<EventShopping {...props} links={[a]} choices={[a, b]} onChange={onChange} />)
  expect(button('水 1 本を予定から外す')).toBeVisible()
  await user.click(button('「いつでも」から選ぶ'))
  await user.click(button('水 3 本'))
  expect(onChange).toHaveBeenCalledWith({ action: 'link', itemId: b.itemId, name: '水' })
})

it('入力済みと同名の候補から選べる。無条件での新規追加を防ぐ', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn().mockResolvedValue(undefined)
  render(<EventShopping {...props} onChange={onChange} />)
  const field = screen.getByRole('textbox')
  await user.type(field, ' 水 ')
  expect(button('追加')).toBeDisabled()
  await user.clear(field)
  await user.type(field, 'お茶{Enter}')
  expect(onChange).not.toHaveBeenCalled()
  expect(button('追加')).toBeDisabled()
  await user.click(button('お茶'))
  expect(onChange).toHaveBeenCalledWith({ action: 'link', itemId: 's-3', name: 'お茶' })
  expect(field).toHaveValue('')
})

it('送信中は追加入力や解除を止め、失敗後も同じ品名とIDで再送する', async () => {
  const user = userEvent.setup()
  let reject!: (e: Error) => void
  const request = new Promise<void>((_, r) => {
    reject = r
  })
  const onChange = vi.fn().mockReturnValueOnce(request).mockResolvedValue(undefined)
  render(<EventShopping {...props} onChange={onChange} />)
  const field = screen.getByRole('textbox')
  await user.type(field, ' みかん ')
  await user.dblClick(button('追加'))
  expect(onChange).toHaveBeenCalledTimes(1)
  expect(onChange).toHaveBeenCalledWith({
    action: 'add',
    name: 'みかん',
    itemId: expect.stringMatching(/^s-/),
  })
  expect(field).toBeDisabled()
  expect(button('牛乳を予定から外す')).toBeDisabled()
  await act(async () => reject(new Error('通信を確認してください')))
  expect(screen.getByRole('alert')).toHaveTextContent('通信を確認してください')
  expect(field).toHaveValue(' みかん ')
  await user.click(button('追加'))
  expect(onChange.mock.calls[1]).toEqual(onChange.mock.calls[0])
  await waitFor(() => expect(field).toHaveValue(''))
  expect(screen.queryByRole('alert')).toBeNull()
})

it('別の回に切り替えても品名を持ち越さない', async () => {
  const user = userEvent.setup()
  const { rerender } = render(<EventShopping {...props} onChange={vi.fn()} />)
  await user.type(screen.getByRole('textbox'), 'ジュース')
  rerender(
    <EventShopping
      {...props}
      event={{ ...event, startAt: event.startAt + 86400 }}
      onChange={vi.fn()}
    />,
  )
  expect(screen.getByRole('textbox')).toHaveValue('')
})
