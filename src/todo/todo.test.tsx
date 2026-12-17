import '@testing-library/jest-dom/vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { startOfDay, ymdOf } from '@/schedule/date'
import { route } from '@/test/route'
import { TodoPage } from './TodoPage'
import type { Todo } from './types'

/* Todo のタブ（PR 3-2） */

const MEMBERS = [
  { id: 'm1', displayName: 'いそ', color: '#3a7bd5', shortLabel: 'い' },
  { id: 'm2', displayName: 'はな', color: '#e0607e', shortLabel: 'は' },
  { id: 'm3', displayName: 'こたろう', color: '#e9a03b', shortLabel: 'こ' },
]
const today = startOfDay(ymdOf(Math.floor(Date.now() / 1000)))
const todo = (over: Partial<Todo> = {}): Todo => ({
  id: 't1',
  mine: true,
  kind: 'shared',
  ownerMemberId: 'm1',
  assigneeMemberId: null,
  title: '回覧板を回す',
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

function serve(todos: Todo[], extra: Record<string, (init?: RequestInit) => Response> = {}) {
  return route({
    'GET /api/todos': () => Response.json({ todos }),
    'GET /api/family': () => Response.json({ members: MEMBERS }),
    ...extra,
  })
}

describe('Todo のタブ', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('期限ごとに分け、優先度・担当者・サブタスクの進み・個人用の印を出す', async () => {
    serve([
      todo({ id: 'a', title: '期限切れの物', dueAt: today - 60, priority: 3 }),
      todo({
        id: 'b',
        title: '宿題',
        kind: 'assigned',
        assigneeMemberId: 'm3',
        items: [
          { id: 'i1', title: 'A', done: true },
          { id: 'i2', title: 'B', done: false },
        ],
      }),
      todo({ id: 'c', title: '自分の用事', kind: 'personal' }),
    ])
    render(<TodoPage />)
    const overdue = await screen.findByRole('region', { name: '期限切れ（1）' })
    expect(overdue).toHaveTextContent('緊急期限切れの物')
    const noDue = screen.getByRole('region', { name: '期限なし（2）' })
    expect(within(noDue).getByText('こたろう')).toBeInTheDocument()
    expect(within(noDue).getByText('1/2')).toBeInTheDocument()
    expect(within(noDue).getByText('自分だけ')).toBeInTheDocument()
  })

  it('空なら「やることはありません」', async () => {
    serve([])
    render(<TodoPage />)
    expect(await screen.findByText('やることはありません。')).toBeInTheDocument()
  })

  it('完了を押すとチェックが弾み、今の回の識別子で送る', async () => {
    const user = userEvent.setup()
    const calls = serve([todo({ repeat: 'weekly', occurrenceKey: 'W2026-12-14' })], {
      'POST /api/todos/t1/complete': () => Response.json({ ok: true, already: false }),
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: '「回覧板を回す」を完了にする' }))
    expect(document.querySelector('.todo-pop')).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/todos/t1/complete')?.body).toEqual({
      key: 'W2026-12-14',
    })
  })

  it('完了の取り消し', async () => {
    const user = userEvent.setup()
    const calls = serve([todo({ done: { by: 'm2', at: today } })], {
      'POST /api/todos/t1/undo': () => Response.json({ ok: true }),
    })
    render(<TodoPage />)
    expect(await screen.findByText('はなが完了')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '「回覧板を回す」の完了を取り消す' }))
    expect(calls.some((c) => c.key === 'POST /api/todos/t1/undo')).toBe(true)
  })

  it('追加：担当者・優先度・日付だけの期限（23:59）・サブタスクを送る', async () => {
    const user = userEvent.setup()
    const calls = serve([], {
      'POST /api/todos': () => Response.json({ todo: todo() }, { status: 201 }),
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: 'やることを追加' }))
    await user.type(screen.getByLabelText('件名'), '上履きを洗う')
    await user.click(screen.getByLabelText('担当者を決める'))
    await user.selectOptions(screen.getByLabelText('担当者'), 'こたろう')
    await user.click(screen.getByLabelText('高'))
    await user.type(screen.getByLabelText('期限の日'), '2027-01-08')
    await user.selectOptions(screen.getByLabelText('繰り返し'), '毎週')
    await user.click(screen.getByRole('button', { name: 'サブタスクを足す' }))
    await user.type(screen.getByLabelText('サブタスク1'), '乾かす')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('button', { name: 'やることを追加' })
    expect(calls.find((c) => c.key === 'POST /api/todos')?.body).toEqual({
      title: '上履きを洗う',
      kind: 'assigned',
      assigneeMemberId: 'm3',
      priority: 2,
      dueAt: startOfDay({ y: 2027, m: 1, d: 8 }) + 23 * 3600 + 59 * 60,
      repeat: 'weekly',
      memo: null,
      showOnCalendar: false,
      items: [{ title: '乾かす', done: false }],
    })
  })

  it('通信が無いときは入力を残す。版の不一致は最新で編集し直せる', async () => {
    const user = userEvent.setup()
    let n = 0
    const calls = serve([todo()], {
      'PATCH /api/todos/t1': () => {
        n++
        if (n === 1) throw new TypeError('Failed to fetch')
        if (n === 2)
          return Response.json(
            { error: { message: '' }, todo: todo({ title: '先に変えた', version: 2 }) },
            { status: 409 },
          )
        return Response.json({ todo: todo() })
      },
    })
    render(<TodoPage />)
    await user.click(await screen.findByText('回覧板を回す'))
    await user.clear(screen.getByLabelText('件名'))
    await user.type(screen.getByLabelText('件名'), '回覧板')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('通信が戻ったら保存してください')
    expect(screen.getByLabelText('件名')).toHaveValue('回覧板')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await user.click(await screen.findByRole('button', { name: '最新の内容で編集し直す' }))
    expect(screen.getByLabelText('件名')).toHaveValue('先に変えた')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    const patches = calls.filter((c) => c.key === 'PATCH /api/todos/t1')
    expect(patches[2]?.body).toMatchObject({ version: 2 })
  })

  it('家族の Todo は、種類を変えられない', async () => {
    const user = userEvent.setup()
    serve([todo({ mine: false, ownerMemberId: 'm2' })])
    render(<TodoPage />)
    await user.click(await screen.findByText('回覧板を回す'))
    expect(screen.getByLabelText('自分だけ（個人用）')).toBeDisabled()
    expect(screen.getByText('種類を変えられるのは、作った人だけです。')).toBeInTheDocument()
  })

  it('完了履歴を件名で探す', async () => {
    const user = userEvent.setup()
    const calls = serve([], {
      'GET /api/todos/history': () =>
        Response.json({
          history: [
            {
              todoId: 't1',
              title: '上履きを洗う',
              kind: 'shared',
              occurrenceKey: 'W2026-12-14',
              completedAt: today + 9 * 3600,
              completedBy: 'm2',
            },
          ],
        }),
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: '完了履歴' }))
    expect(await screen.findByText('上履きを洗う')).toBeInTheDocument()
    expect(screen.getByText(/9:00 はな/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('件名で探す'), '上履き')
    await vi.waitFor(() =>
      expect(calls.some((c) => c.key.includes('q=%E4%B8%8A%E5%B1%A5%E3%81%8D'))).toBe(true),
    )
  })
})

describe('予定への紐づけ（3-3）', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('期限の日の予定から選んで紐づけ、一覧に予定の名前を出す', async () => {
    const user = userEvent.setup()
    const day = startOfDay({ y: 2027, m: 1, d: 8 })
    const calls = serve([], {
      'POST /api/todos': () => Response.json({ todo: todo() }, { status: 201 }),
      'GET /api/events': () =>
        Response.json({
          events: [
            {
              id: 'e1',
              mine: true,
              visibility: 'full',
              title: '参観日',
              location: null,
              memo: null,
              category: null,
              allDay: false,
              startAt: day + 10 * 3600,
              endAt: day + 11 * 3600,
              ownerMemberId: 'm1',
              memberIds: [],
            },
            {
              id: 'b1',
              mine: false,
              visibility: 'busy',
              allDay: false,
              startAt: day,
              endAt: day + 3600,
            },
          ],
        }),
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: 'やることを追加' }))
    await user.type(screen.getByLabelText('件名'), '上履き')
    await user.type(screen.getByLabelText('期限の日'), '2027-01-08')
    const picker = screen.getByLabelText(/予定に紐づける/)
    await vi.waitFor(() => expect(picker).toHaveTextContent('10:00 参観日'))
    // 時間帯のみの予定は選べない
    expect(picker.querySelectorAll('option')).toHaveLength(2)
    await user.selectOptions(picker, '10:00 参観日')
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('button', { name: 'やることを追加' })
    expect(calls.find((c) => c.key === 'POST /api/todos')?.body).toMatchObject({ eventId: 'e1' })
  })

  it('紐づけを変えない編集では eventId を送らない（見えない紐づけを外さない）', async () => {
    const user = userEvent.setup()
    const calls = serve([todo({ mine: false })], {
      'PATCH /api/todos/t1': () => Response.json({ todo: todo() }),
    })
    render(<TodoPage />)
    await user.click(await screen.findByText('回覧板を回す'))
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('button', { name: 'やることを追加' })
    expect(calls.find((c) => c.key === 'PATCH /api/todos/t1')?.body).not.toHaveProperty('eventId')
  })

  it('一覧に紐づく予定の名前を出す', async () => {
    serve([todo({ eventId: 'e1', eventTitle: '参観日' })])
    render(<TodoPage />)
    expect(await screen.findByText('予定：参観日')).toBeInTheDocument()
  })
})
