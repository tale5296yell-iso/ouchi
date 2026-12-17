import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { tabFromPath, titleOfPath } from '@/app/tabs'
import { route } from '@/test/route'
import { LifeMenu } from './LifeMenu'

/* 暮らしのタブの入口（段階U の U-3） */

afterEach(() => vi.unstubAllGlobals())

describe('暮らしの入口', () => {
  it('持ち物の残りと明日のゴミを出し、各画面へ移る', async () => {
    const user = userEvent.setup()
    route({
      'GET /api/prep/items': () =>
        Response.json({ items: [{ checked: true }, { checked: false }, { checked: false }] }),
      'GET /api/garbage': () =>
        Response.json({
          rules: [],
          exceptions: [],
          canEdit: true,
          days: [{ date: '2027-01-11', names: ['資源ゴミ'] }],
        }),
    })
    const nav = vi.fn()
    // 2027-01-10 12:00（日本時間）
    render(<LifeMenu onNavigate={nav} tomorrow="2027-01-11" now={Date.UTC(2027, 0, 10, 3)} />)
    expect(await screen.findByText('持ち物はあと2つです')).toBeInTheDocument()
    expect(await screen.findByText('明日は資源ゴミ')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /明日の準備/ }))
    expect(nav).toHaveBeenCalledWith('/prep')
    await user.click(screen.getByRole('button', { name: /ゴミ出し/ }))
    expect(nav).toHaveBeenCalledWith('/life/garbage')
    await user.click(screen.getByRole('button', { name: /家族・通知・文字/ }))
    expect(nav).toHaveBeenCalledWith('/life/settings')
  })

  it('明日の準備は暮らしのタブの中の画面で、見出しを持つ', () => {
    expect(tabFromPath('/prep').id).toBe('life')
    expect(titleOfPath('/prep')).toBe('明日の準備')
    expect(titleOfPath('/life/settings')).toBe('設定')
    expect(titleOfPath('/life')).toBeUndefined()
  })
})
