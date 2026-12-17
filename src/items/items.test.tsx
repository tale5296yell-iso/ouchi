import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { titleOfPath } from '@/app/tabs'
import { route } from '@/test/route'
import { ItemsPage } from './ItemsPage'
import type { StockItem } from './types'

/* 暮らしの「日用品」（段階5の 5-1） */

afterEach(() => vi.unstubAllGlobals())

const base: StockItem = {
  id: 'i1',
  name: 'ティッシュ',
  quantity: 2,
  unit: '個',
  mode: 'count',
  level: null,
  reorderPoint: 1,
  location: '洗面所',
  shopUrl: null,
  version: 1,
  inList: false,
  low: false,
  needsCheck: false,
}

describe('日用品', () => {
  it('残り少ない物を先に並べ、−で減らすと買い物リストに入ったことが出る', async () => {
    const user = userEvent.setup()
    const shampoo: StockItem = {
      ...base,
      id: 'i2',
      name: 'シャンプー',
      mode: 'level',
      level: 'low',
      reorderPoint: null,
      low: true,
      inList: true,
      location: null,
    }
    const calls = route({
      'GET /api/kondate/items': () => Response.json({ items: [base, shampoo] }),
      'POST /api/kondate/items/i1/count': () =>
        Response.json({ item: { ...base, quantity: 1, low: true, inList: true } }),
    })
    render(<ItemsPage path="/life/items" onNavigate={vi.fn()} />)
    const lowSection = (await screen.findByRole('heading', { name: '残り少ない' })).closest(
      'section',
    )
    expect(within(lowSection as HTMLElement).getByText('シャンプー')).toBeInTheDocument()
    expect(within(lowSection as HTMLElement).getByText('買い物リストにあり')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'ティッシュを1つ減らす' }))
    expect(calls.find((c) => c.key.startsWith('POST'))?.body).toEqual({ delta: -1 })
    expect(await screen.findByText('洗面所・買い物リストにあり')).toBeInTheDocument()
  })

  it('0件のときは最初の1つの登録を案内し、追加できる', async () => {
    const user = userEvent.setup()
    const calls = route({
      'GET /api/kondate/items': () => Response.json({ items: [] }),
      'POST /api/kondate/items': () =>
        Response.json(
          { item: { ...base, name: '洗剤', mode: 'level', level: 'enough' } },
          { status: 201 },
        ),
    })
    render(<ItemsPage path="/life/items" onNavigate={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: '最初の1つを登録する' }))
    await user.type(screen.getByLabelText('名前'), '洗剤')
    await user.click(screen.getByRole('button', { name: '3段階' }))
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(calls.find((c) => c.key.startsWith('POST'))?.body).toMatchObject({
      name: '洗剤',
      mode: 'level',
      level: 'enough',
      reorderPoint: null,
    })
    expect(await screen.findByText('洗剤')).toBeInTheDocument()
  })

  it('こんだてを使い始める前の家族には、その旨を出す', async () => {
    route({
      'GET /api/kondate/items': () =>
        Response.json({ error: { code: 'kondate_closed', message: 'x' } }, { status: 403 }),
    })
    render(<ItemsPage path="/life/items" onNavigate={vi.fn()} />)
    expect(await screen.findByText('日用品は、こんだてを使い始めると使えます')).toBeInTheDocument()
  })

  it('詳細の見出し', () => {
    expect(titleOfPath('/life/items')).toBe('日用品')
    expect(titleOfPath('/life/items/abc')).toBe('日用品')
  })
})
