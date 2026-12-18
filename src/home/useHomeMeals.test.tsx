import { act, renderHook, waitFor } from '@testing-library/react'
import { route } from '@/test/route'
import { homeMe as me } from './homeFixture'
import { useHomeMeals } from './useHomeMeals'

const date = '2026-12-31'
const next = '2027-01-01'
const home = (day: string) => `GET /api/kondate/home?date=${day}`
const member = me.member
if (!member) throw new Error('家族に所属するテスト用の利用者が必要です')

function menu(day: string, allergy: boolean) {
  const first = { position: 0, ngMatches: [{ severity: 'dislike' }] }
  const second = { position: 1, ngMatches: allergy ? [{ severity: 'allergy' }] : [] }
  return {
    date: day,
    meals: [
      { slot: 'lunch', dishes: [] },
      { slot: 'dinner', dishes: [first, second] },
    ],
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('ホームの献立とアレルギー警告', () => {
  it('所属なしは通信せず、未利用は献立の応答だけで判定する', async () => {
    const calls = route({
      [home(date)]: () => Response.json({ error: { code: 'kondate_closed' } }, { status: 403 }),
    })
    const { result, rerender } = renderHook((who) => useHomeMeals(who, date, 0), {
      initialProps: { ...me, member: null } as typeof me,
    })
    expect(result.current.status).toBe('closed')
    expect(calls).toHaveLength(0)
    rerender(me)
    await waitFor(() => expect(result.current.status).toBe('closed'))
    expect(calls.map((c) => c.key)).toEqual([home(date)])
  })

  it.each([
    ['日本日付', me, next, 0],
    ['同日の更新', me, date, 1],
    ['利用者', { ...me, user: { ...me.user, id: 'u2' } }, date, 0],
    ['メンバー', { ...me, member: { ...member, id: 'm2' } }, date, 0],
    ['権限', { ...me, member: { ...member, role: 'child' } }, date, 0],
    ['家族', { ...me, member: { ...member, family: { id: 'f2', name: '別の家族' } } }, date, 0],
  ] as const)('%s が変わった最初の描画から前の献立と警告を返さない', async (_, who, day, tick) => {
    let allergy = true
    const calls = route({
      [home(date)]: () => Response.json(menu(date, allergy)),
      [home(next)]: () => Response.json(menu(next, allergy)),
    })
    const renders: ReturnType<typeof useHomeMeals>[] = []
    const { result, rerender } = renderHook(
      ({ viewer, d, n }) => {
        const meals = useHomeMeals(viewer, d, n)
        renders.push(meals)
        return meals
      },
      { initialProps: { viewer: me, d: date, n: 0 } },
    )
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ok', allergy: true }))
    renders.length = 0
    allergy = false
    rerender({ viewer: who, d: day, n: tick })
    expect(renders[0]).toEqual({ status: 'loading', retry: expect.any(Function) })
    await waitFor(() =>
      expect(result.current).toMatchObject({
        status: 'ok',
        home: menu(day, false),
        allergy: false,
      }),
    )
    expect(calls.map((c) => c.key)).toEqual([home(date), home(day)])
  })

  it('同日の古い応答が遅れて届いても新しい警告を消さない', async () => {
    let finish!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => {
      finish = resolve
    })
    const fetch = vi
      .fn()
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(Response.json(menu(date, true)))
    vi.stubGlobal('fetch', fetch)
    const { result, rerender } = renderHook((tick) => useHomeMeals(me, date, tick), {
      initialProps: 0,
    })
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    rerender(1)
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ok', allergy: true }))
    await act(async () => finish(Response.json(menu(date, false))))
    expect(result.current).toMatchObject({ status: 'ok', home: menu(date, true), allergy: true })
  })

  it.each([
    ['日付のずれ', () => Response.json(menu(next, false))],
    ['応答の日付なし', () => Response.json({ meals: [] })],
    ['利用停止以外の403', () => Response.json({ error: { code: 'forbidden' } }, { status: 403 })],
    ['取得失敗', () => Response.json({}, { status: 500 })],
  ] as const)('%s はエラーになり、再試行で取り直す', async (_, fail) => {
    route({
      [home(date)]: vi
        .fn()
        .mockImplementationOnce(fail)
        .mockImplementationOnce(() => Response.json(menu(date, true))),
    })
    const { result } = renderHook(() => useHomeMeals(me, date, 0))
    await waitFor(() =>
      expect(result.current).toEqual({ status: 'error', retry: expect.any(Function) }),
    )
    act(() => result.current.retry())
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ok', allergy: true }))
  })
})
