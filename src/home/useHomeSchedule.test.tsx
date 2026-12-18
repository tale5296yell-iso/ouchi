import { act, fireEvent, renderHook, waitFor } from '@testing-library/react'

import type { Me } from '@/auth/useMe'
import { route } from '@/test/route'
import { useRefreshTick } from './useHomeData'
import { isHomeRecurring, useHomeSchedule } from './useHomeSchedule'

const me: Me = {
  user: { id: 'u1', loginId: 'one', displayName: 'あお' },
  isAdmin: false,
  member: {
    id: 'm1',
    role: 'adult',
    displayName: 'あお',
    color: '#123456',
    shortLabel: 'あ',
    family: { id: 'f1', name: '家族' },
  },
}
const other: Me = { ...me, user: { ...me.user, id: 'u2' } }
const date = '2026-12-18'
const viewer = { userId: 'u1', memberId: 'm1', familyId: 'f1' }
const busy = { mine: false, visibility: 'busy', startAt: 1, endAt: 2, allDay: false }
const shared = {
  ...busy,
  visibility: 'full',
  title: '水泳',
  location: null,
  memo: null,
  category: null,
  ownerMemberId: 'm2',
  memberIds: [],
}
const car = { id: 'c1', mine: false, label: '車の予約あり', reservedBy: 'm2', startAt: 1, endAt: 2 }
const schedule = {
  date,
  viewer,
  events: [busy, shared, { ...shared, id: 'e1', mine: true, recurring: true }],
  cars: [car],
  pairs: [{ eventIndex: 1, carIndex: 0 }],
}
const checking = { status: 'checking', events: [], cars: [], pairs: [] }
const path = 'GET /api/home/schedule'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ホーム専用の予定と車の読み取り', () => {
  it('同じ時刻でも応答の組だけを使い、共有予定の仮 ID を分ける。本人の繰り返しは規則なしで判定する', async () => {
    const calls = route({ [path]: () => Response.json(schedule) })
    const { result } = renderHook(() => useHomeSchedule(me, date, 0, vi.fn()))
    await waitFor(() => expect(result.current.status).toBe('ok'))
    const { events, cars, pairs } = result.current
    expect(calls.map((c) => c.key)).toEqual([path])
    expect(events[0].id).toBeTruthy()
    expect(events[0].id).not.toBe(events[1].id)
    expect(events[2].id).toBe('e1')
    expect(events.map(isHomeRecurring)).toEqual([false, false, true])
    expect(pairs).toHaveLength(1)
    expect(pairs[0].event).toBe(events[1])
    expect(pairs[0].car).toBe(cars[0])
  })

  it.each(['userId', 'memberId', 'familyId'])(
    '別タブで %s が変更されたら本人の確認まで何も表示せず、定期取得も止める',
    async (key) => {
      const mismatch = vi.fn()
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json(schedule))
        .mockResolvedValueOnce(
          Response.json({ ...schedule, viewer: { ...viewer, [key]: 'changed' } }),
        )
        .mockResolvedValueOnce(Response.json({ ...schedule, viewer: { ...viewer, userId: 'u2' } }))
      vi.stubGlobal('fetch', fetch)
      const { result, rerender } = renderHook(
        ({ who, tick }) => useHomeSchedule(who, date, tick, mismatch),
        { initialProps: { who: me, tick: 0 } },
      )
      await waitFor(() => expect(result.current.status).toBe('ok'))
      rerender({ who: me, tick: 1 })
      expect(result.current).toMatchObject(checking)
      await waitFor(() => expect(mismatch).toHaveBeenCalledTimes(1))
      rerender({ who: me, tick: 2 })
      expect(result.current).toMatchObject(checking)
      expect(fetch).toHaveBeenCalledTimes(2)
      rerender({ who: other, tick: 2 })
      await waitFor(() => expect(result.current.status).toBe('ok'))
    },
  )

  it('所属を確認できなければ本人の再確認を頼む。同じ人と確認できた場合も新しく取得する', async () => {
    const mismatch = vi.fn()
    const calls = route({
      [path]: vi
        .fn()
        .mockImplementationOnce(() => Response.json({}, { status: 403 }))
        .mockImplementationOnce(() => Response.json(schedule)),
    })
    const { result, rerender } = renderHook((who) => useHomeSchedule(who, date, 0, mismatch), {
      initialProps: me,
    })
    await waitFor(() => expect(mismatch).toHaveBeenCalledTimes(1))
    expect(result.current).toMatchObject(checking)
    rerender({ ...me })
    await waitFor(() => expect(result.current.status).toBe('ok'))
    expect(calls).toHaveLength(2)
  })

  it('利用者を切り替えた後、遅れて届いた前の利用者の内容を採用しない', async () => {
    const mismatch = vi.fn()
    let finish!: (r: Response) => void
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockReturnValueOnce(
          new Promise<Response>((resolve) => {
            finish = resolve
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            ...schedule,
            viewer: { ...viewer, userId: 'u2' },
            events: [busy],
            pairs: [],
          }),
        ),
    )
    const { result, rerender } = renderHook((who) => useHomeSchedule(who, date, 0, mismatch), {
      initialProps: me,
    })
    rerender(other)
    await waitFor(() => expect(result.current.status).toBe('ok'))
    await act(async () => finish(Response.json(schedule)))
    expect(result.current.events).toHaveLength(1)
    expect(result.current.events[0]).not.toHaveProperty('title')
    expect(result.current.pairs).toEqual([])
    expect(mismatch).not.toHaveBeenCalled()
  })

  it('日付のずれと取得失敗では前の一覧を捨て、再試行で取り直す', async () => {
    const next = '2026-12-19'
    const handler = vi
      .fn()
      .mockImplementationOnce(() => Response.json(schedule))
      .mockImplementationOnce(() => Response.json(schedule))
      .mockImplementationOnce(() => Response.json({}, { status: 500 }))
      .mockImplementationOnce(() =>
        Response.json({ ...schedule, date: next, events: [], cars: [], pairs: [] }),
      )
    route({ [path]: handler })
    const { result, rerender } = renderHook((d) => useHomeSchedule(me, d, 0, vi.fn()), {
      initialProps: date,
    })
    await waitFor(() => expect(result.current.status).toBe('ok'))
    rerender(next)
    expect(result.current).toMatchObject(checking)
    await waitFor(() => expect(result.current).toMatchObject({ ...checking, status: 'error' }))
    act(() => result.current.retry())
    expect(result.current).toMatchObject(checking)
    await waitFor(() => expect(result.current).toMatchObject({ ...checking, status: 'error' }))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current).toMatchObject({ ...checking, status: 'ok' }))
  })

  it('非表示ですぐ失効し、復帰時は縮小後の共有を採用する。通信断では取り直し中の応答も無効', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    let finish!: (r: Response) => void
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(schedule))
        .mockResolvedValueOnce(Response.json({ ...schedule, events: [busy], pairs: [] }))
        .mockReturnValueOnce(
          new Promise<Response>((resolve) => {
            finish = resolve
          }),
        )
        .mockResolvedValueOnce(Response.json({ ...schedule, events: [], pairs: [] })),
    )
    const { result } = renderHook(() => {
      const { tick } = useRefreshTick(date)
      return useHomeSchedule(me, date, tick, vi.fn())
    })
    await waitFor(() => expect(result.current.pairs).toHaveLength(1))
    const oldId = result.current.events[0].id
    visibility.mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    expect(result.current).toMatchObject(checking)
    visibility.mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(result.current.status).toBe('ok'))
    expect(result.current.events[0]).not.toHaveProperty('title')
    expect(result.current.events[0].id).not.toBe(oldId)
    expect(result.current.pairs).toEqual([])
    act(() => result.current.retry())
    fireEvent(window, new Event('offline'))
    await act(async () => finish(Response.json(schedule)))
    expect(result.current).toMatchObject({ ...checking, status: 'error' })
    expect(result.current.lastAt).toEqual(expect.any(Number))
    fireEvent(window, new Event('online'))
    await waitFor(() =>
      expect(result.current).toMatchObject({ status: 'ok', events: [], pairs: [] }),
    )
  })
})
