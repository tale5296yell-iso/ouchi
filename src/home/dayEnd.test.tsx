import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { route } from '@/test/route'
import { HomeToday, homeResponse } from './homeFixture'

const day = Date.parse('2026-12-19T00:00:00+09:00') / 1000
const at = (hour: number, minute = 0) => day + hour * 3600 + minute * 60
const event = {
  id: 'e',
  mine: true,
  visibility: 'full',
  title: '練習',
  ownerMemberId: 'm1',
  memberIds: [],
  allDay: false,
  startAt: at(16),
  endAt: at(17),
  location: null,
  memo: null,
  category: null,
}
const car = {
  id: 'c',
  mine: true,
  reservedBy: 'm1',
  label: '車の予約あり',
  startAt: at(15),
  endAt: at(17),
}
const pair = [{ eventIndex: 0, carIndex: 0 }]
const busy = { mine: false, visibility: 'busy', allDay: false, startAt: at(19), endAt: at(20) }

async function show(now: number, schedule: () => Response) {
  vi.useFakeTimers({
    toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  })
  vi.setSystemTime(now * 1000)
  route({
    'GET /api/home/schedule': schedule,
    'GET /api/todos': () => Response.json({ todos: [] }),
    'GET /api/family': () => Response.json({ members: [] }),
    'GET /api/prep/event-items': () => Response.json({ items: [] }),
    'GET /api/kondate/home': () =>
      Response.json({ error: { code: 'kondate_closed' } }, { status: 403 }),
  })
  await act(async () => {
    render(<HomeToday />)
  })
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const timeline = () => screen.queryByRole('region', { name: '今日の時間軸' })
function expectFinished(done: boolean) {
  for (const text of ['今日もおつかれさまでした', '予定はすべて終了しました']) {
    expect(screen.queryByText(text) !== null, text).toBe(done)
  }
}

describe('今日の予定がすべて終わったとき（日本時間）', () => {
  it('終了した組のグラフを消し、18時ちょうどにねぎらいを出して一覧を残す', async () => {
    await show(at(17, 59), () =>
      homeResponse([event, { ...busy, startAt: at(9), endAt: at(10) }], [car], pair),
    )
    expect(timeline()).toBeNull()
    expectFinished(false)
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expectFinished(true)
    expect(screen.getByText('練習')).toBeInTheDocument()
    expect(screen.getByText('予定あり')).toBeInTheDocument()
  })

  it.each([
    ['車を延長したら返却', at(17), at(19)],
    ['早く返却したら予定の終了', at(19), at(17)],
  ] as const)('%sまで待つ', async (_, endAt, carEnd) => {
    await show(at(18, 59), () =>
      homeResponse([{ ...event, endAt }], [{ ...car, endAt: carEnd }], pair),
    )
    expect(timeline()).toBeInTheDocument()
    expectFinished(false)
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(timeline()).toBeNull()
    expectFinished(true)
  })

  it.each([
    ['時間帯だけの予定', [busy], []],
    [
      '終日の予定',
      [{ ...event, id: 'all', title: '休日', allDay: true, startAt: day, endAt: at(24) }],
      [],
    ],
    ['単独の車の予約', [], [{ ...car, id: 'next', startAt: at(23), endAt: at(25) }]],
  ] as const)('組の後に%sが残っていたら終了扱いにしない', async (_, events, cars) => {
    await show(at(18), () => homeResponse([event, ...events], [car, ...cars], pair))
    expect(screen.getByText('練習')).toBeInTheDocument()
    expect(timeline()).toBeNull()
    expectFinished(false)
  })

  it('翌日0時からの予定や車は数えず、今日の時間帯だけの予定も終了判定に含める', async () => {
    const tomorrow = { startAt: at(24), endAt: at(25) }
    await show(at(20), () =>
      homeResponse([busy, { ...event, ...tomorrow }], [{ ...car, ...tomorrow }]),
    )
    expect(screen.getByText('予定あり')).toBeInTheDocument()
    expect(screen.queryByText('練習')).toBeNull()
    expectFinished(true)
  })

  it('今日の予定がなく車だけが終了していれば予定なしと伝える', async () => {
    await show(at(18), () => homeResponse([], [car]))
    expect(screen.getByText('今日の予定はありません。')).toBeInTheDocument()
    expectFinished(false)
  })

  it('通信が切れたら直前の終了表示を残さない', async () => {
    await show(at(18), () => homeResponse([event]))
    expectFinished(true)
    fireEvent(window, new Event('offline'))
    expect(screen.getByText('今日の予定を読み込めませんでした。')).toBeInTheDocument()
    expectFinished(false)
  })
})
