import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'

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

  it('バーコード：数字で入れて、登録済みなら品目を開く', async () => {
    const user = userEvent.setup()
    route({
      'GET /api/kondate/items': () => Response.json({ items: [base] }),
      'GET /api/kondate/items/barcode/4901234567894': () => Response.json({ item: base }),
    })
    const nav = vi.fn()
    render(<ItemsPage path="/life/items" onNavigate={nav} />)
    await user.click(await screen.findByRole('button', { name: /バーコードで探す/ }))
    // カメラが無い端末では、数字で入れる案内が出る
    expect(await screen.findByText(/この端末ではカメラを使えません/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('数字で入れる'), '4901234567894')
    await user.click(screen.getByRole('button', { name: '決める' }))
    await vi.waitFor(() => expect(nav).toHaveBeenCalledWith('/life/items/i1'))
  })

  it('バーコード：未登録なら、新しい日用品にするか今ある日用品に紐づける（在庫は変えない）', async () => {
    const user = userEvent.setup()
    const calls = route({
      'GET /api/kondate/items': () => Response.json({ items: [base] }),
      'GET /api/kondate/items/barcode/4912345678904': () =>
        Response.json({ error: { code: 'unknown_barcode', message: 'x' } }, { status: 404 }),
      'POST /api/kondate/items/i1/barcodes': () => Response.json({ ok: true }),
    })
    const nav = vi.fn()
    render(<ItemsPage path="/life/items" onNavigate={nav} />)
    await user.click(await screen.findByRole('button', { name: /バーコードで探す/ }))
    await user.type(await screen.findByLabelText('数字で入れる'), '4912345678904')
    await user.click(screen.getByRole('button', { name: '決める' }))
    expect(await screen.findByText('まだ登録されていない商品です')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '今ある日用品に紐づける' }))
    await user.click(screen.getByRole('button', { name: 'ティッシュ' }))
    await vi.waitFor(() => expect(nav).toHaveBeenCalledWith('/life/items/i1'))
    expect(calls.find((c) => c.key.startsWith('POST'))?.body).toEqual({ jan: '4912345678904' })
    // 在庫を変える呼び出しはしない
    expect(calls.some((c) => c.key.includes('/count'))).toBe(false)
  })

  it('バーコード：チェックデジットの合わない数字は断る', async () => {
    const user = userEvent.setup()
    route({ 'GET /api/kondate/items': () => Response.json({ items: [base] }) })
    render(<ItemsPage path="/life/items" onNavigate={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /バーコードで探す/ }))
    await user.type(await screen.findByLabelText('数字で入れる'), '4901234567890')
    await user.click(screen.getByRole('button', { name: '決める' }))
    expect(await screen.findByText(/数字（8 桁か 13 桁）を確かめてください/)).toBeInTheDocument()
  })

  it('バーコード：カメラの許可を待っている間に閉じても、後から届いた映像を止める', async () => {
    const user = userEvent.setup()
    route({ 'GET /api/kondate/items': () => Response.json({ items: [base] }) })
    const stopTrack = vi.fn()
    let resolve: (s: MediaStream) => void = () => {}
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: {
        getUserMedia: () =>
          new Promise<MediaStream>((r) => {
            resolve = r
          }),
      },
    })
    render(<ItemsPage path="/life/items" onNavigate={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /バーコードで探す/ }))
    // 許可を待っている間に「やめる」
    await user.click(screen.getByRole('button', { name: 'やめる' }))
    resolve({
      getTracks: () => [{ stop: stopTrack }],
      getVideoTracks: () => [],
    } as unknown as MediaStream)
    await vi.waitFor(() => expect(stopTrack).toHaveBeenCalled())
  })

  it('バーコード：起動を待っている間は重ねて起動せず、二重に描いても（StrictMode）すべての映像を止める', async () => {
    const user = userEvent.setup()
    route({ 'GET /api/kondate/items': () => Response.json({ items: [base] }) })
    const pending: ((s: MediaStream) => void)[] = []
    const stops: ReturnType<typeof vi.fn>[] = []
    const getUserMedia = vi.fn(
      () =>
        new Promise<MediaStream>((r) => {
          pending.push(r)
        }),
    )
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia } })
    const stream = () => {
      const stop = vi.fn()
      stops.push(stop)
      return {
        getTracks: () => [{ stop }],
        getVideoTracks: () => [],
      } as unknown as MediaStream
    }
    const { unmount } = render(
      <StrictMode>
        <ItemsPage path="/life/items" onNavigate={vi.fn()} />
      </StrictMode>,
    )
    await user.click(await screen.findByRole('button', { name: /バーコードで探す/ }))
    // 起動を待っている間は、ボタンを押せない（重ねて起動しない）
    const wait = screen.getByRole('button', { name: 'カメラを起動しています…' })
    expect(wait).toBeDisabled()
    // StrictMode は開くときに2回起動する。どちらの映像も、最後には止まる
    for (const r of pending) r(stream())
    await vi.waitFor(() => expect(stops.length).toBe(getUserMedia.mock.calls.length))
    expect(getUserMedia.mock.calls.length).toBeLessThanOrEqual(2)
    unmount()
    for (const stop of stops) expect(stop).toHaveBeenCalled()
  })
})
