import { render } from '@testing-library/react'
import { WeatherCanvas } from './WeatherCanvas'
import { WeatherEngine } from './weatherEngine'
import { sceneOf } from './weatherScene'

it('親のスタイルが欠けても天気の描画で親の高さを増やさない', () => {
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  try {
    const { container } = render(
      <section style={{ position: 'static' }}>
        <WeatherCanvas scene={sceneOf(0, false)} />
      </section>,
    )
    const layers = container.querySelectorAll('canvas')
    expect(layers).toHaveLength(2)
    for (const layer of layers) {
      expect(layer.style.position).toBe('absolute')
      expect(layer.style.pointerEvents).toBe('none')
    }
    expect(context).not.toHaveBeenCalled()
  } finally {
    context.mockRestore()
  }
})

describe('天気の動きと停止', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function setup(reduce: boolean) {
    const motion = Object.assign(new EventTarget(), { matches: reduce })
    vi.stubGlobal('matchMedia', () => motion)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    let intersect!: (visible: boolean) => void
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(fn: (entries: { isIntersecting: boolean }[]) => void) {
          intersect = (visible) => fn([{ isIntersecting: visible }])
        }
        observe() {}
        disconnect() {}
      },
    )
    const frames = new Map<number, FrameRequestCallback>()
    let id = 0
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      frames.set(++id, fn)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
    const frame = (now: number) => {
      const pending = [...frames.values()]
      frames.clear()
      for (const fn of pending) fn(now)
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      setTransform: vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    const draw = vi.spyOn(WeatherEngine.prototype, 'draw').mockImplementation(() => {})
    const step = vi.spyOn(WeatherEngine.prototype, 'step').mockImplementation(() => {})
    const { unmount } = render(
      <section style={{ position: 'relative' }}>
        <WeatherCanvas scene={sceneOf(95, true)} />
      </section>,
    )
    const change = (value: boolean) => {
      motion.matches = value
      motion.dispatchEvent(new Event('change'))
    }
    const hide = (value: boolean) => {
      hidden.mockReturnValue(value)
      document.dispatchEvent(new Event('visibilitychange'))
    }
    return { draw, step, frame, frames, unmount, intersect, change, hide }
  }

  it('「動きを減らす」では初期配置を描き、設定を切り替えるとその場で再開・停止する', () => {
    const { draw, step, frame, frames, change, unmount } = setup(true)
    expect(draw).toHaveBeenCalledTimes(2)
    expect(step).not.toHaveBeenCalled()
    expect(frames.size).toBe(0)
    change(false)
    frame(0)
    frame(16)
    frame(33)
    expect(step).toHaveBeenCalledExactlyOnceWith(0.033)
    draw.mockClear()
    change(true)
    expect(draw).toHaveBeenCalledTimes(2)
    expect(frames.size).toBe(0)
    unmount()
    change(false)
    expect(frames.size).toBe(0)
  })

  it('画面外か非表示なら止め、両方が解除されたときだけ中断時間を飛ばして再開する', () => {
    const { step, frame, frames, hide, intersect, unmount } = setup(false)
    frame(0)
    hide(true)
    expect(frames.size).toBe(0)
    intersect(false)
    hide(false)
    expect(frames.size).toBe(0)
    intersect(true)
    frame(30000)
    expect(step).not.toHaveBeenCalled()
    frame(30033)
    expect(step).toHaveBeenCalledExactlyOnceWith(0.033)
    unmount()
    expect(frames.size).toBe(0)
  })
})
