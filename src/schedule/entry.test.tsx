import '@testing-library/jest-dom/vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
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
      return Response.json({ events })
    },
    'GET /api/family': () => Response.json({ members: MEMBERS }),
    'GET /api/car': () => Response.json({ reservations: [] }),
    'GET /api/todos': () => Response.json({ todos: [] }),
    'GET /api/car/conflicts': () => Response.json({ conflicts: [] }),
  })
  return () => n
}

const open = (search: string, fromHome = true) =>
  window.history.pushState(fromHome ? { fromHome: true } : null, '', `/schedule${search}`)

describe('ホームからの入口', () => {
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

  it('&new=1：その日の入力を開き、ホームから来たなら「やめる」で戻る操作をする', async () => {
    const user = userEvent.setup()
    serve([])
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    open('?d=2026-12-24&new=1')
    render(<SchedulePage userId="u1" today={TODAY} />)
    expect(await screen.findByRole('heading', { name: '予定を追加' })).toBeInTheDocument()
    expect(screen.getAllByDisplayValue('2026-12-24').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(back).toHaveBeenCalledTimes(1)
  })

  it('ホームから来ていない入力は、今までどおり予定のタブに残る', async () => {
    const user = userEvent.setup()
    serve([])
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    open('?d=2026-12-24&new=1', false)
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: 'やめる' }))
    expect(back).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: '2026年12月' })).toBeInTheDocument(),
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
