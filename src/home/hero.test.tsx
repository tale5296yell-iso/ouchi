import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'

import { startOfDay, ymdOf } from '@/schedule/date'
import { route } from '@/test/route'
import { HomeHero } from './HomeHero'
import { type HeroCar, type HeroInput, pickHero } from './heroPick'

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
  [h.before, h.lead, h.big, h.after].filter(Boolean).join(' ')

describe('主役の選び方（pickHero）', () => {
  it('3：60分以内の予約は、予約者を区別して「あと○分」', () => {
    const r = car({ startAt: NOW + 20 * 60, endAt: NOW + 140 * 60 })
    expect(text(pickHero(base({ car: { kind: 'ok', list: [r] } })))).toBe(
      'ママの車の予約まで あと 20 分',
    )
    expect(text(pickHero(base({ car: { kind: 'ok', list: [{ ...r, mine: true }] } })))).toBe(
      '自分の車の予約まで あと 20 分',
    )
    // ちょうど60分前は 3、それより前は 6（補足に次の予約）
    const at60 = car({ startAt: NOW + 3600, endAt: NOW + 7200 })
    expect(pickHero(base({ car: { kind: 'ok', list: [at60] } })).kind).toBe('3')
    const later = car({ startAt: NOW + 3601, endAt: NOW + 7200 })
    const h = pickHero(base({ car: { kind: 'ok', list: [later] } }))
    expect(h).toMatchObject({ kind: '6', before: '車は空いています' })
    expect(h.support?.label).toBe('次の車の予約')
  })

  it('2：予約中は「予約は〜まで」。続く予約は「15:30 から次の予約」で、空きと読ませない', () => {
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
    expect(h.before).toBe('ママの車の予約は')
    expect(h.after).toBe('まで')
    expect(h.support?.label).toMatch(/から次の予約$/)
    expect(h.support?.value).toBe('自分')
    expect(h.away).toBe(true)
    const alone = pickHero(base({ car: { kind: 'ok', list: [now] } }))
    expect(alone.support).toEqual({ label: 'このあと', value: '今日の予約はありません' })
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
    expect(checking.before).toBe('車の状況を確かめています')
    const error = pickHero(
      base({ car: { kind: 'error', current: undefined, lastAt: NOW * 1000 - 60_000 } }),
    )
    expect(error.before).toBe('車の状況を確かめられません')
    expect(error.note).toMatch(/^最後の確認/)
    const cur = car({ startAt: NOW - 60, endAt: NOW + 600 })
    const fromCache = pickHero(base({ car: { kind: 'error', current: cur, lastAt: NOW * 1000 } }))
    expect(fromCache.kind).toBe('2')
    expect(fromCache.support).toBeUndefined()
    for (const h of [checking, error, fromCache]) {
      expect(text(h)).not.toMatch(/空いて|予約はありません/)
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
})

describe('ホームの上部（HomeHero）', () => {
  const serve = (reservations: unknown[]) =>
    route({
      'GET /api/family': () => Response.json({ members: [{ id: 'm2', displayName: 'はな' }] }),
      'GET /api/weather': () => Response.json({ current: null }),
      'GET /api/car': () => Response.json({ reservations }),
      'GET /api/car/conflicts': () => Response.json({ conflicts: [] }),
      'GET /api/kondate/home': () =>
        Response.json({ error: { code: 'kondate_closed', message: 'x' } }, { status: 403 }),
    })

  it('今日の日付を見出しにし、予約中は away の絵と「〜の車の予約は ○ まで」', async () => {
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
    expect(await screen.findByText(/はなの車の予約は/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '家の絵（車は出かけています）' })).toHaveAttribute(
      'src',
      '/api/assets/home-image?state=away',
    )
  })

  it('予約が無ければ home の絵と「今日は車の予約はありません」。画像が読めなければ枠だけ残す', async () => {
    serve([])
    const { container } = render(<HomeHero />)
    expect(await screen.findByText('今日は車の予約はありません')).toBeInTheDocument()
    const img = screen.getByRole('img', { name: '家の絵（車は家にあります）' })
    fireEvent.error(img)
    expect(screen.queryByRole('img', { name: /家の絵/ })).not.toBeInTheDocument()
    expect(container.querySelector('.aspect-\\[3\\/2\\]')).toBeInTheDocument()
  })

  it('今日の範囲で車の予約を読む', async () => {
    const calls = serve([])
    render(<HomeHero />)
    await screen.findByText('今日は車の予約はありません')
    const from = startOfDay(ymdOf(Math.floor(Date.now() / 1000)))
    expect(calls.some((c) => c.key === `GET /api/car?from=${from}&to=${from + 86400}`)).toBe(true)
  })
})
