import { act, renderHook, waitFor } from '@testing-library/react'
import type { DetailedEvent } from '@/schedule/types'
import { useEventShopping } from './useEventShopping'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('同じ週の2つの予定で並行して保存したら、両方の保存後に買い物が反映される', async () => {
  const viewer = { familyId: 'f', userId: 'u', memberId: 'm' }
  const first: DetailedEvent = {
    id: 'a',
    mine: true,
    visibility: 'full',
    title: '遠足',
    memberIds: [],
    ownerMemberId: 'm',
    location: null,
    memo: null,
    category: null,
    allDay: false,
    startAt: 1797951600,
    endAt: 1797955200,
  }
  const second = { ...first, id: 'b', title: '旅行' }
  const events = [first, second]
  const options = {
    ...viewer,
    from: first.startAt,
    to: first.startAt + 86400,
    tokens: new Map(events.map((e) => [e.id, 'v1'])),
    events,
    onStale: vi.fn(),
  }
  const links: unknown[] = []
  const finish: (() => void)[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') {
        await new Promise<void>((resolve) => finish.push(resolve))
        links.push({ ...JSON.parse(String(init.body)), checked: false })
        return Response.json({ ok: true })
      }
      return Response.json({ viewer, links, choices: [] })
    }),
  )
  const { result } = renderHook(() => useEventShopping(options))
  await waitFor(() => expect(result.current.forEvent(first)?.loading).toBe(false))
  const writes = events.map((event) =>
    result.current
      .forEvent(event)
      ?.onChange({ action: 'add', itemId: `s-${event.id}`, name: event.title }),
  )
  for (const i of [0, 1]) {
    await act(async () => {
      finish[i]()
      await writes[i]
    })
    expect(result.current.missing?.size).toBe(i + 1)
  }
})
