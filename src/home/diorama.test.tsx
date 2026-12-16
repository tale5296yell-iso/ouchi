import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'

import { startOfDay, ymdOf } from '@/schedule/date'
import { route } from '@/test/route'
import { HomeDiorama } from './HomeDiorama'

/* ホームのジオラマ（src/home/HomeDiorama.tsx） */

const now = () => Math.floor(Date.now() / 1000)
const MEMBERS = [{ id: 'm2', displayName: 'はな', color: '#e0607e', shortLabel: 'は' }]

function serve(reservations: unknown[]) {
  route({
    'GET /api/family': () => Response.json({ members: MEMBERS }),
    'GET /api/car': () => Response.json({ reservations }),
  })
}

describe('ホームのジオラマ', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('今の時刻にかかる予約があれば away の画像と「使用中」', async () => {
    const t = now()
    serve([
      {
        id: 'c1',
        mine: false,
        label: '車の予約あり',
        reservedBy: 'm2',
        startAt: t - 600,
        endAt: t + 3600,
      },
    ])
    render(<HomeDiorama />)
    const img = await screen.findByRole('img', { name: '家の絵（車は出かけています）' })
    expect(img).toHaveAttribute('src', '/api/assets/home-image?state=away')
    expect(await screen.findByText(/車の予約あり（使用中）/)).toHaveTextContent('はな')
  })

  it('予約が無ければ home の画像と「今日は車の予約はありません」（「家にあります」とは書かない）', async () => {
    serve([])
    render(<HomeDiorama />)
    expect(await screen.findByText('今日は車の予約はありません。')).toBeInTheDocument()
    expect(screen.getByRole('img')).toHaveAttribute('src', '/api/assets/home-image?state=home')
    expect(screen.queryByText(/車は家にあります。/)).not.toBeInTheDocument()
  })

  it('画像が読めなければ、同じ比率の無地の枠だけを残す', async () => {
    serve([])
    const { container } = render(<HomeDiorama />)
    fireEvent.error(await screen.findByRole('img'))
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(container.querySelector('.aspect-\\[3\\/2\\]')).toBeInTheDocument()
  })

  it('今日の範囲で車の予約を読む', async () => {
    const calls = route({
      'GET /api/family': () => Response.json({ members: MEMBERS }),
      'GET /api/car': () => Response.json({ reservations: [] }),
    })
    render(<HomeDiorama />)
    await screen.findByText('今日は車の予約はありません。')
    const from = startOfDay(ymdOf(now()))
    expect(calls.some((c) => c.key === `GET /api/car?from=${from}&to=${from + 86400}`)).toBe(true)
  })
})
