import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'

import { route } from '@/test/route'
import { HomeHero, homeResponse } from './homeFixture'
import { CACHE_MS, carStatus, type Fresh, useFresh } from './useHomeData'

/* ホームの取得と取り直し（U2-0。docs/plans/home-u2.md の 7章） */

afterEach(() => vi.unstubAllGlobals())

const car = (startAt: number, endAt: number) => ({ startAt, endAt })

describe('車の欄に出してよい状態（carStatus）', () => {
  const now = 1_000_000
  const nowMs = now * 1000

  it('成功：今の予約・次の予約・予約なし', () => {
    const fresh: Fresh<ReturnType<typeof car>[]> = {
      status: 'ok',
      value: [car(now - 60, now + 60), car(now + 600, now + 900)],
      at: nowMs,
    }
    const s = carStatus(fresh, now, nowMs)
    expect(s.kind).toBe('ok')
    expect(s.current).toEqual(car(now - 60, now + 60))
  })

  it('取得中・失敗では、空きと判断しない（控えの「今の予約」だけを10分以内なら参考にする）', () => {
    const recent = { value: [car(now - 60, now + 60)], at: nowMs - 60_000 }
    const empty = { value: [], at: nowMs - 60_000 }
    expect(carStatus({ status: 'checking', last: recent }, now, nowMs)).toMatchObject({
      kind: 'checking',
      current: car(now - 60, now + 60),
    })
    // 控えが空でも、取得中は「空き」にならない
    expect(carStatus({ status: 'checking', last: empty }, now, nowMs)).toEqual({
      kind: 'checking',
      current: undefined,
    })
    // 10分を超えた控えは使わない
    const old = { value: [car(now - 60, now + 60)], at: nowMs - CACHE_MS - 1 }
    expect(carStatus({ status: 'error', last: old }, now, nowMs)).toEqual({
      kind: 'error',
      current: undefined,
      lastAt: old.at,
    })
  })
})

describe('useFresh', () => {
  it('古い世代の応答は、遅れて届いても捨てる（新しい結果を上書きしない）', async () => {
    const resolvers: ((r: Response) => void)[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((r) => {
            resolvers.push(r)
          }),
      ),
    )
    const { result, rerender } = renderHook(({ tick }) => useFresh<{ n: number }>('/x', tick), {
      initialProps: { tick: 0 },
    })
    rerender({ tick: 1 })
    // 新しい方（2回目）が先に届く
    await act(async () => resolvers[1]?.(Response.json({ n: 2 })))
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ok', value: { n: 2 } }))
    // 古い方（1回目）が後から届いても、使わない
    await act(async () => resolvers[0]?.(Response.json({ n: 1 })))
    expect(result.current).toMatchObject({ status: 'ok', value: { n: 2 } })
  })
})

describe('ホームの上部の取り直し', () => {
  it('取得に失敗したら「確かめられません」で、「空いています」とは言わない', async () => {
    route({
      'GET /api/family': () => Response.json({ members: [] }),
      'GET /api/weather': () => Response.json({ current: null }),
      'GET /api/home/schedule': () => Response.json({ error: { message: 'x' } }, { status: 500 }),
    })
    render(<HomeHero />)
    expect(await screen.findByText('られません')).toBeInTheDocument()
    expect(screen.queryByText(/空いています/)).not.toBeInTheDocument()
    expect(screen.queryByText(/予約はありません/)).not.toBeInTheDocument()
  })

  it('画面に戻ったときに、車の予約を取り直す（別の端末の予約が反映される）', async () => {
    let reservations: unknown[] = []
    const calls = route({
      'GET /api/family': () => Response.json({ members: [] }),
      'GET /api/weather': () => Response.json({ current: null }),
      'GET /api/home/schedule': () => homeResponse([], reservations),
    })
    render(<HomeHero />)
    expect(await screen.findByText('ありません')).toBeInTheDocument()
    const t = Math.floor(Date.now() / 1000)
    reservations = [
      {
        id: 'c1',
        mine: false,
        label: '車の予約あり',
        reservedBy: null,
        startAt: t - 60,
        endAt: t + 3600,
      },
    ]
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText('車の予約は')).toBeInTheDocument()
    expect(calls.filter((c) => c.key.startsWith('GET /api/home/schedule')).length).toBe(2)
  })
})
