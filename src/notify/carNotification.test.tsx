import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { SignedOutScreen } from '@/auth/LoginScreen'
import type { CarView } from '@/schedule/types'
import { route } from '@/test/route'
import { CarEndSetting } from './CarEndSetting'
import { NotifySettings } from './NotifySettings'
import { useCarNotification } from './useCarNotification'

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('車の予約終了の通知', () => {
  const now = Math.floor(Date.now() / 1000)
  const car: CarView = {
    id: 'mine',
    label: '車の予約あり',
    mine: true,
    reservedBy: 'm1',
    startAt: now - 1000,
    endAt: now + 900,
  }
  const url = `/#car-end=mine&until=${car.endAt}`

  it.each([
    [`${url}&action=extend`, `${url}&action=extend`],
    [`/join?invite=test-token${url.slice(1)}`, '/'],
    ['/life#unrelated', '/'],
  ])('ログイン時に車の通知だけ引き継ぎ、招待の合言葉は残さない %s', async (before, after) => {
    window.history.replaceState(null, '', before)
    const user = userEvent.setup()
    const done = vi.fn()
    route({
      'GET /api/auth/status': () => Response.json({ setupNeeded: false }),
      'GET /api/auth/invite': () => Response.json({ familyName: 'テスト' }),
      'POST /api/auth/join': () => Response.json({ ok: true }),
      'POST /api/auth/login': () => Response.json({ ok: true }),
    })
    render(<SignedOutScreen onSignedIn={done} />)
    await user.click(
      await screen.findByRole('button', {
        name: before.startsWith('/join') ? '家族に入る' : 'ログイン',
      }),
    )
    expect(done).toHaveBeenCalledTimes(1)
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(after)
  })

  it.each([undefined, 'return', 'extend'])('通知の操作 %s で本人の予約だけを一度開く', (action) => {
    window.history.replaceState(null, '', action ? `${url}&action=${action}` : url)
    const open = vi.fn()
    const retry = vi.fn()
    const { rerender } = renderHook(
      (loaded: boolean) =>
        useCarNotification({ status: loaded ? 'ok' : 'checking', cars: [car], retry }, open),
      { initialProps: false },
    )
    expect(open).not.toHaveBeenCalled()
    rerender(true)
    expect(open).toHaveBeenCalledWith(car, action)
    expect(window.location.hash).toBe('')
    rerender(true)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it.each([{ id: 'other' }, { mine: false }, { endAt: now + 1800 }, { startAt: now + 100 }])(
    '別の予約、他人の予約、延長後、開始前なら開かない %j',
    (change) => {
      window.history.replaceState(null, '', url)
      const open = vi.fn()
      renderHook(() =>
        useCarNotification({ status: 'ok', cars: [{ ...car, ...change }], retry: vi.fn() }, open),
      )
      expect(open).not.toHaveBeenCalled()
      expect(window.location.hash).toBe('')
    },
  )

  it('開いたままのホームに通知から戻ったら一覧を読み直し、終了済みなら開かない', () => {
    const open = vi.fn()
    const retry = vi.fn()
    const { rerender } = renderHook(
      (loaded: boolean) => {
        const [refreshing, setRefreshing] = useState(false)
        useCarNotification(
          {
            status: refreshing && !loaded ? 'checking' : 'ok',
            cars: [loaded ? { ...car, endAt: now - 10 } : car],
            retry: () => {
              retry()
              setRefreshing(true)
            },
          },
          open,
        )
      },
      { initialProps: false },
    )
    act(() => {
      window.history.replaceState(null, '', url)
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(retry).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    rerender(true)
    expect(open).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('')
  })

  it('端末未登録を区別し、車の詳細と暮らしで同じ設定を使う', async () => {
    const user = userEvent.setup()
    let enabled = true
    const calls = route({
      'GET /api/notify/settings': () =>
        Response.json({ settings: [{ kind: 'car_end', enabled, time: null }], devices: 0 }),
      'PUT /api/notify/settings/car_end': (init) => {
        enabled = JSON.parse(String(init?.body)).enabled
        return Response.json({})
      },
    })
    const page = render(<CarEndSetting />)
    await user.click(await screen.findByRole('button', { name: /終了15分前の通知.*端末未登録/ }))
    const toggle = screen.getByRole('switch')
    expect(toggle).toBeChecked()
    await user.click(toggle)
    expect(await screen.findByText('オフ')).toBeVisible()
    expect(calls.find((c) => c.key.startsWith('PUT'))).toEqual({
      key: 'PUT /api/notify/settings/car_end',
      body: { enabled: false },
    })
    page.unmount()
    render(<NotifySettings />)
    expect(await screen.findByRole('checkbox', { name: /車の予約終了の15分前/ })).not.toBeChecked()
  })
})
