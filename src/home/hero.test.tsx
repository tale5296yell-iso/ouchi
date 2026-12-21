import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'

import { DAY, dateInput, startOfDay } from '@/schedule/date'
import { route } from '@/test/route'
import { type HeroCar, type HeroInput, pickHero } from './heroPick'
import { HomeHero, homeResponse } from './homeFixture'

/* ホームの上部（U2-1。docs/plans/home-u2.md の 4章） */

afterEach(() => vi.unstubAllGlobals())

const NOW = 1_800_000_000
const car = (o: Partial<HeroCar> & { startAt: number; endAt: number }): HeroCar => ({
  id: 'c',
  mine: false,
  reservedBy: 'm2',
  ...o,
})
const base = (o: Partial<HeroInput>): HeroInput => ({
  now: NOW,
  car: { kind: 'ok', list: [] },
  conflicts: 0,
  allergy: false,
  nameOf: (id) => (id === 'm2' ? 'ママ' : id === 'm1' ? 'パパ' : ''),
  ...o,
})
const text = (h: ReturnType<typeof pickHero>) =>
  [...h.lines, h.lead, h.big, h.after].filter(Boolean).join(' ')

describe('主役の選び方（pickHero）', () => {
  it('3：60分以内の予約は、予約者を区別して「あと○分」', () => {
    const r = car({ startAt: NOW + 20 * 60, endAt: NOW + 140 * 60 })
    expect(text(pickHero(base({ car: { kind: 'ok', list: [r] } })))).toBe('車の予約まで あと 20 分')
    expect(pickHero(base({ car: { kind: 'ok', list: [r] } })).by).toBe('ママ')
    expect(pickHero(base({ car: { kind: 'ok', list: [{ ...r, mine: true }] } })).by).toBe('自分')
    // ちょうど60分前は 3、それより前は 6（補足に次の予約）
    const at60 = car({ startAt: NOW + 3600, endAt: NOW + 7200 })
    expect(pickHero(base({ car: { kind: 'ok', list: [at60] } })).kind).toBe('3')
    const later = car({ startAt: NOW + 3601, endAt: NOW + 7200 })
    const h = pickHero(base({ car: { kind: 'ok', list: [later] } }))
    expect(h).toMatchObject({ kind: '6', lines: ['空いています'] })
    expect(h.support?.label).toBe('次の車の予約')
  })

  it('開始時刻に「利用中」に切り替え、終了時刻には家の絵に車を戻す', () => {
    const reservation = car({ startAt: NOW, endAt: NOW + 3600 })
    const show = (now: number) => pickHero(base({ now, car: { kind: 'ok', list: [reservation] } }))
    expect(show(NOW - 1)).toMatchObject({ kind: '3', away: false })
    expect(show(NOW)).toMatchObject({ lines: ['利用中'], away: true })
    expect(show(reservation.endAt - 1)).toMatchObject({ lines: ['利用中'], away: true })
    expect(show(reservation.endAt)).toMatchObject({ kind: '6', away: false })
  })

  it('2：予約時間内は「利用中」と終了時刻。続く予約は開始時刻を示し、空きと読ませない', () => {
    const now = car({ startAt: NOW - 600, endAt: NOW + 3600 })
    const following = car({
      id: 'c2',
      mine: true,
      reservedBy: 'm1',
      startAt: NOW + 3600,
      endAt: NOW + 7200,
    })
    const h = pickHero(base({ car: { kind: 'ok', list: [now, following] } }))
    expect(h.kind).toBe('2')
    expect(h.lines).toEqual(['利用中'])
    expect(h.after).toBe('まで')
    expect(h.by).toBe('ママ')
    expect(h.support?.label).toBe('次の予約')
    expect(h.support?.value).toMatch(/から$/)
    expect(h.support?.by).toBe('自分')
    expect(h.away).toBe(true)
    const alone = pickHero(base({ car: { kind: 'ok', list: [now] } }))
    expect(alone.support).toEqual({ label: 'この予約のあと', value: '今日は次の予約なし' })
    // 深夜0時をまたいで続く予約（今日 22:00–明日 0:00、明日 0:00–1:00）
    const day0 = Math.floor((NOW + 9 * 3600) / 86400) * 86400 - 9 * 3600
    const late = car({ startAt: day0 + 22 * 3600, endAt: day0 + 24 * 3600 })
    const after0 = car({
      id: 'c3',
      reservedBy: 'm1',
      startAt: day0 + 24 * 3600,
      endAt: day0 + 25 * 3600,
    })
    const night = pickHero({
      ...base({ car: { kind: 'ok', list: [late, after0] } }),
      now: day0 + 23 * 3600,
    })
    expect(night).toMatchObject({ day: '明日', big: '0:00', after: 'まで' })
    expect(night.support).toEqual({
      label: '次の予約',
      value: '明日 0:00から',
      by: 'パパ',
      target: { kind: 'car', id: 'c3' },
    })
  })

  it('終日の車の予約は翌日末と複数日を区別し、明後日以降の空きは断定しない', () => {
    const startAt = startOfDay({ y: 2026, m: 12, d: 31 })
    const show = (now: number, endAt: number) =>
      pickHero(base({ now, car: { kind: 'ok', list: [car({ startAt, endAt })] } }))
    expect(show(startAt - 600, startAt + DAY).support).toMatchObject({
      value: '明日 0:00 – 24:00',
      by: 'ママ',
    })
    expect(show(startAt - 600, startAt + 2 * DAY).support).toMatchObject({
      value: '12/31 0:00 – 1/1 24:00',
      by: 'ママ',
    })
    const current = show(startAt, startAt + 2 * DAY)
    expect(current).toMatchObject({ day: '1/2', big: '0:00', after: 'まで' })
    expect(current.support).toBeUndefined()
    expect(show(startAt + DAY, startAt + 2 * DAY)).toMatchObject({ day: '明日', big: '0:00' })
  })

  it('1a・1b の警告は、予約より優先する', () => {
    const soon = car({ startAt: NOW + 600, endAt: NOW + 3600 })
    expect(pickHero(base({ conflicts: 2, car: { kind: 'ok', list: [soon] } }))).toMatchObject({
      kind: '1a',
      big: '2',
      tone: 'warn',
    })
    expect(pickHero(base({ allergy: true, car: { kind: 'ok', list: [soon] } })).kind).toBe('1b')
  })

  it('取得中・失敗では「空いています」「予約はありません」と言わない。控えの今の予約だけは出す', () => {
    const checking = pickHero(base({ car: { kind: 'checking', current: undefined } }))
    expect(checking.lines.join('')).toBe('車の状況を確かめています')
    const error = pickHero(
      base({ car: { kind: 'error', current: undefined, lastAt: NOW * 1000 - 60_000 } }),
    )
    expect(error.lines.join('')).toBe('車の状況を確かめられません')
    expect(error.note?.join('')).toMatch(/^最後の確認/)
    const cur = car({ startAt: NOW - 60, endAt: NOW + 600 })
    const fromCache = pickHero(base({ car: { kind: 'error', current: cur, lastAt: NOW * 1000 } }))
    expect(fromCache.kind).toBe('2')
    expect(fromCache.support).toBeUndefined()
    for (const h of [checking, error, fromCache]) {
      expect(h.lines.join('')).not.toMatch(/空いて|予約はありません/)
    }
  })

  it('送迎・出発・返却の言葉を使わない', () => {
    const lists = [
      [car({ startAt: NOW + 600, endAt: NOW + 3600 })],
      [car({ startAt: NOW - 600, endAt: NOW + 3600 })],
      [],
    ]
    for (const list of lists) {
      const h = pickHero(base({ car: { kind: 'ok', list } }))
      expect(JSON.stringify(h)).not.toMatch(/送迎|出発|返却/)
    }
  })

  it('主役の文の1行は6文字以内（幅320px・文字1.3倍でも行の途中で折れない。デザインレビュー）', () => {
    const r = car({ startAt: NOW + 600, endAt: NOW + 3600 })
    const inputs: HeroInput[] = [
      base({ conflicts: 2 }),
      base({ allergy: true }),
      base({ car: { kind: 'ok', list: [car({ startAt: NOW - 600, endAt: NOW + 3600 })] } }),
      base({ car: { kind: 'ok', list: [r] } }),
      base({ car: { kind: 'ok', list: [car({ startAt: NOW + 7200, endAt: NOW + 9000 })] } }),
      base({}),
      base({ now: NOW + 3 * 3600 }),
      base({ car: { kind: 'checking', current: undefined } }),
      base({ car: { kind: 'error', current: undefined, lastAt: NOW * 1000 } }),
    ]
    for (const i of inputs) {
      for (const l of pickHero(i).lines) expect([...l].length).toBeLessThanOrEqual(6)
    }
  })
})

describe('ホームの上部（HomeHero）', () => {
  const serve = (reservations: unknown[]) =>
    route({
      'GET /api/family': () => Response.json({ members: [{ id: 'm2', displayName: 'はな' }] }),
      'GET /api/weather': () => Response.json({ current: null }),
      'GET /api/home/schedule': () => homeResponse([], reservations),
      'GET /api/car/conflicts': () => Response.json({ conflicts: [] }),
      'GET /api/kondate/home': () =>
        Response.json({ error: { code: 'kondate_closed', message: 'x' } }, { status: 403 }),
    })

  it('今日の日付を見出しにし、利用中は away の絵と予約者を表示する', async () => {
    const t = Math.floor(Date.now() / 1000)
    serve([
      {
        id: 'c1',
        mine: false,
        label: '車の予約あり',
        reservedBy: 'm2',
        startAt: t - 600,
        endAt: t + 3600,
      },
    ])
    render(<HomeHero />)
    expect(screen.getByRole('heading', { level: 1, name: /^ホーム/ })).toBeInTheDocument()
    expect(await screen.findByText('はな')).toBeVisible()
    expect(screen.getByText('利用中')).toBeVisible()
    expect(screen.getByRole('img', { name: '家の絵（車を利用中）' })).toHaveAttribute(
      'src',
      expect.stringMatching(/^\/api\/assets\/home-image\?state=away&scene=(day|sunset|night)$/),
    )
  })

  it('予約が無ければ home の絵と「今日は車の予約はありません」。画像が読めなければ従来の絵、さらに失敗すると空だけ残す', async () => {
    serve([])
    const { container } = render(<HomeHero />)
    expect(await screen.findByText('ありません')).toBeInTheDocument()
    const img = screen.getByRole('img', { name: '家と車の絵' })
    fireEvent.error(img)
    const legacy = screen.getByRole('img', { name: '家と車の絵' })
    expect(legacy).toHaveAttribute('src', '/api/assets/home-image?state=home')
    fireEvent.error(legacy)
    expect(screen.queryByRole('img', { name: '家と車の絵' })).not.toBeInTheDocument()
    expect(container.querySelector('.hero-landscape')).toBeInTheDocument()
  })

  it('期間を指定せずホーム専用の一覧を一度だけ読む', async () => {
    const calls = serve([])
    render(<HomeHero />)
    await screen.findByText('ありません')
    expect(calls.filter((c) => c.key === 'GET /api/home/schedule')).toHaveLength(1)
    expect(calls.some((c) => /api\/(events|car)\?/.test(c.key))).toBe(false)
  })
})

describe('20時以降の持ち物の優先順', () => {
  const now = Date.parse('2026-12-19T20:00:00+09:00') / 1000
  const event = { id: 'e', title: '夕食', startAt: now + 1200, endAt: now + 2400, allDay: false }
  const night = base({ now, events: [event], prepRemaining: 0 })
  it('予定より優先。未登録や読み込み失敗、昼間には出さない', () => {
    expect(pickHero(night).kind).toBe('4')
    expect(pickHero({ ...night, prepRemaining: undefined }).kind).toBe('5')
    expect(pickHero({ ...night, now: now - 1 }).kind).toBe('5')
  })
  it('警告、使用中・60分以内の車は準備完了より優先', () => {
    expect(pickHero({ ...night, conflicts: 1 }).kind).toBe('1a')
    expect(pickHero({ ...night, allergy: true }).kind).toBe('1b')
    const at = (offset: number) =>
      pickHero({
        ...night,
        car: { kind: 'ok', list: [car({ startAt: now + offset, endAt: now + 7200 })] },
      }).kind
    expect(at(0)).toBe('2')
    expect(at(3600)).toBe('3')
    expect(at(3601)).toBe('4')
  })
})

it('車の重なりと同時でも献立のアレルギーを確認できる', async () => {
  const calls = route({
    'GET /api/family': () => Response.json({ members: [] }),
    'GET /api/weather': () => Response.json({ current: null }),
    'GET /api/home/schedule': () => homeResponse(),
    'GET /api/car/conflicts': () => Response.json({ conflicts: [{ id: 'c1' }] }),
    'GET /api/kondate/home': () =>
      Response.json({
        date: dateInput(Math.floor(Date.now() / 1000)),
        meals: [
          { slot: 'dinner', dishes: [{ ngMatches: [{ severity: 'allergy', ngName: 'えび' }] }] },
        ],
      }),
  })
  render(<HomeHero onNavigate={vi.fn()} />)
  expect(
    await screen.findByRole('button', {
      name: /アレルギーに注意の料理があります。今日のこんだてを見る/,
    }),
  ).toBeInTheDocument()
  expect(screen.getByText('重なって')).toBeInTheDocument()
  expect(calls.filter((c) => c.key.startsWith('GET /api/kondate/home?'))).toHaveLength(1)
})
