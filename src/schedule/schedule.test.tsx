import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Layout } from '@/app/Layout'
import { tabFromPath } from '@/app/tabs'
import { route } from '@/test/route'
import { loadMonth } from './cache'
import { calendarResponse } from './calendarFixture'
import { DAY, monthGrid, startOfDay } from './date'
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
    'GET /api/events': () => (typeof events === 'function' ? events() : calendarResponse(events)),
    'GET /api/family': () => Response.json({ members: MEMBERS }),
  })
}

describe('予定のタブ', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('見出しの横で表示を切り替え、詳細では隠し、戻ったときも選択を保つ', async () => {
    const user = userEvent.setup()
    serve([full()])
    render(
      <Layout tab={tabFromPath('/schedule')} onNavigate={vi.fn()}>
        <SchedulePage userId="u1" today={TODAY} />
      </Layout>,
    )
    const header = within(screen.getByRole('banner'))
    expect(header.getByRole('heading', { name: '予定', level: 1 })).toBeInTheDocument()
    expect(header.getByRole('button', { name: '月', pressed: true })).toBeInTheDocument()
    await user.click(header.getByRole('button', { name: 'リスト' }))
    await user.click(await screen.findByText('スイミング'))
    expect(header.queryByRole('group', { name: '表示の形' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    expect(header.getByRole('button', { name: 'リスト', pressed: true })).toBeInTheDocument()
  })

  it('選んだ日の予定を、件名・時間・対象の家族で並べる', async () => {
    const calls = serve([full()])
    render(<SchedulePage userId="u1" today={TODAY} />)
    expect(screen.getByRole('heading', { name: '2026年12月' })).toBeInTheDocument()
    expect(await screen.findByText('スイミング')).toBeInTheDocument()
    expect(screen.getByText('14:00 – 15:00')).toBeInTheDocument()
    expect(screen.getByText('プール')).toBeInTheDocument()
    expect(screen.getByText('こたろう')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '12月19日（土）、今日、予定1件' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(calls.find((c) => c.key.startsWith('GET /api/events'))?.key).toBe(
      `GET /api/events?from=${startOfDay({ y: 2026, m: 12, d: 1 })}&to=${startOfDay({ y: 2027, m: 1, d: 1 })}&calendar=1`,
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
    const title = `${'運動会'.repeat(13)}🏃`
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
        : calendarResponse([]),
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
    expect(
      calls.some(
        (c) => c.key === `GET /api/events?from=${from - 60}&to=${from + 7 * 86400}&calendar=1`,
      ),
    ).toBe(true)
    // 次の週へ（月をまたぐ）
    await user.click(screen.getByRole('button', { name: '次の週' }))
    expect(await screen.findByRole('heading', { name: '12月20日〜26日' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '次の週' }))
    expect(await screen.findByRole('heading', { name: '12月27日〜1月2日' })).toBeInTheDocument()
  })

  it('週を移動して読み込みに失敗しても直前の週に戻れる', async () => {
    const user = userEvent.setup()
    let fail = false
    serve(() =>
      fail
        ? Response.json({ error: { message: '取得失敗' } }, { status: 500 })
        : calendarResponse([full()]),
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(screen.getByRole('button', { name: '週' }))
    const next = await screen.findByRole('button', { name: '次の週' })
    fail = true
    await user.click(next)
    expect(await screen.findByText(/取得失敗/)).toBeVisible()
    fail = false
    await user.click(screen.getByRole('button', { name: '前の週' }))
    expect(await screen.findByText('スイミング')).toBeVisible()
  })

  it('週の日別画面で新しい予定の入力をやめると元の日に戻る', async () => {
    const user = userEvent.setup()
    serve([full()])
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(screen.getByRole('button', { name: '週' }))
    await user.click(await screen.findByRole('button', { name: /^12月19日（土）、/ }))
    await user.click(await screen.findByRole('button', { name: '12月19日（土）に予定を追加' }))
    await user.click(await screen.findByRole('button', { name: 'やめる' }))
    expect(within(screen.getByRole('dialog')).getByText('スイミング')).toBeVisible()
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

describe('予定と車のタイムライン', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it.each([
    { mode: '月', ...monthGrid(TODAY.y, TODAY.m) },
    { mode: '週', from: S - 6 * DAY, to: S + DAY },
    { mode: 'リスト', from: S, to: S + 30 * DAY },
  ])(
    '$mode：家族が内容まで共有した予定と車を1枚にまとめ、車の時刻から詳細を開ける',
    async ({ mode, from, to }) => {
      const user = userEvent.setup()
      const car = {
        id: 'c1',
        mine: false,
        reservedBy: 'm2',
        label: '車の予約あり',
        startAt: S + 13.5 * 3600,
        endAt: S + 15.5 * 3600,
      }
      const calls = serve(() => calendarResponse([full()], [car], [{ eventIndex: 0, carIndex: 0 }]))
      render(<SchedulePage userId="u1" today={TODAY} />)
      await screen.findByText('スイミング')
      if (mode !== '月') await user.click(screen.getByRole('button', { name: mode }))
      if (mode === '週')
        await user.click(await screen.findByRole('button', { name: /^12月19日（土）、/ }))
      const day =
        mode === '週'
          ? await screen.findByRole('dialog')
          : await screen.findByRole('region', { name: '12月19日（土）' })
      const row = await within(day).findByRole('listitem')
      expect(row).toHaveTextContent('スイミング')
      expect(row).toHaveTextContent(mode === '週' ? '13:30 〜 15:30' : '13:30 – 15:30')
      expect(calls.some((c) => /^GET \/api\/car(?:\?|$)/.test(c.key))).toBe(false)
      await user.click(within(row).getByText('13:30'))
      expect(await screen.findByRole('heading', { name: 'スイミング' })).toBeVisible()
      expect(screen.getByText('13:30 – 15:30（予約者 はな）')).toBeVisible()
      expect(screen.queryByLabelText('件名')).not.toBeInTheDocument()

      // 応答の組や他人の詳細が、月・週・リストのどの控えにも残らない。
      const saved = loadMonth('u1', from, to)
      expect(saved?.events[0]).toMatchObject({ visibility: 'busy', startAt: S + 14 * 3600 })
      expect(JSON.stringify(localStorage)).not.toMatch(
        /pairs|eventIndex|carIndex|スイミング|プール/,
      )
    },
  )

  it('月・週・リストで終日、車、予定の順。週では日別シートを開き直せる', async () => {
    const user = userEvent.setup()
    const car = {
      id: 'c',
      reservedBy: 'm1',
      mine: true,
      label: '車の予約あり',
      startAt: S + 13.5 * 3600,
      endAt: S + 15.5 * 3600,
    }
    route({
      'GET /api/events': () =>
        calendarResponse(
          [full(), full({ id: 'a', allDay: true, title: '記念日', startAt: S, endAt: S + 86400 })],
          [car, { ...car, id: 'c2', startAt: S - 3600, endAt: S }],
        ),
      'GET /api/family': () => Response.json({ members: MEMBERS }),
    })
    render(<SchedulePage userId="u1" today={TODAY} />)
    for (const mode of ['月', '週', 'リスト']) {
      await user.click(screen.getByRole('button', { name: mode }))
      if (mode === '週')
        await user.click(await screen.findByRole('button', { name: /^12月19日（土）、/ }))
      const day =
        mode === '週'
          ? await screen.findByRole('dialog')
          : await screen.findByRole('region', { name: '12月19日（土）' })
      const entries = await within(day).findAllByRole('listitem')
      expect(entries).toHaveLength(3)
      expect(entries[0]).toHaveTextContent('記念日')
      expect(entries[1]).toHaveTextContent('車の予約')
      expect(entries[2]).toHaveTextContent('スイミング')
      if (mode === '週') {
        await user.click(within(day).getByRole('button', { name: '閉じる' }))
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      }
    }
    await user.click(screen.getByRole('button', { name: '週' }))
    await user.click(await screen.findByRole('button', { name: /^12月19日（土）、/ }))
    await screen.findByText('15:30〜24:00')
    fireEvent(window, new Event('offline'))
    expect(screen.queryByText('15:30〜24:00')).toBeNull()
    expect(screen.getByText(/車の空きは確認できません/)).toBeVisible()
    fireEvent(window, new Event('online'))
    await screen.findByText('15:30〜24:00')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(
      await screen.findByRole('button', { name: /^12月18日（金）、予定0件、車の予約あり/ }),
    )
    const other = await screen.findByRole('dialog', { name: '12月18日（金）' })
    expect(other).toHaveTextContent('車の予約')
    expect(other).toHaveTextContent('24:00')
    expect(other).not.toHaveTextContent('予定なし')
  })
})

describe('車の対応の再確認', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('ほかの家族でログインし直した場合、一覧を採用せず本人情報を確かめ直す', async () => {
    const mismatch = vi.fn()
    serve([full()])
    render(
      <SchedulePage
        userId="u1"
        memberId="m1"
        familyId="other"
        today={TODAY}
        onMismatch={mismatch}
      />,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('ログイン状態')
    expect(mismatch).toHaveBeenCalledOnce()
    expect(screen.queryByText('スイミング')).toBeNull()
    const { from, to } = monthGrid(TODAY.y, TODAY.m)
    expect(loadMonth('u1', from, to)).toBeNull()
  })

  it('詳細を開いたまま共有が縮小されたら、復帰時に予定も対応も隠す', async () => {
    const user = userEvent.setup()
    const car = {
      id: 'c1',
      mine: false,
      label: '車の予約あり',
      reservedBy: 'm2',
      startAt: S + 13.5 * 3600,
      endAt: S + 15.5 * 3600,
    }
    let shared = true
    serve(() =>
      shared
        ? calendarResponse([full()], [car], [{ eventIndex: 0, carIndex: 0 }])
        : calendarResponse([], [car]),
    )
    render(<SchedulePage userId="u1" today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: /スイミング/ }))
    expect(await screen.findByText(/予約者 はな/)).toBeVisible()
    shared = false
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByRole('status')).toHaveTextContent('詳細を確認できません')
    expect(screen.queryByText('スイミング')).toBeNull()
    expect(screen.queryByText(/予約者 はな/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    expect(screen.getByRole('heading', { name: '車の予約' })).toBeVisible()
    expect(screen.queryByText('スイミング')).toBeNull()
  })
})

const target = { eventId: 'e1', startAt: S + 14 * 3600, token: 'v1' }
const events = [{ ...target, title: 'スイミング', allDay: false, ambiguous: false }]
describe('週間予定の持ち物', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('共有予定を開いた時だけ準備を読み、同日でも非公開の予定には入口を付けない', async () => {
    const user = userEvent.setup()
    const calls = route({
      'GET /api/events': () =>
        calendarResponse([
          full(),
          full({ id: 'e2', title: '個人の予定', visibility: 'private', mine: true }),
          { id: 'e3', visibility: 'busy', startAt: S, endAt: S + 3600, mine: false, allDay: false },
        ]),
      'GET /api/family': () => Response.json({ members: MEMBERS }),
      'GET /api/prep/event-items': () => Response.json({ events, items: [] }),
      'POST /api/prep/event-items': (init) => {
        expect(new Headers(init?.headers).get('X-Prep-Family')).toBe('f1')
        return Response.json({
          events,
          items: [
            {
              ...target,
              id: 'p1',
              date: '2026-12-19',
              title: '水筒',
              memberId: null,
              kind: 'item',
              checked: false,
            },
          ],
        })
      },
    })
    render(<SchedulePage userId="u1" memberId="m1" familyId="f1" today={TODAY} canEditPrep />)
    await user.click(screen.getByRole('button', { name: '週' }))
    await user.click(await screen.findByRole('button', { name: /^12月19日（土）、/ }))
    const sheet = within(await screen.findByRole('dialog'))
    const toggles = sheet.getAllByRole('button', { name: /持ち物を準備/ })
    expect(toggles).toHaveLength(1)
    expect(calls.some((c) => c.key.includes('/prep/'))).toBe(false)
    await user.click(toggles[0])
    await user.click(await sheet.findByRole('button', { name: /水筒/ }))
    await user.click(sheet.getByRole('button', { name: '1点をこの予定に追加' }))
    expect(await sheet.findByRole('checkbox', { name: '水筒' })).not.toBeChecked()
    expect(calls.filter((c) => c.key.startsWith('POST'))).toEqual([
      {
        key: 'POST /api/prep/event-items',
        body: { date: '2026-12-19', titles: ['水筒'], target },
      },
    ])
  })
})

describe('週表示で予定と買い物をつなぐ', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })
  const viewer = { userId: 'u1', memberId: 'm1', familyId: 'f1' }
  const at = S + 14 * 3600
  const link = {
    eventId: 'e1',
    startAt: at,
    itemId: 's-egg',
    name: 'たまご',
    checked: false,
    token: 'visible-v1',
  }
  function serveShopping(handlers: Parameters<typeof route>[0] = {}) {
    return route({
      'GET /api/events': () =>
        Response.json({
          viewer,
          events: [full(), full({ id: 'e2', title: '家族旅行' })],
          reservations: [],
          pairs: [],
          shoppingTokens: [
            { eventId: 'e1', token: 'visible-v1' },
            { eventId: 'e2', token: 'visible-v2' },
          ],
        }),
      'GET /api/family': () => Response.json({ members: MEMBERS }),
      'GET /api/prep/event-items': () => Response.json({ events, items: [] }),
      ...handlers,
    })
  }
  it('同じ品は1日1品。登録済みの品と購入済みの品を区別し、解除後は再取得する', async () => {
    let removed = false
    const calls = serveShopping({
      'GET /api/kondate/event-shopping': () =>
        Response.json({
          viewer,
          choices: [],
          links: [
            ...(removed ? [] : [link]),
            { ...link, eventId: 'e2', token: 'visible-v2' },
            { ...link, itemId: 's-orange', name: 'オレンジ', checked: true },
            { ...link, itemId: 's-old', name: '別の版', token: 'stale' },
            { ...link, itemId: 's-next', name: '別の回', startAt: at + DAY },
          ],
        }),
      'POST /api/kondate/event-shopping': () => {
        removed = true
        return Response.json({ ok: true })
      },
    })
    const user = userEvent.setup()
    render(<SchedulePage {...viewer} today={TODAY} canEditPrep />)
    await user.click(screen.getByRole('button', { name: '週' }))
    await user.click(await screen.findByRole('button', { name: '12月19日（土）、未購入 1品' }))
    const sheet = within(screen.getByRole('dialog'))
    expect(sheet.queryByText(/別の版|別の回/)).toBeNull()
    await user.click(sheet.getByRole('button', { name: /準備.*スイミング/ }))
    expect(sheet.getByText('あと1品')).toBeVisible()
    expect(sheet.getByText('オレンジ')).toBeVisible()
    await user.click(sheet.getByRole('button', { name: 'たまごを予定から外す' }))
    expect(await sheet.findByText('すべて購入済み')).toBeVisible()
    expect(calls.filter((r) => r.key.startsWith('POST'))).toEqual([
      {
        key: 'POST /api/kondate/event-shopping',
        body: {
          memberId: 'm1',
          familyId: 'f1',
          eventId: 'e1',
          startAt: at,
          token: link.token,
          action: 'unlink',
          name: link.name,
          itemId: link.itemId,
        },
      },
    ])
    expect(JSON.stringify(localStorage)).not.toMatch(/visible-v1|たまご|オレンジ/)
  })
  it('他の端末と更新が重なっても、再読み込み後に保存できなかったことが分かる', async () => {
    serveShopping({
      'GET /api/kondate/event-shopping': () =>
        Response.json({ viewer, choices: [], links: [link] }),
      'POST /api/kondate/event-shopping': () =>
        Response.json({ error: { code: 'conflict', message: '変更あり' } }, { status: 409 }),
    })
    const user = userEvent.setup()
    render(<SchedulePage {...viewer} today={TODAY} canEditPrep />)
    await user.click(screen.getByRole('button', { name: '週' }))
    await user.click(await screen.findByRole('button', { name: '12月19日（土）、未購入 1品' }))
    const sheet = within(screen.getByRole('dialog'))
    await user.click(sheet.getByRole('button', { name: /準備.*スイミング/ }))
    await user.click(sheet.getByRole('button', { name: 'たまごを予定から外す' }))
    expect(await sheet.findByText(/最新の内容をご確認ください/)).toBeVisible()
  })
  it('買い物の所属が変わった場合は表示せず確認をやり直す', async () => {
    const mismatch = vi.fn()
    serveShopping({
      'GET /api/kondate/event-shopping': () =>
        Response.json({ viewer: { ...viewer, familyId: 'f2' }, choices: [], links: [link] }),
    })
    render(<SchedulePage {...viewer} today={TODAY} canEditPrep onMismatch={mismatch} />)
    await userEvent.setup().click(screen.getByRole('button', { name: '週' }))
    await waitFor(() => expect(mismatch).toHaveBeenCalled())
    expect(screen.queryByText(/未購入|たまご/)).toBeNull()
  })
  it('子どもは予定と持ち物だけを読み、買い物の関連を取得しない', async () => {
    const calls = serveShopping()
    render(<SchedulePage {...viewer} today={TODAY} canEditPrep={false} />)
    await userEvent.setup().click(screen.getByRole('button', { name: '週' }))
    await screen.findByText('家族の予定')
    expect(calls.some((c) => /event-shopping|preparation=1/.test(c.key))).toBe(false)
  })
})
