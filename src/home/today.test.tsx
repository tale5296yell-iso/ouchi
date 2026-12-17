import '@testing-library/jest-dom/vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { startOfDay, ymdOf } from '@/schedule/date'
import { route } from '@/test/route'
import { HomeToday, KONDATE_URL } from './HomeToday'

/* ホームの「今日」（PR 3-4） */

const now = Math.floor(Date.now() / 1000)
const S = startOfDay(ymdOf(now))
const MEMBERS = [
  { id: 'm1', displayName: 'いそ', color: '#3a7bd5', shortLabel: 'い' },
  { id: 'm3', displayName: 'こたろう', color: '#e9a03b', shortLabel: 'こ' },
]
const todo = (over: Record<string, unknown>) => ({
  id: 't',
  mine: true,
  kind: 'shared',
  ownerMemberId: 'm1',
  assigneeMemberId: null,
  title: 'x',
  memo: null,
  priority: 1,
  dueAt: null,
  repeat: null,
  showOnCalendar: false,
  version: 1,
  items: [],
  done: null,
  occurrenceKey: 'once',
  eventId: null,
  eventTitle: null,
  ...over,
})

function serve(over: Record<string, () => Response> = {}) {
  return route({
    'GET /api/events': () =>
      Response.json({
        events: [
          {
            id: 'e1',
            mine: true,
            visibility: 'full',
            title: 'スイミング',
            location: null,
            memo: null,
            category: null,
            allDay: false,
            startAt: S + 14 * 3600,
            endAt: S + 15 * 3600,
            ownerMemberId: 'm1',
            memberIds: ['m3'],
          },
          {
            id: 'b1',
            mine: false,
            visibility: 'busy',
            allDay: false,
            startAt: S + 9 * 3600,
            endAt: S + 10 * 3600,
          },
        ],
      }),
    'GET /api/todos': () =>
      Response.json({
        todos: [
          todo({ id: 'a', title: '給食費', dueAt: S - 60, priority: 3 }),
          todo({
            id: 'b',
            title: '宿題',
            dueAt: S + 23 * 3600 + 59 * 60,
            kind: 'assigned',
            assigneeMemberId: 'm3',
          }),
          todo({ id: 'c', title: '歯みがき', repeat: 'daily', occurrenceKey: 'D' }),
          todo({ id: 'd', title: '来週の物', dueAt: S + 7 * 86400 }),
          todo({ id: 'e', title: '済んだ物', dueAt: S + 3600, done: { by: 'm1', at: now } }),
        ],
      }),
    'GET /api/family': () => Response.json({ members: MEMBERS }),
    ...over,
  })
}

describe('ホームの「今日」', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('今日の予定を時間順に、だれの予定かと一緒に出す。時間帯のみは「予定あり」', async () => {
    serve()
    render(<HomeToday />)
    const box = await screen.findByRole('region', { name: '今日の予定' })
    await within(box).findByText('スイミング')
    const items = within(box)
      .getAllByRole('listitem')
      .map((li) => li.textContent)
    expect(items[0]).toContain('予定あり')
    expect(items[1]).toContain('スイミング')
    expect(items[1]).toContain('こたろう')
  })

  it('今日のやること：期限切れ・今日まで・毎日の物だけ。来週の物と完了した物は出さない', async () => {
    serve()
    render(<HomeToday />)
    const box = await screen.findByRole('region', { name: '今日のやること' })
    await within(box).findByText(/給食費/)
    expect(box).toHaveTextContent('緊急給食費')
    expect(box).toHaveTextContent('宿題（こたろう）')
    expect(box).toHaveTextContent('歯みがき')
    expect(box).not.toHaveTextContent('来週の物')
    expect(box).not.toHaveTextContent('済んだ物')
  })

  it('空の状態の文', async () => {
    serve({
      'GET /api/events': () => Response.json({ events: [] }),
      'GET /api/todos': () => Response.json({ todos: [] }),
    })
    render(<HomeToday />)
    expect(await screen.findByText('今日の予定はありません。')).toBeInTheDocument()
    expect(await screen.findByText('今日のやることはありません。')).toBeInTheDocument()
  })

  it('読めなかった欄だけ知らせ、「もう一度」で読み直す', async () => {
    const user = userEvent.setup()
    let fail = true
    serve({
      'GET /api/todos': () =>
        fail
          ? Response.json({ error: { message: 'x' } }, { status: 500 })
          : Response.json({ todos: [] }),
    })
    render(<HomeToday />)
    expect(await screen.findByRole('alert')).toHaveTextContent('やることを読み込めませんでした。')
    expect(await screen.findByText('スイミング')).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'もう一度' }))
    expect(await screen.findByText('今日のやることはありません。')).toBeInTheDocument()
  })

  it('こんだてへのリンクは別のタブで開く', async () => {
    serve()
    render(<HomeToday />)
    const link = screen.getByRole('link', { name: /こんだてを開く/ })
    expect(link).toHaveAttribute('href', KONDATE_URL)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('予定・Todo のタブへ移れる', async () => {
    const user = userEvent.setup()
    serve()
    const nav = vi.fn()
    render(<HomeToday onNavigate={nav} />)
    await user.click(screen.getByRole('button', { name: 'Todo のタブへ' }))
    expect(nav).toHaveBeenCalledWith('/todo')
  })
})
