import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import { NotifySettings } from './NotifySettings'
import { reminderOptions } from './reminder'

/* 暮らしの「通知」と、通知の時間の選び方 */

afterEach(() => vi.unstubAllGlobals())

describe('通知の設定', () => {
  it('予定の通知を切ると、本人の設定を保存する', async () => {
    const user = userEvent.setup()
    let enabled = true
    const calls = route({
      'GET /api/notify/settings': () =>
        Response.json({ settings: [{ kind: 'event', enabled, time: null }], devices: 1 }),
      'PUT /api/notify/settings/event': (init) => {
        enabled = JSON.parse(String(init?.body)).enabled
        return Response.json({})
      },
    })
    render(<NotifySettings />)
    const box = await screen.findByRole('checkbox', { name: /予定の通知/ })
    expect(box).toBeChecked()
    await user.click(box)
    expect(await screen.findByRole('checkbox', { name: /予定の通知/ })).not.toBeChecked()
    expect(calls.find((c) => c.key === 'PUT /api/notify/settings/event')?.body).toEqual({
      enabled: false,
    })
  })
})

describe('通知の時間の選び方', () => {
  it('終日と時刻ありで選べる物が違い、今の値が無ければ足して見せる', () => {
    expect(reminderOptions(true, null).map((o) => o.value)).toEqual([null, 180, -420])
    expect(reminderOptions(false, null).map((o) => o.value)).toContain(1440)
    expect(reminderOptions(true, 15).at(-1)).toEqual({ value: 15, label: '15分前' })
    expect(reminderOptions(false, -420).at(-1)).toEqual({ value: -420, label: '始まりの420分後' })
  })
})
