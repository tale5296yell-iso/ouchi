import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { tabFromPath, titleOfPath } from '@/app/tabs'
import { PackingScope } from '@/prep/PackingScope'
import { route } from '@/test/route'
import Guide from './Guide'
import { LifeMenu as Menu } from './LifeMenu'

function LifeMenu(props: ComponentProps<typeof Menu>) {
  return (
    <PackingScope.Provider value={{ userId: 'u1', memberId: 'm1', familyId: 'f1' }}>
      <Menu {...props} />
    </PackingScope.Provider>
  )
}

/* 暮らしのタブの入口（段階U の U-3） */

afterEach(() => vi.unstubAllGlobals())

describe('暮らしの入口', () => {
  it('持ち物の残りと明日のゴミを出し、各画面へ移る', async () => {
    const user = userEvent.setup()
    const calls = route({
      'GET /api/kondate/items': () => Response.json({ items: [{ low: true }, { low: false }] }),
      'GET /api/kondate/home?date=2027-01-10': () =>
        Response.json({ date: '2027-01-10', shopping: { total: 9, checked: 2 } }),
      'GET /api/prep/event-items': () =>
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
    await user.click(screen.getByRole('button', { name: /明日の持ち物.*3点のうち1点準備済み/ }))
    expect(nav).toHaveBeenLastCalledWith('/prep')
    await user.click(screen.getByRole('button', { name: /日用品.*残り少ない1品/ }))
    expect(nav).toHaveBeenLastCalledWith('/life/items')
    await user.click(screen.getByRole('button', { name: /買い物リスト.*いつでも あと7品/ }))
    expect(nav).toHaveBeenLastCalledWith('/kondate/shopping?tab=buy')
    expect(calls).toHaveLength(4)
    await user.click(screen.getByRole('button', { name: /家族・通知・文字/ }))
    expect(nav).toHaveBeenCalledWith('/life/settings')
    await user.click(screen.getByRole('button', { name: '使い方ガイド' }))
    expect(nav).toHaveBeenCalledWith('/life/guide')
    expect(titleOfPath('/life/guide')).toBe('使い方ガイド')
  })

  it('未設定の項目は追加へ誘導し、こんだて利用前を買い物の完了扱いにしない', async () => {
    route({
      'GET /api/prep/event-items': () => Response.json({ items: [] }),
      'GET /api/garbage': () => Response.json({ days: [], rules: [] }),
      'GET /api/kondate/items': () => Response.json({ items: [] }),
      'GET /api/kondate/home': () =>
        Response.json({ error: { code: 'kondate_closed' } }, { status: 403 }),
    })
    render(<LifeMenu onNavigate={vi.fn()} tomorrow="2027-01-11" />)
    expect(await screen.findByText('収集日を設定')).toBeVisible()
    expect(screen.getByText('持ち物を追加')).toBeVisible()
    expect(screen.getByText('日用品を登録')).toBeVisible()
    expect(screen.getByText('こんだての利用前')).toBeVisible()
  })

  it('通信失敗や不完全な集計は残り0にせず、成功したカードは開ける', async () => {
    const user = userEvent.setup()
    const nav = vi.fn()
    const fail = () => Response.json({}, { status: 500 })
    route({
      'GET /api/prep/event-items': fail,
      'GET /api/garbage': fail,
      'GET /api/kondate/items': () => Response.json({ items: [{ low: false }] }),
      'GET /api/kondate/home': () => Response.json({ date: '2027-01-10' }),
    })
    render(<LifeMenu onNavigate={nav} tomorrow="2027-01-11" />)
    expect(await screen.findAllByText('取得できません')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: /日用品.*残り少ない物なし/ }))
    expect(nav).toHaveBeenCalledWith('/life/items')
    expect(screen.queryByText(/そろっています|収集なし|購入済み/)).toBeNull()
  })

  it('日本時間で日付が変わったら明日の表示を入れ替え、前の集計を残さない', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2027-01-10T23:59:59+09:00'))
      const calls = route({
        'GET /api/prep/event-items?date=2027-01-11': () =>
          Response.json({ items: [{ checked: true }] }),
        'GET /api/prep/event-items?date=2027-01-12': () =>
          Response.json({ items: [{ checked: false }] }),
        'GET /api/garbage': () =>
          Response.json({
            days: [{ date: '2027-01-11', names: ['資源ゴミ'] }],
            rules: [{ id: 'g' }],
          }),
        'GET /api/kondate/items': () => Response.json({ items: [] }),
        'GET /api/kondate/home': () =>
          Response.json({ date: '2027-01-10', shopping: { total: 2, checked: 2 } }),
      })
      render(<LifeMenu onNavigate={vi.fn()} tomorrow="2027-01-11" />)
      await act(() => vi.advanceTimersByTimeAsync(500))
      expect(screen.getByText('持ち物はそろっています')).toBeVisible()
      expect(screen.getByText('いつでも 購入済み')).toBeVisible()
      expect(screen.getByText('明日は資源ゴミ')).toBeVisible()
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(screen.getByText('持ち物はあと1つです')).toBeVisible()
      expect(screen.getByText('明日は収集なし')).toBeVisible()
      expect(screen.queryByText('いつでも 購入済み')).toBeNull()
      expect(calls).toHaveLength(8)
    } finally {
      vi.useRealTimers()
    }
  })

  it('明日の準備は暮らしのタブの中の画面で、見出しを持つ', () => {
    expect(tabFromPath('/prep').id).toBe('life')
    expect(titleOfPath('/prep')).toBe('明日の準備')
    expect(titleOfPath('/life/settings')).toBe('設定')
    expect(titleOfPath('/life')).toBeUndefined()
  })
})

it('ガイドで予定と車の例を開き、画面をまたいで検索し、選んでいた画面に戻れる', async () => {
  const user = userEvent.setup()
  render(<Guide />)
  await user.click(screen.getByText(/青と緑の横線/))
  expect(screen.getByText(/車は13:30〜15:30/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: '閉じる' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await user.click(screen.getByRole('button', { name: '設定' }))
  expect(screen.getByRole('heading', { name: '設定' })).toBeVisible()
  const field = screen.getByRole('searchbox')
  await user.type(field, 'ゴミ 収集')
  expect(screen.getByRole('heading', { name: '暮らし' })).toBeVisible()
  await user.clear(field)
  await user.type(field, '該当しない語')
  expect(screen.getByRole('status')).toHaveTextContent('見つかりません')
  await user.click(screen.getByRole('button', { name: '検索を消す' }))
  expect(screen.getByRole('button', { name: '設定' })).toHaveAttribute('aria-pressed', 'true')
})

it('画像のある手順を別の読み方で探し、拡大して元に戻せる', async () => {
  const user = userEvent.setup()
  render(<Guide />)
  await user.type(screen.getByRole('searchbox'), 'よてい かいもの')
  await user.click(screen.getByText('予定に買い物リストの品を追加する'))
  expect(screen.getByRole('dialog')).toHaveAccessibleName('予定に買い物リストの品を追加する')
  await user.click(screen.getByRole('button', { name: '手順1の画面例を拡大する' }))
  await user.click(screen.getByRole('button', { name: '手順1の画面例を元の大きさに戻す' }))
  expect(screen.getByRole('button', { name: '手順1の画面例を拡大する' })).toBeVisible()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('searchbox')).toHaveValue('よてい かいもの')
})
