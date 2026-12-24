import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Layout } from '@/app/Layout'
import { TABS } from '@/app/tabs'
import { KeepAwakeSetting } from './KeepAwakeSetting'

class Lock extends EventTarget {
  released = false
  release = vi.fn(async () => {
    this.released = true
    this.dispatchEvent(new Event('release'))
  })
}

function device(standalone = true, version = '18_4') {
  const request = vi.fn(async (_type: string) => new Lock())
  const nav = Object.create(navigator, {
    standalone: { value: standalone },
    userAgent: { value: `Mozilla/5.0 (iPhone; CPU iPhone OS ${version} like Mac OS X)` },
    wakeLock: { value: { request }, configurable: true },
  })
  vi.stubGlobal('navigator', nav)
  return request
}

function app(index = 4) {
  return (
    <Layout tab={TABS[index]} onNavigate={vi.fn()}>
      {index === 4 ? <KeepAwakeSetting /> : null}
    </Layout>
  )
}
const toggle = () => screen.getByRole('switch', { name: '開いている間は画面を暗くしない' })
const active = () => screen.findByText(/画面の消灯を防いでいます/)
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const paused = /消灯防止が一時停止中です/
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

it('ホーム画面では初期オン。全タブで保持し、ログアウトで手放す', async () => {
  const request = device()
  const view = render(app())
  await active()
  expect(toggle()).toBeChecked()
  expect(request).toHaveBeenCalledWith('screen')
  const lock = await request.mock.results[0].value
  for (const i of [0, 1, 2, 3, 4]) view.rerender(app(i))
  expect(request).toHaveBeenCalledTimes(1)
  expect(lock.released).toBe(false)
  view.unmount()
  expect(lock.released).toBe(true)
  fireEvent.click(document.body)
  expect(request).toHaveBeenCalledTimes(1)
})

it('通常のブラウザーでは初期オフ。明示したオン・オフは再起動しても残る', async () => {
  const request = device(false)
  const view = render(app())
  expect(toggle()).not.toBeChecked()
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(toggle())
  await active()
  view.unmount()
  const next = render(app())
  await active()
  const lock = await request.mock.results[1].value
  fireEvent.click(toggle())
  expect(lock.released).toBe(true)
  next.unmount()
  device()
  render(app())
  expect(toggle()).not.toBeChecked()
})

it('非表示では解除。復帰とページの再表示で取り直し、同時に二重取得しない', async () => {
  const request = device()
  const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  render(app())
  expect(request).not.toHaveBeenCalled()
  for (let i = 0; i < 2; i++) {
    visible.mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
    fireEvent.click(document.body)
    await active()
    expect(request).toHaveBeenCalledTimes(i + 1)
    const lock = await request.mock.results[i].value
    visible.mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    expect(lock.released).toBe(true)
  }
  fireEvent(window, new Event('pagehide'))
  visible.mockReturnValue('visible')
  fireEvent(window, new Event('pageshow'))
  await active()
  expect(request).toHaveBeenCalledTimes(3)
})

it('端末による拒否や解除の直後は連続で要求せず、タップで戻す', async () => {
  const request = device().mockRejectedValueOnce(new Error('省電力'))
  render(app())
  await act(async () => {})
  expect(request).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('status')).toHaveTextContent('再試行')
  fireEvent.click(document.body)
  await active()
  const lock = await request.mock.results[1].value
  await act(() => lock.release())
  expect(request).toHaveBeenCalledTimes(2)
  fireEvent.click(document.body)
  await active()
  expect(request).toHaveBeenCalledTimes(3)
})

it('拒否が続くと1秒・3秒・8秒待って再試行し、ホームのお知らせをタップすると取り直す', async () => {
  vi.useFakeTimers()
  const request = device().mockRejectedValue(new Error('省電力'))
  render(app(0))
  await advance(0)
  for (const [index, delay] of [1000, 3000, 8000].entries()) {
    await advance(delay - 1)
    expect(request).toHaveBeenCalledTimes(index + 1)
    expect(screen.queryByText(paused)).toBeNull()
    await advance(1)
    expect(request).toHaveBeenCalledTimes(index + 2)
  }

  request.mockResolvedValueOnce(new Lock())
  fireEvent.click(screen.getByText(paused))
  await advance(0)
  expect(request).toHaveBeenCalledTimes(5)
  expect(screen.queryByText(paused)).toBeNull()
})

it('前面で取得直後の解除が続いても再試行は3回まで。お知らせは自動で消える', async () => {
  vi.useFakeTimers()
  const request = device()
  render(app(0))
  for (const [index, delay] of [0, 1000, 3000, 8000].entries()) {
    await advance(delay)
    expect(request).toHaveBeenCalledTimes(index + 1)
    const lock = await request.mock.results[index].value
    await act(() => lock.release())
  }
  expect(screen.getByText(paused)).toBeInTheDocument()
  await advance(10_000)
  expect(request).toHaveBeenCalledTimes(4)
  expect(screen.queryByText(paused)).toBeNull()
})

it('フォーカスが戻ると待たずに再試行し、古い予約では再要求しない', async () => {
  vi.useFakeTimers()
  const request = device().mockRejectedValue(new Error('省電力'))
  render(app())
  await advance(500)
  fireEvent(window, new Event('focus'))
  expect(request).toHaveBeenCalledTimes(2)
  await advance(500)
  expect(request).toHaveBeenCalledTimes(2)
})

it.each(['非表示', 'オフ', 'ログアウト'])('%sで再試行の予約を取り消す', async (action) => {
  vi.useFakeTimers()
  const request = device().mockRejectedValue(new Error('省電力'))
  const view = render(app())
  await advance(500)
  if (action === '非表示') {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
  } else if (action === 'オフ') fireEvent.click(toggle())
  else view.unmount()
  const count = request.mock.calls.length
  fireEvent(window, new Event('focus'))
  await advance(30_000)
  expect(request).toHaveBeenCalledTimes(count)
  expect(screen.queryByText(paused)).toBeNull()
})

it('オフにする前の要求が遅れて届いても、今の取得を解除しない', async () => {
  let resolve!: (lock: Lock) => void
  const slow = new Promise<Lock>((r) => {
    resolve = r
  })
  const request = device().mockReturnValueOnce(slow)
  render(app())
  fireEvent.click(toggle())
  fireEvent.click(toggle())
  await active()
  const old = new Lock()
  resolve(old)
  await waitFor(() => expect(old.released).toBe(true))
  expect((await request.mock.results[1].value).released).toBe(false)
  await active()
})

it('非対応と旧iOSのホーム画面では有効と表示しない', () => {
  const request = device(true, '18_3')
  const view = render(app())
  expect(toggle()).toBeDisabled()
  expect(request).not.toHaveBeenCalled()
  view.unmount()
  device()
  Object.defineProperty(navigator, 'wakeLock', { value: undefined })
  render(app())
  expect(toggle()).toBeDisabled()
})

it('保存できない端末でもその場で消灯防止を切り替えられる', async () => {
  device()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('保存不可')
  })
  render(app())
  await active()
  fireEvent.click(toggle())
  expect(toggle()).not.toBeChecked()
  expect(screen.getByRole('alert')).toHaveTextContent('今回だけ')
})

it('解除から操作なしで復旧し、安定後の解除でも初回の待ち時間に戻る', async () => {
  vi.useFakeTimers()
  const request = device()
  render(app())
  await advance(0)
  for (let i = 0; i < 2; i++) {
    const lock = await request.mock.results[i].value
    await act(() => lock.release())
    await advance(1000)
    expect(request).toHaveBeenCalledTimes(i + 2)
    expect(screen.getByText(/画面の消灯を防いでいます/)).toBeInTheDocument()
    await advance(31_000)
  }
  expect(screen.getAllByText('端末が解除')).toHaveLength(2)
  expect(screen.getAllByText('自動で復旧')).toHaveLength(2)
})

it('記録は定型の結果と時刻だけを直近12件。再表示後も読め、消去時に再取得しない', async () => {
  vi.useFakeTimers()
  const request = device().mockRejectedValue(new DOMException('残さない文字列', 'NotAllowedError'))
  const view = render(app())
  for (let i = 0; i < 14; i++) {
    await advance(10)
    fireEvent.click(document.body)
  }
  await advance(10)
  const stored = sessionStorage.getItem('ouchi:wake-history')
  expect(stored).not.toContain('残さない文字列')
  expect(JSON.parse(stored ?? '[]')).toEqual(
    Array(12).fill({ time: expect.any(Number), result: '取得を許可されず' }),
  )
  view.unmount()
  render(app())
  await advance(0)
  expect(screen.getAllByText('取得を許可されず')).toHaveLength(12)
  const count = request.mock.calls.length
  fireEvent.click(screen.getByText('記録を消す'))
  fireEvent.click(toggle())
  await advance(12000)
  expect(request).toHaveBeenCalledTimes(count)
  expect(sessionStorage.getItem('ouchi:wake-history')).toBeNull()
})

it('記録を保存できなくても消灯防止は復旧する', async () => {
  vi.useFakeTimers()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('保存不可')
  })
  device().mockRejectedValueOnce(new Error('一時的な失敗'))
  render(app())
  await advance(1000)
  expect(screen.getByText('自動で復旧')).toBeInTheDocument()
  expect(screen.getByText(/画面の消灯を防いでいます/)).toBeInTheDocument()
})
