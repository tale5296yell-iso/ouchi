import '@testing-library/jest-dom/vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { route } from '@/test/route'
import { startOfDay } from './date'
import { SchedulePage } from './SchedulePage'

/* 予定のタブ：月間の表示と選んだ日の一覧（src/schedule/SchedulePage.tsx） */

const TODAY = { y: 2026, m: 12, d: 19 }
const S = startOfDay(TODAY)
const MEMBERS = [
  { id: 'm1', displayName: 'いそ', color: '#3a7bd5', shortLabel: 'い' },
  { id: 'm2', displayName: 'はな', color: '#e0607e', shortLabel: 'は' },
  { id: 'm3', displayName: 'こたろう', color: '#e9a03b', shortLabel: 'こ' },
]
const full = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  mine: false,
  visibility: 'full',
  title: 'スイミング',
  location: 'プール',
  memo: null,
  category: null,
  allDay: false,
  startAt: S + 14 * 3600,
  endAt: S + 15 * 3600,
  ownerMemberId: 'm2',
  memberIds: ['m3'],
  ...over,
})

function serve(events: unknown[] | (() => Response)) {
  return route({
    'GET /api/events': () => (typeof events === 'function' ? events() : Response.json({ events })),
    'GET /api/family': () => Response.json({ members: MEMBERS }),
    'GET /api/car': () => Response.json({ reservations: [] }),
  })
}

describe('予定のタブ', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('選んだ日の予定を、件名・時間・対象の家族で並べる', async () => {
    const calls = serve([full()])
    render(<SchedulePage userId="u1" today={TODAY} />)
    expect(screen.getByRole('heading', { name: '2026年12月' })).toBeInTheDocument()
    expect(await screen.findByText('スイミング')).toBeInTheDocument()
    expect(screen.getByText('14:00 – 15:00 ・ プール')).toBeInTheDocument()
    expect(screen.getByText('こたろう')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '12月19日（土）、今日、予定1件' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(calls.find((c) => c.key.startsWith('GET /api/events'))?.key).toBe(
      `GET /api/events?from=${startOfDay({ y: 2026, m: 12, d: 1 })}&to=${startOfDay({ y: 2027, m: 1, d: 1 })}`,
    )
  })

  it('時間帯のみの予定は「予定あり」と時間だけ。だれの予定かも出さない', async () => {
    serve([
      {
        id: 'b1',
        mine: false,
        visibility: 'busy',
        allDay: false,
        startAt: S + 9 * 3600,
        endAt: S + 10 * 3600,
      },
    ])
    render(<SchedulePage userId="u1" today={TODAY} />)
    const row = (await screen.findByText('予定あり')).closest('div')?.parentElement as HTMLElement
    expect(within(row).getByText('9:00 – 10:00')).toBeInTheDocument()
    for (const m of MEMBERS) expect(screen.queryByText(m.displayName)).not.toBeInTheDocument()
  })

  it('自分の非公開・時間帯のみの予定には、家族にどう見えるかを添える', async () => {
    serve([
      full({
        id: 'p',
        mine: true,
        visibility: 'private',
        title: '自分用',
        ownerMemberId: 'm1',
        memberIds: [],
      }),
      full({
        id: 'q',
        mine: true,
        visibility: 'busy',
        title: '歯医者',
        ownerMemberId: 'm1',
        memberIds: [],
      }),
    ])
    render(<SchedulePage userId="u1" today={TODAY} />)
    expect(await screen.findByText('自分だけ')).toBeInTheDocument()
    expect(screen.getByText('家族には時間だけ')).toBeInTheDocument()
  })

  it('別の日を選ぶと、その日の一覧になる。空の日は「予定はありません」', async () => {
    const user = userEvent.setup()
    serve([full()])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('スイミング')
    await user.click(screen.getByRole('button', { name: '12月20日（日）' }))
    expect(screen.getByRole('heading', { name: '12月20日（日）' })).toBeInTheDocument()
    expect(screen.getByText('この日の予定はありません。')).toBeInTheDocument()
    expect(screen.queryByText('スイミング')).not.toBeInTheDocument()
  })

  it('次の月に進むと、その月を読み直し、1日を選ぶ', async () => {
    const user = userEvent.setup()
    const calls = serve([])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('この日の予定はありません。')
    await user.click(screen.getByRole('button', { name: '次の月' }))
    expect(screen.getByRole('heading', { name: '2027年1月' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '1月1日（金）' })).toBeInTheDocument()
    await screen.findByText('この日の予定はありません。')
    expect(calls.filter((c) => c.key.startsWith('GET /api/events'))).toHaveLength(2)
  })

  it('長い件名も行に収め、全文は読み上げられる', async () => {
    const title = '運動会'.repeat(13) + '🏃'
    serve([full({ title })])
    render(<SchedulePage userId="u1" today={TODAY} />)
    expect(await screen.findByText(title)).toHaveClass('line-clamp-2')
  })

  it('読み込めなければ知らせ、もう一度で読み直す', async () => {
    const user = userEvent.setup()
    let fail = true
    serve(() =>
      fail
        ? Response.json({ error: { message: 'サーバーでエラーが起きました' } }, { status: 500 })
        : Response.json({ events: [] }),
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('予定を読み込めませんでした')
    fail = false
    await user.click(screen.getByRole('button', { name: 'もう一度' }))
    expect(await screen.findByText('この日の予定はありません。')).toBeInTheDocument()
  })
})

describe('週・リストの表示（3-5）', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('週：選んだ日の週（日曜〜土曜）の7日を、予定の無い日も並べて出す', async () => {
    const user = userEvent.setup()
    const calls = serve([full()])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('スイミング')
    await user.click(screen.getByRole('button', { name: '週' }))
    // 12/19（土）の週は 12/13（日）〜12/19（土）
    expect(await screen.findByRole('heading', { name: '12月13日〜19日' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '12月13日（日）' })).toHaveTextContent('予定なし')
    expect(screen.getByRole('region', { name: '12月19日（土）' })).toHaveTextContent('スイミング')
    const from = startOfDay({ y: 2026, m: 12, d: 13 })
    expect(calls.some((c) => c.key === `GET /api/events?from=${from}&to=${from + 7 * 86400}`)).toBe(
      true,
    )
    // 次の週へ（月をまたぐ）
    await user.click(screen.getByRole('button', { name: '次の週' }))
    expect(await screen.findByRole('heading', { name: '12月20日〜26日' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '次の週' }))
    expect(await screen.findByRole('heading', { name: '12月27日〜1月2日' })).toBeInTheDocument()
  })

  it('リスト：選んだ日から30日間の、予定のある日だけを日付ごとに出す', async () => {
    const user = userEvent.setup()
    serve([
      full(),
      full({
        id: 'e2',
        title: '参観日',
        startAt: S + 5 * 86400 + 10 * 3600,
        endAt: S + 5 * 86400 + 11 * 3600,
      }),
    ])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('スイミング')
    await user.click(screen.getByRole('button', { name: 'リスト' }))
    expect(
      await screen.findByRole('heading', { name: '12月19日（土）から30日間' }),
    ).toBeInTheDocument()
    const days = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))
    expect(days).toContain('12月19日（土）')
    expect(days).toContain('12月24日（木）')
    expect(days).not.toContain('12月20日（日）')
  })

  it('期間に予定が無ければその旨。予定を押すと月と同じく開く', async () => {
    const user = userEvent.setup()
    serve([])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await screen.findByText('この日の予定はありません。')
    await user.click(screen.getByRole('button', { name: 'リスト' }))
    expect(await screen.findByText('この期間の予定はありません。')).toBeInTheDocument()
  })
})
