import { render, screen } from '@testing-library/react'

import { route } from '@/test/route'
import { fitSize } from './image'
import { Photos } from './Photos'

/* 写真の欄（4-0・4-7） */

afterEach(() => vi.unstubAllGlobals())

describe('写真の欄', () => {
  it('サムネイルを API から出し、変えられる人にだけ足す・消すを出す', async () => {
    route({
      'GET /api/attachments': () =>
        Response.json({ attachments: [{ id: 'a1', hasThumb: true }], canEdit: false }),
    })
    render(<Photos parentType="todo" parentId="t1" />)
    const img = await screen.findByRole('img', { name: '添付の写真' })
    expect(img).toHaveAttribute('src', '/api/attachments/a1/file?thumb=1')
    expect(screen.queryByRole('button', { name: '写真を足す' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '消す' })).not.toBeInTheDocument()
  })

  it('変えられる人には足す・消すを出す', async () => {
    route({
      'GET /api/attachments': () =>
        Response.json({ attachments: [{ id: 'a1', hasThumb: false }], canEdit: true }),
    })
    render(<Photos parentType="todo" parentId="t1" />)
    expect(await screen.findByRole('button', { name: '写真を足す' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '消す' })).toBeInTheDocument()
  })
})

describe('縮める大きさ', () => {
  it('長い辺をそろえ、小さい物はそのまま', () => {
    expect(fitSize(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 })
    expect(fitSize(3000, 4000, 320)).toEqual({ w: 240, h: 320 })
    expect(fitSize(800, 600, 1600)).toEqual({ w: 800, h: 600 })
  })
})
