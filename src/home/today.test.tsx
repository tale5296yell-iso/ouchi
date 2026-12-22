import '@testing-library/jest-dom/vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { dateInput, startOfDay, ymdOf } from '@/schedule/date'
import { resetDisplay, setDisplay } from '@/settings/display'
import { route } from '@/test/route'
import { dueLabel } from '@/todo/group'
import { HomeToday as ScopedToday } from './HomeToday'
import { HomeToday, homeMe, homeResponse, KONDATE_URL } from './homeFixture'
import { useHomeFeed } from './useHomeFeed'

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

function holdRead() {
  let finish!: (value: Response) => void
  const response = new Promise<Response>((resolve) => {
    finish = resolve
  })
  vi.mocked(fetch).mockReturnValueOnce(response)
  return finish
}

function serve(over: Record<string, () => Response> = {}) {
  return route({
    'GET /api/kondate/home': () =>
      Response.json({ error: { code: 'kondate_closed' } }, { status: 403 }),
    'GET /api/home/schedule': () =>
      homeResponse([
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
      ]),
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

  it('期限前の物も含めて未完了の全件を数え、未来の期限には日付を付ける', async () => {
    serve()
    render(<HomeToday />)
    const box = await screen.findByRole('region', { name: 'やること' })
    await within(box).findByText(/給食費/)
    expect(box).toHaveTextContent('緊急給食費')
    expect(box).toHaveTextContent('あと4件')
    expect(box).toHaveTextContent('宿題')
    expect(box).toHaveTextContent('こたろう')
    expect(box).toHaveTextContent('歯みがき')
    expect(box).toHaveTextContent('来週の物')
    expect(box).toHaveTextContent(dueLabel(S + 7 * 86400))
    expect(box).not.toHaveTextContent('済んだ物')
  })

  it('空の状態の文', async () => {
    serve({
      'GET /api/home/schedule': () => homeResponse(),
      'GET /api/todos': () => Response.json({ todos: [] }),
    })
    render(<HomeToday />)
    expect(await screen.findByText('今日の予定はありません。')).toBeInTheDocument()
    expect(await screen.findByText('未完了のやることはありません。')).toBeInTheDocument()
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
    expect(await screen.findByText('未完了のやることはありません。')).toBeInTheDocument()
  })

  it('こんだてへのリンクは別のタブで開く', async () => {
    serve()
    render(<HomeToday />)
    const link = await screen.findByRole('link', { name: /こんだてを開く/ })
    expect(link).toHaveAttribute('href', KONDATE_URL)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('こんだてを使い始めた家族には、今日の昼と夜を出し、押すとこんだてのタブへ移る', async () => {
    const user = userEvent.setup()
    const dish = (name: string, allergy: boolean) => ({
      position: 0,
      entry: { date: '2026-12-17', slot: 'dinner', position: 0, recipeId: 'r1', freeText: null },
      recipe: { id: 'r1', name, emoji: '🍳' },
      ngMatches: allergy
        ? [{ ngFoodId: 'n', ngName: '卵', severity: 'allergy', ingredientName: '卵' }]
        : [],
    })
    serve({
      'GET /api/kondate/home': () =>
        Response.json({
          date: dateInput(now),
          weekPlannedCount: 1,
          meals: [
            { slot: 'lunch', dishes: [] },
            { slot: 'dinner', dishes: [dish('親子丼', true)] },
          ],
        }),
    })
    const nav = vi.fn()
    render(<HomeToday onNavigate={nav} />)
    await user.click(await screen.findByRole('button', { name: /親子丼/ }))
    expect(nav).toHaveBeenCalledWith('/kondate/recipes/r1')
    expect(screen.getByLabelText('アレルギー')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /まだ決まっていません/ }))
    expect(nav).toHaveBeenCalledWith('/kondate/plan')
    expect(screen.queryByRole('link', { name: /こんだてを開く/ })).not.toBeInTheDocument()
  })

  it('見出しの「追加」で予定・Todo のタブへ移れる', async () => {
    const user = userEvent.setup()
    serve()
    const nav = vi.fn()
    render(<HomeToday onNavigate={nav} />)
    const todos = await screen.findByRole('region', { name: 'やること' })
    await user.click(within(todos).getByRole('button', { name: '追加' }))
    expect(nav).toHaveBeenCalledWith('/todo?new=1', { fromHome: true })
    const events = screen.getByRole('region', { name: '今日の予定' })
    await user.click(within(events).getByRole('button', { name: '追加' }))
    // 予定はその日の入力へ（ホームから来た印つき。閉じる・保存の後にホームの元の位置へ戻る）
    expect(nav).toHaveBeenCalledWith(
      expect.stringMatching(/^\/schedule\?d=\d{4}-\d{2}-\d{2}&new=1$/),
      {
        fromHome: true,
      },
    )
  })

  it('ホームでやることを完了にでき、失敗したら戻して知らせる', async () => {
    const user = userEvent.setup()
    let ok = true
    const calls = serve({
      'POST /api/todos/a/complete': () =>
        ok
          ? Response.json({ ok: true })
          : Response.json({ error: { message: 'だめ' } }, { status: 500 }),
    })
    render(<HomeToday />)
    const box = await screen.findByRole('checkbox', { name: /給食費/ })
    await user.click(box)
    expect(box).toBeChecked()
    expect(calls.find((c) => c.key === 'POST /api/todos/a/complete')).toBeTruthy()
    ok = false
    const other = screen.getByRole('checkbox', { name: /歯みがき/ })
    await user.click(other)
    expect(await screen.findByRole('alert')).toHaveTextContent('完了にできませんでした')
    expect(other).not.toBeChecked()
  })

  it('連打しても同じ回の保存は一度だけ。最後の1件は保存に成功してから完了と表示する', async () => {
    const user = userEvent.setup()
    const item = todo({ title: '連絡帳', dueAt: S + 3600 })
    const calls = serve({
      'GET /api/todos': () => Response.json({ todos: [item] }),
      'POST /api/todos/t/complete': () => Response.json({ ok: true }),
    })
    render(<HomeToday />)
    const box = await screen.findByRole('checkbox', { name: /連絡帳/ })
    const finish = holdRead()
    await user.click(box)
    expect(box).toBeChecked()
    expect(box).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('保存中…')).toBeInTheDocument()
    await user.click(box)
    expect(box).toBeChecked()
    expect(screen.queryByText('すべて完了')).not.toBeInTheDocument()
    await act(async () => finish(Response.json({ todos: [item] })))
    expect(screen.getByText('すべて完了')).toBeInTheDocument()
    expect(calls.filter((c) => c.key.startsWith('POST')).map((c) => c.key)).toEqual([
      'POST /api/todos/t/complete',
    ])
  })

  it('別の端末が完了を取り消したら、再取得でチェックと残数を戻す', async () => {
    const user = userEvent.setup()
    const item = todo({ title: '連絡帳', dueAt: S + 3600 })
    serve({
      'GET /api/todos': () => Response.json({ todos: [item] }),
      'POST /api/todos/t/complete': () => Response.json({ ok: true }),
    })
    render(<HomeToday />)
    const box = await screen.findByRole('checkbox', { name: /連絡帳/ })
    await user.click(box)
    expect(await screen.findByText('すべて完了')).toBeInTheDocument()
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    expect(await screen.findByText('あと1件')).toBeInTheDocument()
    expect(box).not.toBeChecked()
  })

  it.each(['online', 'focus'])(
    '完了を取り消す途中で%sの再取得が重なっても未完了の行を復元する',
    async (event) => {
      const user = userEvent.setup()
      const item = todo({ title: '連絡帳', dueAt: S + 3600 })
      let done = false
      const read = () =>
        Response.json({ todos: [{ ...item, done: done ? { by: 'm1', at: now } : null }] })
      serve({
        'GET /api/todos': read,
        'POST /api/todos/t/complete': () => {
          done = true
          return Response.json({ ok: true })
        },
        'POST /api/todos/t/undo': () => {
          done = false
          return Response.json({ ok: true })
        },
      })
      render(<HomeToday />)
      const box = await screen.findByRole('checkbox', { name: /連絡帳/ })
      await user.click(box)
      const finish = holdRead()
      await user.click(box)
      expect(box).not.toBeChecked()
      await act(async () => {
        window.dispatchEvent(new Event(event))
      })
      await act(async () => finish(read()))
      expect(await screen.findByRole('checkbox', { name: /連絡帳/ })).not.toBeChecked()
      expect(screen.getByText('あと1件')).toBeInTheDocument()
    },
  )

  it('日付をまたいで回が変わっていたら、前の回を完了にせず読み直す', async () => {
    const user = userEvent.setup()
    let key = 'D'
    const calls = serve({
      'GET /api/todos': () =>
        Response.json({
          todos: [todo({ id: 'c', title: '歯みがき', repeat: 'daily', occurrenceKey: key })],
        }),
    })
    render(<HomeToday />)
    const box = await screen.findByRole('checkbox', { name: /歯みがき/ })
    key = 'D2'
    await user.click(box)
    expect(await screen.findByRole('alert')).toHaveTextContent('更新されていました')
    expect(calls.some((c) => c.key.includes('/complete'))).toBe(false)
  })
})

describe('ホームで先に見る欄とやることの量', () => {
  afterEach(() => {
    resetDisplay()
    vi.unstubAllGlobals()
  })
  it.each([
    ['schedule', ['今日の予定', 'やること', '今日のこんだて']],
    ['todo', ['やること', '今日の予定', '今日のこんだて']],
    ['dinner', ['今日のこんだて', '今日の予定', 'やること']],
  ] as const)('先頭が%sなら読み上げの順も合わせる', async (first, order) => {
    setDisplay('first', first)
    serve()
    render(<HomeToday />)
    await screen.findByText('スイミング')
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(order)
  })

  const all = [
    todo({ id: 'a', title: '提出', priority: 3, dueAt: S - 1 }),
    ...['練習', '準備', '洗濯'].map((title) => todo({ id: title, title, repeat: 'daily' })),
    todo({ id: 'later', title: '明日締切', priority: 3, dueAt: S + 89000 }),
    todo({ id: 'unscheduled', title: '期限なし', priority: 3 }),
  ]
  it('少なめでは緊急兼期限切れを一度だけ表示し、通常2件の後に残件を展開する', async () => {
    const user = userEvent.setup()
    setDisplay('size', 'small')
    let completed = false
    const calls = serve({
      'GET /api/todos': () =>
        Response.json({
          todos: all.map((t) =>
            t.id === '洗濯' && completed ? { ...t, done: { by: 'm1', at: now } } : t,
          ),
        }),
      'POST /api/todos/洗濯/complete': () => {
        completed = true
        return Response.json({})
      },
      'POST /api/todos/洗濯/undo': () => Response.json({}),
    })
    render(<HomeToday />)
    const more = await screen.findByRole('button', { name: 'ほか 1 件をすべて見る' })
    expect(screen.getAllByRole('checkbox')).toHaveLength(5)
    expect(screen.queryByText('洗濯')).not.toBeInTheDocument()
    await user.click(more)
    expect(screen.getAllByRole('checkbox')).toHaveLength(6)
    expect(screen.getByText('明日締切')).toBeInTheDocument()
    expect(screen.getAllByText('期限なし')).toHaveLength(2)
    const box = screen.getByRole('checkbox', { name: /洗濯/ })
    await user.click(box)
    expect(box).toBeChecked()
    expect(screen.getByText('あと5件')).toBeInTheDocument()
    await user.click(box)
    expect(box).not.toBeChecked()
    expect(screen.getByText('あと6件')).toBeInTheDocument()
    expect(calls.some((c) => c.key === 'POST /api/todos/洗濯/undo')).toBe(true)
  })
  it('いつもどおりでは先頭5件と残件の案内を保つ', async () => {
    serve({
      'GET /api/todos': () =>
        Response.json({
          todos: Array.from({ length: 7 }, (_, i) => todo({ id: String(i), repeat: 'daily' })),
        }),
    })
    render(<HomeToday />)
    expect(await screen.findByText('ほか 2 件をすべて見る')).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(5)
  })

  it('自分宛てだけ作成者のお願いを枠外でも示し、完了・取り消しと展開に追従する', async () => {
    const user = userEvent.setup()
    let done = false
    const ask = { kind: 'assigned', ownerMemberId: 'm3', mine: false, assigneeMemberId: 'm1' }
    serve({
      'GET /api/todos': () =>
        Response.json({
          todos: [
            ...Array.from({ length: 6 }, (_, i) =>
              todo({ id: String(i), title: '繰り返し' + i, repeat: 'weekly' }),
            ),
            todo({ ...ask, id: 'req', title: '依頼品', done: done ? { by: 'm1', at: now } : null }),
            todo({ ...ask, id: 'self', mine: true, ownerMemberId: 'm1', title: '自分用' }),
            todo({ ...ask, id: 'other', assigneeMemberId: 'm2', title: '他の人用' }),
          ],
        }),
      'POST /api/todos/req/complete': () => {
        done = true
        return Response.json({})
      },
      'POST /api/todos/req/undo': () => {
        done = false
        return Response.json({})
      },
    })
    render(<HomeToday />)
    const request = await screen.findByRole('checkbox', { name: /こたろうからのお願い.*依頼品/ })
    expect(screen.getAllByText('毎週')).toHaveLength(5)
    expect(screen.getByText('あと9件')).toBeInTheDocument()
    await user.click(request)
    expect(screen.queryByText(/からのお願い/)).not.toBeInTheDocument()
    await user.click(request)
    await user.click(screen.getByText('ほか 3 件をすべて見る'))
    expect(screen.getAllByText(/からのお願い/)).toHaveLength(1)
    expect(screen.getAllByRole('checkbox')).toHaveLength(9)
    await user.click(screen.getByText('折りたたむ'))
    expect(screen.getAllByRole('checkbox')).toHaveLength(6)
    const requests = vi
      .mocked(fetch)
      .mock.calls.filter(([url]) => String(url).startsWith('/api/todos'))
    expect(requests).toHaveLength(5)
    for (const [, init] of requests)
      expect(new Headers(init?.headers).get('X-Todo-Viewer')).toBe(
        JSON.stringify(['u1', 'm1', 'f1']),
      )
  })
})

it('ホーム復帰時に再取得が終わるまでは前の個人用を出さない', async () => {
  serve({
    'GET /api/todos': () =>
      Response.json({ todos: [todo({ title: '個人用の準備', kind: 'personal' })] }),
  })
  render(<HomeToday />)
  expect(await screen.findByText('個人用の準備')).toBeVisible()
  vi.mocked(fetch).mockImplementation(() => new Promise<Response>(() => {}))
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(screen.queryByText('個人用の準備')).not.toBeInTheDocument()
  vi.unstubAllGlobals()
})

function feedView(member: string) {
  if (!homeMe.member) throw new Error('所属のある利用者が必要です')
  return { ...homeMe, member: { ...homeMe.member, id: member } }
}
function View({ id }: { id: string }) {
  const feed = useHomeFeed(feedView(id), () => {})
  return <ScopedToday feed={feed} />
}

it('少なめの枠外の依頼も、表示中の本人が変われば前の残数や個人用と一緒に失効する', async () => {
  setDisplay('size', 'small')
  serve({
    'GET /api/todos': () =>
      Response.json({
        todos: [
          todo({ id: 'private', title: '秘密の用事', kind: 'personal' }),
          todo({ id: 't2' }),
          todo({ id: 't3' }),
          todo({
            id: 'request',
            kind: 'assigned',
            mine: false,
            ownerMemberId: 'm3',
            assigneeMemberId: 'm1',
            title: '荷物の受取',
          }),
        ],
      }),
  })
  const { rerender } = render(<View id="m1" />)
  expect(await screen.findByText('こたろうからのお願い')).toBeVisible()
  expect(screen.getByText('秘密の用事')).toBeVisible()
  expect(screen.getByText('あと4件')).toBeVisible()
  vi.mocked(fetch).mockImplementation(() => new Promise<Response>(() => {}))
  rerender(<View id="m2" />)
  expect(screen.queryByText(/お願い|秘密の用事|あと4件/)).not.toBeInTheDocument()
  resetDisplay()
  vi.unstubAllGlobals()
})

it.each(['GET', 'POST'])(
  '別の窓でログインが変わり%sで拒否された場合は古い個人用を破棄する',
  async (method) => {
    const user = userEvent.setup()
    let reads = 0
    const reject = () => Response.json({ error: { code: 'scope_changed' } }, { status: 403 })
    serve({
      'GET /api/todos': () =>
        ++reads > (method === 'GET' ? 1 : 2)
          ? reject()
          : Response.json({ todos: [todo({ title: '個人用の予定', kind: 'personal' })] }),
      'POST /api/todos/t/complete': reject,
    })
    render(<HomeToday />)
    await user.click(await screen.findByRole('checkbox', { name: /個人用の予定/ }))
    expect(await screen.findByText(/やることを読み込めません/)).toBeVisible()
    expect(screen.queryByText(/個人用の予定|あと1件/)).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  },
)
