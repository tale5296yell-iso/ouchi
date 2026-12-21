import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import { calendarResponse } from './calendarFixture'
import { startOfDay } from './date'
import { SchedulePage } from './SchedulePage'

/* ホームから予定のタブへの入口（U2-3。home-u2.md の 9章）：?d=…&e=… / &new=1 */

const TODAY = { y: 2026, m: 12, d: 19 }
const S = startOfDay(TODAY)
const MEMBERS = [{ id: 'm1', displayName: 'いそ', color: '#3a7bd5', shortLabel: 'い' }]
const mine = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  mine: true,
  visibility: 'full',
  title: '歯医者',
  location: null,
  memo: null,
  category: null,
  allDay: false,
  startAt: S + 16 * 3600,
  endAt: S + 17 * 3600,
  ownerMemberId: 'm1',
  memberIds: [],
  version: 1,
  car: null,
  rrule: null,
  occurrenceKey: null,
  carRule: null,
  carOff: false,
  ...over,
})

function serve(events: unknown[]) {
  let n = 0
  route({
    'GET /api/events': () => {
      n += 1
      return calendarResponse(events)
    },
    'POST /api/events': () => Response.json({ event: mine() }, { status: 201 }),
    'GET /api/family': () => Response.json({ members: MEMBERS }),
    'GET /api/todos': () => Response.json({ todos: [] }),
    'GET /api/car/conflicts': () => Response.json({ conflicts: [] }),
  })
  return () => n
}

const open = (search: string, fromHome = true) =>
  window.history.pushState(fromHome ? { fromHome: true } : null, '', `/schedule${search}`)

describe('予定の入力とホームからの入口', () => {
  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    window.history.replaceState(null, '', '/')
  })

  it('?d&e：取り直した一覧で本人の単発の予定を確かめてから、その編集を開く。入口は URL から外す', async () => {
    const reads = serve([mine()])
    open('?d=2026-12-19&e=e1')
    render(<SchedulePage userId="u1" today={TODAY} />)
    expect(await screen.findByRole('heading', { name: '予定を変える' })).toBeInTheDocument()
    expect(screen.getByDisplayValue('歯医者')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // 最初の読み込みに加えて、入口のために取り直している
    expect(reads()).toBeGreaterThanOrEqual(2)
    expect(window.location.search).toBe('')
  })

  it('繰り返し・家族の予定・見つからない予定は、別の物を開かず「見つかりません」', async () => {
    for (const events of [
      [mine({ rrule: 'FREQ=WEEKLY', occurrenceKey: S + 16 * 3600 })],
      [mine({ mine: false, ownerMemberId: 'm2' })],
      [],
    ]) {
      serve(events)
      open('?d=2026-12-19&e=e1')
      const { unmount } = render(<SchedulePage userId="u1" today={TODAY} />)
      expect(await screen.findByText(/予定が見つかりませんでした/)).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: '予定を変える' })).not.toBeInTheDocument()
      unmount()
      vi.unstubAllGlobals()
    }
  })

  it.each(['やめる', '閉じる', '保存する'])(
    '&new=1：ホームから指定日の入力を開き、「%s」で1回だけ戻る',
    async (action) => {
      const user = userEvent.setup()
      serve([])
      window.history.replaceState(null, '', '/')
      open('?d=2026-12-24&new=1')
      const push = vi.spyOn(window.history, 'pushState')
      const back = vi.spyOn(window.history, 'back')
      render(<SchedulePage userId="u1" today={TODAY} />)
      expect(await screen.findByRole('dialog', { name: '予定を追加' })).toBeInTheDocument()
      expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-12-24')
      expect(window.location.search).toBe('')
      if (action === '保存する') await user.type(screen.getByLabelText('件名'), '歯医者')
      await user.click(screen.getByRole('button', { name: action }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(push).not.toHaveBeenCalled()
      expect(back).toHaveBeenCalledTimes(1)
      expect(window.location.pathname).toBe('/')
    },
  )

  it('ホーム以外から &new=1 を開き、やめると予定のタブに残る', async () => {
    const user = userEvent.setup()
    serve([])
    open('?d=2026-12-24&new=1', false)
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: 'やめる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(window.location.pathname).toBe('/schedule')
    expect(window.history.state).toBeNull()
    expect(screen.getByRole('heading', { name: '2026年12月' })).toBeInTheDocument()
  })

  it.each([
    ['月', '予定を追加', '2026-12-19'],
    ['週', '12月13日（日）に予定を追加', '2026-12-13'],
    ['リスト', '予定を追加', '2026-12-19'],
  ])('%s：表示を保って追加し、端末の戻る操作でシートだけ閉じる', async (mode, button, day) => {
    const user = userEvent.setup()
    serve([])
    open('', false)
    const push = vi.spyOn(window.history, 'pushState')
    const back = vi.spyOn(window.history, 'back')
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('この日の予定はありません。')
    const tab = screen.getByRole('button', { name: mode })
    await user.click(tab)
    const opener =
      mode === '週' ? await screen.findByRole('button', { name: /^12月13日（日）、/ }) : null
    if (opener) await user.click(opener)
    const add = await screen.findByRole('button', { name: button })
    await user.click(add)
    expect(await screen.findByRole('dialog', { name: '予定を追加' })).toBeInTheDocument()
    expect(screen.getByLabelText('始まりの日')).toHaveValue(day)
    expect(tab).toHaveAttribute('aria-pressed', 'true')
    expect(tab).toBeInTheDocument()
    expect(push).toHaveBeenCalledTimes(1)
    window.history.back()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(back).toHaveBeenCalledTimes(1)
    expect(window.location.pathname).toBe('/schedule')
    // シートが消えた後の後処理で、追加ボタンにフォーカスが戻る。
    await waitFor(() => expect(opener ?? add).toHaveFocus())
  })

  it('予定タブで保存するとシートの履歴だけを戻し、保存した日を読み直す', async () => {
    const user = userEvent.setup()
    const reads = serve([])
    open('', false)
    const back = vi.spyOn(window.history, 'back')
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('この日の予定はありません。')
    await user.click(screen.getByRole('button', { name: /^12月24日（木）/ }))
    await user.click(screen.getByRole('button', { name: '予定を追加' }))
    await user.type(screen.getByLabelText('件名'), '歯医者')
    fireEvent.change(screen.getByLabelText('始まりの日'), { target: { value: '2026-12-19' } })
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(back).toHaveBeenCalledTimes(1)
    expect(window.location.pathname).toBe('/schedule')
    expect(window.history.state).toBeNull()
    expect(reads()).toBe(2)
    expect(screen.getByRole('button', { name: /^12月19日（土）/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('?d だけ：その日を選んで開く', async () => {
    serve([])
    open('?d=2026-12-24')
    render(<SchedulePage userId="u1" today={TODAY} />)
    expect(await screen.findByRole('button', { name: /^12月24日（木）/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})
