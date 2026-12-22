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
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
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
