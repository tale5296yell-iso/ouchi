import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { DAY, dateInput, startOfDay, ymdOf } from '@/schedule/date'
import { route } from '@/test/route'
import { END_OF_DAY } from './group'
import { todayProgress } from './TodayProgress'
import { TodoPage } from './TodoPage'
import type { HistoryRow, Todo } from './types'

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

/** 一覧と同じ完了情報から履歴を返し、繰り返しの前の回があれば末尾に足す。 */
function historyOf(items: Todo[], previous: HistoryRow[] = []) {
  return () =>
    Response.json({
      history: [
        ...items.flatMap((t) =>
          t.done
            ? [
                {
                  todoId: t.id,
                  title: t.title,
                  kind: t.kind,
                  occurrenceKey: t.occurrenceKey,
                  completedAt: t.done.at,
                  completedBy: t.done.by,
                },
              ]
            : [],
        ),
        ...previous,
      ],
    })
}

describe('やることの追加と戻る操作', () => {
  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    window.history.replaceState(null, '', '/')
  })

  it.each(['やめる', '閉じる', '端末の戻る', '保存する'])(
    'ホームから新規入力に直接入り、%s でホームに一度だけ戻る',
    async (action) => {
      const user = userEvent.setup()
      const calls = serve([], {
        'POST /api/todos': () => Response.json({ todo: todo() }, { status: 201 }),
      })
      window.history.pushState({ fromHome: true }, '', '/todo?new=1')
      const push = vi.spyOn(window.history, 'pushState')
      const back = vi.spyOn(window.history, 'back')
      render(<TodoPage />)
      expect(await screen.findByRole('dialog', { name: 'やることを追加' })).toBeInTheDocument()
      expect(window.location.search).toBe('')
      if (action === '保存する') await user.type(screen.getByLabelText('件名'), '買い出し')
      if (action === '端末の戻る') window.history.back()
      else await user.click(screen.getByRole('button', { name: action }))
      await waitFor(() => expect(window.location.pathname).toBe('/'))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(push).not.toHaveBeenCalled()
      expect(back).toHaveBeenCalledTimes(1)
      expect(calls.filter((c) => c.key === 'POST /api/todos')).toHaveLength(
        action === '保存する' ? 1 : 0,
      )
    },
  )

  it.each(['/todo', '/todo?new=1'])(
    'ホームの印がない %s は一度戻るとTodo一覧に残る',
    async (url) => {
      const user = userEvent.setup()
      serve([])
      window.history.pushState(null, '', url)
      const push = vi.spyOn(window.history, 'pushState')
      render(<TodoPage />)
      if (url === '/todo') {
        await screen.findByText('やることはありません。')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'やることを追加' }))
      }
      await user.click(await screen.findByRole('button', { name: 'やめる' }))
      await waitFor(() => expect(window.history.state).toBeNull())
      expect(push).toHaveBeenCalledTimes(1)
      expect(window.location.pathname + window.location.search).toBe('/todo')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    },
  )
})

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
    const overdue = await screen.findByRole('region', { name: '期限切れ' })
    expect(overdue).toHaveTextContent('緊急期限切れの物')
    const noDue = screen.getByRole('region', { name: '期限なし' })
    expect(within(noDue).getByText('こたろう')).toBeInTheDocument()
    expect(within(noDue).getByText('1/2')).toBeInTheDocument()
    expect(within(noDue).getByText('自分だけ')).toBeInTheDocument()
  })

  it('空なら「やることはありません」', async () => {
    serve([])
    render(<TodoPage />)
    expect(await screen.findByText('やることはありません。')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('今日の分は今日が期限・持ち越し・期限なしの毎日。済ませた持ち越しはその日だけ残す', () => {
    const done = { by: 'm1', at: today }
    const before = { by: 'm1', at: today - 60 }
    expect(
      todayProgress(
        [
          todo({ dueAt: today + END_OF_DAY, done: before }),
          todo({ dueAt: today - DAY }),
          todo({ dueAt: today - DAY, done }),
          todo({ repeat: 'daily' }),
          todo({ dueAt: today - DAY, done: before }),
          todo({ dueAt: today + DAY }),
          todo({ repeat: 'weekly' }),
          todo(),
        ],
        today,
      ),
    ).toEqual({ total: 4, done: 2 })
  })

  it('完了の保存が反映されたら全件達成を知らせる', async () => {
    const user = userEvent.setup()
    const item = todo({ dueAt: today })
    serve([item], {
      'POST /api/todos/t1/complete': () => {
        item.done = { by: 'm1', at: today }
        return Response.json({ ok: true, already: false, completedAt: today, completedBy: 'm1' })
      },
    })
    render(<TodoPage />)
    const progress = await screen.findByRole('status')
    expect(progress).toHaveTextContent('1件中 0件 完了')
    await user.click(screen.getByRole('button', { name: /を完了にする/ }))
    expect(progress).not.toHaveTextContent('今日の分、完了！')
    expect(await screen.findByText('今日の分、完了！')).toBeInTheDocument()
    expect(progress).toHaveTextContent('100%')
    expect(screen.queryByRole('region', { name: '完了' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /を完了にする/ })).not.toBeInTheDocument()
  })

  it('縦移動は無視し、左スワイプで確認、右で閉じる。確定時のみ同時刻の明日へ変更', async () => {
    const user = userEvent.setup()
    const item = todo({ dueAt: today - DAY + 9 * 3600, version: 3 })
    const calls = serve([item], {
      'GET /api/todos/t1': () => Response.json({ todo: item }),
      'PATCH /api/todos/t1': () => {
        item.dueAt = today + DAY + 9 * 3600
        return Response.json({ todo: item })
      },
    })
    render(<TodoPage />)
    const el = await screen.findByText(item.title)
    const swipe = (dx: number, dy: number) => {
      fireEvent.touchStart(el, { touches: [{ identifier: 1, clientX: 150, clientY: 70 }] })
      fireEvent.touchEnd(el, {
        changedTouches: [{ identifier: 1, clientX: 150 + dx, clientY: 70 + dy }],
      })
    }
    swipe(-60, 90)
    expect(screen.queryByText('明日に延ばす')).not.toBeInTheDocument()
    swipe(-80, 5)
    expect(screen.getByText('明日に延ばす')).toBeInTheDocument()
    swipe(80, 5)
    expect(screen.queryByText('明日に延ばす')).not.toBeInTheDocument()
    swipe(-80, 5)
    expect(calls.some((c) => c.key.endsWith('/t1'))).toBe(false)
    await user.click(screen.getByText('明日に延ばす'))
    expect(await screen.findByRole('region', { name: 'これから' })).toHaveTextContent(item.title)
    expect(calls.filter((c) => c.key.startsWith('PATCH'))).toEqual([
      { key: 'PATCH /api/todos/t1', body: { version: 3, dueAt: today + DAY + 9 * 3600 } },
    ])
  })

  it('子どもは自分の個人用だけ。期限なし、繰り返し、完了済み、明日以降には延期を出さない', async () => {
    const user = userEvent.setup()
    const personal = todo({ kind: 'personal', dueAt: today + END_OF_DAY })
    const calls = serve(
      [
        personal,
        { ...personal, id: 'other', mine: false },
        { ...personal, id: 'date', dueAt: today + DAY },
        { ...personal, id: 'done', done: { by: 'm1', at: today } },
        { ...personal, id: 'daily', repeat: 'daily', occurrenceKey: 'D' },
        { ...personal, id: 'none', dueAt: null },
        todo({ id: 'shared', dueAt: today }),
        todo({ id: 'assigned', kind: 'assigned', assigneeMemberId: 'm1', dueAt: today }),
      ],
      {
        'GET /api/todos/t1': () => Response.json({ todo: personal }),
        'PATCH /api/todos/t1': () => Response.json({ todo: personal }),
      },
    )
    render(<TodoPage isChild />)
    const action = await screen.findByRole('button', { name: /の期限を明日に延ばす/ })
    action.focus()
    await user.keyboard('{Enter}{Tab}')
    expect(screen.getByText('明日に延ばす')).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(calls.find((c) => c.key.startsWith('PATCH'))?.body).toEqual({
      version: 1,
      dueAt: today + DAY + END_OF_DAY,
    })
  })

  it('ほかの人が先に完了していたときは、版が同じでも延期しない', async () => {
    const user = userEvent.setup()
    const item = todo({ dueAt: today })
    const calls = serve([item], {
      'GET /api/todos/t1': () =>
        Response.json({ todo: { ...item, done: { by: 'm2', at: today } } }),
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: /の期限を明日に延ばす/ }))
    await user.click(screen.getByText('明日に延ばす'))
    expect(await screen.findByRole('alert')).toHaveTextContent('期限を確認')
    expect(calls.some((c) => c.key.startsWith('PATCH'))).toBe(false)
  })

  it('延期の通信失敗で予定を移動したり達成済みにしたりしない', async () => {
    const user = userEvent.setup()
    const item = todo({ dueAt: today })
    serve([item], {
      'GET /api/todos/t1': () => Response.json({ todo: item }),
      'PATCH /api/todos/t1': () => {
        throw new Error('offline')
      },
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: /の期限を明日に延ばす/ }))
    await user.click(screen.getByText('明日に延ばす'))
    expect(await screen.findByRole('alert')).toHaveTextContent('通信が戻ったら')
    expect(screen.getByRole('status')).toHaveTextContent('1件中 0件 完了')
  })

  it('完了を押すとチェックが弾み、今の回の識別子で送る', async () => {
    const user = userEvent.setup()
    const calls = serve([todo({ repeat: 'weekly', occurrenceKey: 'W2026-12-14' })], {
      'POST /api/todos/t1/complete': () =>
        Response.json({ ok: true, already: false, completedAt: today, completedBy: 'm1' }),
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: '「回覧板を回す」を完了にする' }))
    expect(document.querySelector('.todo-pop')).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/todos/t1/complete')?.body).toEqual({
      key: 'W2026-12-14',
    })
  })

  it('未完了には完了欄を出さず、完了直後は同じ回を元に戻せる', async () => {
    const user = userEvent.setup()
    const item = todo({ repeat: 'daily', occurrenceKey: `D${dateInput(today)}` })
    const calls = serve(
      [item, todo({ id: 't2', title: '済んだ用事', done: { by: 'm2', at: today } })],
      {
        'POST /api/todos/t1/complete': () => {
          item.done = { by: 'm1', at: today }
          return Response.json({ ok: true, already: false, completedAt: today, completedBy: 'm1' })
        },
        'POST /api/todos/t1/undo': () => {
          item.done = null
          return Response.json({ ok: true })
        },
      },
    )
    render(<TodoPage />)
    const check = await screen.findByRole('button', { name: /を完了にする/ })
    expect(screen.queryByText('済んだ用事')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '完了' })).not.toBeInTheDocument()
    await user.click(check)
    await user.click(await screen.findByRole('button', { name: /元に戻す/ }))
    expect(await screen.findByRole('button', { name: /を完了にする/ })).toBeEnabled()
    expect(calls.find((c) => c.key === 'POST /api/todos/t1/undo')?.body).toMatchObject({
      key: item.occurrenceKey,
      completedAt: today,
      completedBy: 'm1',
    })
  })

  it('完了直後の「元に戻す」は8秒で消え、完了欄も残らない', async () => {
    const item = todo()
    serve([item], {
      'POST /api/todos/t1/complete': () => {
        item.done = { by: 'm1', at: today }
        return Response.json({ ok: true, already: false, completedAt: today, completedBy: 'm1' })
      },
    })
    render(<TodoPage />)
    const check = await screen.findByRole('button', { name: /を完了にする/ })
    vi.useFakeTimers()
    try {
      await act(async () => {
        fireEvent.click(check)
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(450)
      })
      expect(check).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /元に戻す/ })).toBeEnabled()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(8000)
      })
      expect(screen.queryByRole('button', { name: /元に戻す/ })).not.toBeInTheDocument()
      expect(screen.queryByText(item.title)).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('完了に失敗したら項目を残し、元に戻す操作も出さない', async () => {
    const user = userEvent.setup()
    serve([todo()], {
      'POST /api/todos/t1/complete': () => {
        throw new Error('offline')
      },
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: /を完了にする/ }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /を完了にする/ })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /元に戻す/ })).not.toBeInTheDocument()
  })

  it('同時に家族が先に完了した場合は、自分の取り消しとして案内しない', async () => {
    const user = userEvent.setup()
    const item = todo({ dueAt: today })
    serve([item], {
      'POST /api/todos/t1/complete': () => {
        item.done = { by: 'm2', at: today }
        return Response.json({ ok: true, already: true })
      },
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: /を完了にする/ }))
    expect(await screen.findByText('今日の分、完了！')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /元に戻す/ })).not.toBeInTheDocument()
  })

  it('履歴で今の回だけ未完了に戻し、前の回を残す', async () => {
    const user = userEvent.setup()
    const item = todo({
      repeat: 'daily',
      occurrenceKey: `D${dateInput(today)}`,
      done: { by: 'm2', at: today },
    })
    const previous = {
      todoId: item.id,
      title: item.title,
      kind: item.kind,
      completedAt: today - DAY,
      completedBy: 'm1',
      occurrenceKey: `D${dateInput(today - DAY)}`,
    }
    const calls = serve([item], {
      'GET /api/todos/history': historyOf([item], [previous]),
      'POST /api/todos/t1/undo': () => {
        item.done = null
        return Response.json({ ok: true })
      },
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: '完了履歴' }))
    const restore = await screen.findByRole('button', { name: '「回覧板を回す」を未完了に戻す' })
    expect(screen.getAllByText(item.title)).toHaveLength(2)
    await user.click(restore)
    await waitFor(() => expect(screen.getAllByText(item.title)).toHaveLength(1))
    expect(screen.getByText(/0:00 いそ/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /を未完了に戻す/ })).not.toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/todos/t1/undo')?.body).toMatchObject({
      key: item.occurrenceKey,
      completedAt: today,
      completedBy: 'm2',
    })
    await user.click(screen.getByRole('button', { name: '未完了' }))
    expect(
      await screen.findByRole('button', { name: '「回覧板を回す」を完了にする' }),
    ).toBeEnabled()
  })

  it('子どもは自分の個人用だけ履歴から戻せる', async () => {
    const user = userEvent.setup()
    const done = { by: 'm1', at: today }
    const items = [todo({ done }), todo({ id: 't2', title: '自分の用事', kind: 'personal', done })]
    serve(items, { 'GET /api/todos/history': historyOf(items) })
    render(<TodoPage isChild />)
    await user.click(await screen.findByRole('button', { name: '完了履歴' }))
    expect(
      await screen.findByRole('button', { name: '「自分の用事」を未完了に戻す' }),
    ).toBeEnabled()
    expect(screen.getByText('回覧板を回す')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: '「回覧板を回す」を未完了に戻す' }),
    ).not.toBeInTheDocument()
  })

  it('追加：担当者・優先度・日付だけの期限（23:59）・サブタスクを送る', async () => {
    const user = userEvent.setup()
    const calls = serve([], {
      'POST /api/todos': () => Response.json({ todo: todo() }, { status: 201 }),
    })
    render(<TodoPage />)
    await user.click(await screen.findByRole('button', { name: 'やることを追加' }))
    expect(screen.getByRole('dialog', { name: 'やることを追加' })).toBeInTheDocument()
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
