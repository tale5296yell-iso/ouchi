import { act, renderHook, waitFor } from '@testing-library/react'

import { route } from '@/test/route'
import { type PrepItem, useTonight } from './useTonight'

const scope = { userId: 'u1', memberId: 'm1', familyId: 'f1' }
const date = '2026-12-20'
const later = '2026-12-21'
const path = `GET /api/prep/event-items?date=${date}`
const item: PrepItem = {
  id: 'p1',
  title: '帽子',
  eventTitle: '遠足',
  startAt: 1,
  token: 'version',
  allDay: false,
  kind: 'item',
  memberId: null,
  checked: false,
}
const list = (checked = false) => Response.json({ items: [{ ...item, checked }] })
const failure = () => Response.json({ error: { message: '失敗' } }, { status: 500 })

function deferred() {
  let resolve!: (res: Response) => void
  const promise = new Promise<Response>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('明日の持ち物の取得と保存', () => {
  it('対象日がなければ取得せず、取得失敗から再試行できる。未登録は0件の成功', async () => {
    const calls = route({
      [path]: vi
        .fn()
        .mockImplementationOnce(failure)
        .mockImplementation(() => Response.json({ items: [] })),
    })
    const { result, rerender } = renderHook((d: string | null) => useTonight(d, 0, scope), {
      initialProps: null as string | null,
    })
    expect(result.current.status).toBe('idle')
    expect(calls).toHaveLength(0)
    rerender(date)
    await waitFor(() => expect(result.current.status).toBe('error'))
    await act(async () => result.current.retry())
    expect(result.current).toMatchObject({ status: 'ok', items: [] })
    rerender(null)
    expect(result.current.status).toBe('idle')
    expect(calls).toHaveLength(2)
  })

  it('最後のチェックを先に画面に反映し、保存中は再操作・再取得を保留。保存後に取り直し、古い応答は無視する', async () => {
    const old = deferred()
    const save = deferred()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(list())
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(save.promise)
      .mockResolvedValueOnce(list(true))
    vi.stubGlobal('fetch', fetch)
    const { result, rerender } = renderHook((tick) => useTonight(date, tick, scope), {
      initialProps: 0,
    })
    await waitFor(() => expect(result.current.status).toBe('ok'))
    rerender(1)
    act(() => {
      result.current.toggle('p1')
      result.current.toggle('p1')
    })
    expect(result.current).toMatchObject({ pending: 'p1', items: [{ checked: true }] })
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/prep/event-items/p1',
      expect.objectContaining({ method: 'PATCH', body: '{"checked":true,"token":"version"}' }),
    )
    rerender(2)
    expect(fetch).toHaveBeenCalledTimes(3)
    await act(async () => save.resolve(Response.json({ ok: true })))
    expect(fetch).toHaveBeenCalledTimes(4)
    await act(async () => old.resolve(list()))
    expect(result.current).toMatchObject({
      status: 'ok',
      pending: null,
      items: [{ checked: true }],
    })
  })

  it('保存失敗はチェックを戻す。オフラインでの再操作では送信しない', async () => {
    const calls = route({ [path]: () => list(), 'PATCH /api/prep/event-items/p1': failure })
    const { result } = renderHook(() => useTonight(date, 0, scope))
    await waitFor(() => expect(result.current.status).toBe('ok'))
    await act(async () => result.current.toggle('p1'))
    const failed = { error: '保存できませんでした', pending: null, items: [{ checked: false }] }
    expect(result.current).toMatchObject(failed)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await act(async () => result.current.toggle('p1'))
    expect(result.current).toMatchObject({ status: 'error', items: [] })
    expect(calls).toHaveLength(2)
  })

  it('同じ日の昼間でも家族のメンバーが変われば前の持ち物をすぐ外す', async () => {
    const next = deferred()
    const fetch = vi.fn().mockResolvedValueOnce(list(true)).mockReturnValueOnce(next.promise)
    vi.stubGlobal('fetch', fetch)
    const { result, rerender } = renderHook(
      (memberId) => useTonight(date, 0, { ...scope, memberId }, false),
      {
        initialProps: 'm1',
      },
    )
    await waitFor(() => expect(result.current.status).toBe('ok'))
    rerender('m2')
    expect(result.current).toMatchObject({ status: 'checking', items: [] })
    await act(async () => next.resolve(list()))
    expect(result.current).toMatchObject({ status: 'ok', items: [{ checked: false }] })
  })

  it('日付が変われば古い項目をすぐに外す。前日の解除が後から失敗しても反映しない', async () => {
    const save = deferred()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(list(true))
      .mockReturnValueOnce(save.promise)
      .mockResolvedValueOnce(Response.json({ items: [] }))
    vi.stubGlobal('fetch', fetch)
    const { result, rerender } = renderHook((d) => useTonight(d, 0, scope), { initialProps: date })
    await waitFor(() => expect(result.current.status).toBe('ok'))
    act(() => {
      result.current.toggle('p1')
    })
    expect(result.current.items[0].checked).toBe(false)
    rerender(later)
    expect(result.current).toMatchObject({ status: 'checking', items: [], pending: null })
    expect(fetch).toHaveBeenLastCalledWith(`/api/prep/event-items?date=${later}`, expect.anything())
    await waitFor(() => expect(result.current.status).toBe('ok'))
    await act(async () => save.resolve(failure()))
    expect(result.current).toMatchObject({ status: 'ok', items: [], error: null })
  })
})
