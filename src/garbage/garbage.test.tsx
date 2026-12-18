import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import { GarbageSection } from './GarbageSection'
import { HomeGarbage } from './HomeGarbage'
import { ruleLabel } from './types'

/* ゴミ出しの画面（暮らしの欄とホーム） */

afterEach(() => vi.unstubAllGlobals())

const EMPTY = { rules: [], exceptions: [], days: [], canEdit: true }

describe('暮らしの「ゴミ出し」', () => {
  it('種類と曜日・第何週を選んで足す', async () => {
    const user = userEvent.setup()
    const calls = route({
      'GET /api/garbage': () => Response.json(EMPTY),
      'POST /api/garbage/rules': () => Response.json({ id: 'g1' }, { status: 201 }),
    })
    render(<GarbageSection />)
    await user.click(await screen.findByRole('button', { name: 'ゴミの種類を足す' }))
    await user.type(screen.getByLabelText('ゴミの種類'), 'かん・びん')
    await user.click(screen.getByLabelText('水'))
    await user.click(screen.getByLabelText('第何週かを選ぶ'))
    await user.click(screen.getByLabelText('第2'))
    await user.click(screen.getByLabelText('第4'))
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('button', { name: 'ゴミの種類を足す' })
    expect(calls.find((c) => c.key === 'POST /api/garbage/rules')?.body).toEqual({
      name: 'かん・びん',
      weekdays: [3],
      weeks: [2, 4],
    })
  })

  it('子どもは読むだけ（変えるボタンを出さない）', async () => {
    route({
      'GET /api/garbage': () =>
        Response.json({
          ...EMPTY,
          canEdit: false,
          rules: [{ id: 'g1', name: '燃えるゴミ', weekdays: [1, 4], weeks: null }],
        }),
    })
    render(<GarbageSection />)
    expect(await screen.findByText('毎週 月・木')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '変える' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'ゴミの種類を足す' })).not.toBeInTheDocument()
  })

  it('決まりの見せ方', () => {
    expect(ruleLabel({ weekdays: [3], weeks: [2, 4] })).toBe('第2・第4 水')
  })
})

describe('ホームの「ゴミ出し」', () => {
  // 2027-01-10 12:00（日本時間）
  const NOW = Date.UTC(2027, 0, 10, 3)

  it('今日と明日に出すゴミを出す', async () => {
    route({
      'GET /api/garbage': () =>
        Response.json({
          ...EMPTY,
          rules: [{ id: 'g1', name: '燃えるゴミ', weekdays: [1], weeks: null }],
          days: [{ date: '2027-01-11', names: ['燃えるゴミ'] }],
        }),
    })
    render(<HomeGarbage now={NOW} />)
    expect(await screen.findByText('燃えるゴミ')).toBeInTheDocument()
    expect(screen.getByText('明日')).toBeInTheDocument()
    expect(screen.queryByText('今日')).not.toBeInTheDocument()
  })

  it('収集なしを1行で伝え、押すと収集日を開ける', async () => {
    const open = vi.fn()
    route({ 'GET /api/garbage': () => Response.json({ ...EMPTY, rules: [{ id: 'g' }], days: [] }) })
    render(<HomeGarbage now={NOW} onOpen={open} />)
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: /ゴミ出し.*今日・明日ともなし/ }))
    expect(open).toHaveBeenCalledOnce()
  })

  it('取得できなかったときは収集なしと誤認させない', async () => {
    route({ 'GET /api/garbage': () => new Response(null, { status: 500 }) })
    render(<HomeGarbage now={NOW} />)
    expect(await screen.findByText('収集日を取得できません')).toBeVisible()
    expect(screen.queryByText(/ともなし/)).toBeNull()
  })

  it('決まりが無ければ出さない', async () => {
    const calls = route({ 'GET /api/garbage': () => Response.json(EMPTY) })
    const { container } = render(<HomeGarbage now={NOW} />)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(container).toBeEmptyDOMElement()
  })
})
