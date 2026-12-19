import { Rain } from './rain'
import { WeatherEngine } from './weatherEngine'
import { sceneOf } from './weatherScene'

describe('路面まで流れる雨', () => {
  it('天気に合わせて密度を変え、画面を広げても粒の総数を抑える', () => {
    const count = (code: number) => {
      const engine = new WeatherEngine(sceneOf(code, true))
      engine.resize(390, 293)
      return engine.counts.drops
    }
    expect(count(0)).toBe(0)
    expect(count(61)).toBeGreaterThan(0)
    expect(count(63)).toBeGreaterThan(count(61))
    expect(count(95)).toBeGreaterThan(count(63))
    const rain = new Rain()
    rain.resize(390, 293, 0.7)
    rain.resize(2048, 2048, 1)
    expect(rain.count).toBeLessThanOrEqual(620)
  })

  it('雨筋の尾は移動方向の後ろにあり、路面に届いた位置に波紋が広がる', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.2)
    try {
      const rain = new Rain()
      rain.resize(390, 293, 0.7)
      const ctx = {
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        ellipse: vi.fn(),
      }
      const draw = () => rain.draw(ctx as unknown as CanvasRenderingContext2D, true)
      draw()
      const [x, y] = ctx.lineTo.mock.calls[0]
      const [tailX, tailY] = ctx.moveTo.mock.calls[0]
      expect(tailY).toBeLessThan(y)
      expect(tailX).toBeGreaterThan(x)
      ctx.lineTo.mockClear()
      rain.step(1 / 30, 1 / 30)
      draw()
      const [nextX, nextY] = ctx.lineTo.mock.calls[0]
      expect(nextX).toBeLessThan(x)
      expect(nextY).toBeGreaterThan(y)
      for (let i = 2; i <= 20; i++) rain.step(1 / 30, i / 30)
      draw()
      expect(ctx.ellipse).toHaveBeenCalled()
      const [, ground, radius] = ctx.ellipse.mock.calls[0]
      expect(ground).toBeGreaterThan(270)
      expect(ground).toBeLessThanOrEqual(293)
      expect(radius).toBeGreaterThan(0)
    } finally {
      random.mockRestore()
    }
  })
})
