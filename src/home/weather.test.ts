import { WeatherEngine } from './weatherEngine'
import {
  iconOf,
  iconSrc,
  isDarkSky,
  isNightHour,
  jstHour,
  sceneLabel,
  sceneOf,
  skyOf,
} from './weatherScene'

/* ホームの天気の演出（段階U の U-8） */

describe('天気の番号から演出へ', () => {
  it('晴れ・くもり・霧・雨・雪・雷雨と、強さ', () => {
    expect(sceneOf(0, false)).toEqual({ kind: 'clear', intensity: 0.6, night: false })
    expect(sceneOf(2, false).kind).toBe('partly')
    expect(sceneOf(3, false).kind).toBe('cloudy')
    expect(sceneOf(45, false).kind).toBe('fog')
    expect(sceneOf(61, false)).toMatchObject({ kind: 'rain', intensity: 0.45 })
    expect(sceneOf(65, false)).toMatchObject({ kind: 'rain', intensity: 1 })
    expect(sceneOf(73, true)).toMatchObject({ kind: 'snow', intensity: 0.7, night: true })
    expect(sceneOf(95, false).kind).toBe('thunder')
    // 天気が分からないときは晴れ（時刻の色だけ）
    expect(sceneOf(null, false).kind).toBe('clear')
    expect(sceneLabel(sceneOf(71, false))).toBe('雪')
  })

  it('背景は、晴れは時刻、雨・雪は天気の色。夜は暗い', () => {
    expect(skyOf(sceneOf(0, false), 7)).toContain('#f6ead8')
    expect(skyOf(sceneOf(0, false), 12)).toContain('#cbe6ec')
    expect(skyOf(sceneOf(61, false), 12)).toContain('#b9c6cc')
    expect(skyOf(sceneOf(71, false), 12)).toContain('#b8c5d1')
    expect(skyOf(sceneOf(0, true), 22)).toContain('#1f2c44')
  })
})

describe('粒の動き', () => {
  it('雨・雪は強さに合わせた数の粒を持ち、雪はばらばらに揺れて、欄の中を降り続ける', () => {
    const light = new WeatherEngine(sceneOf(71, false))
    const heavy = new WeatherEngine(sceneOf(75, false))
    light.resize(350, 170)
    heavy.resize(350, 170)
    const count = heavy.counts.flakes
    expect(count).toBeGreaterThan(light.counts.flakes)
    // 60 秒分進めても、粒は消えず（入れ替わりながら）同じ数のまま
    for (let i = 0; i < 1200; i++) heavy.step(0.05)
    expect(heavy.counts.flakes).toBe(count)
  })

  it('夜の晴れは星、昼の晴れは星なし', () => {
    const night = new WeatherEngine(sceneOf(0, true))
    const day = new WeatherEngine(sceneOf(0, false))
    night.resize(350, 170)
    day.resize(350, 170)
    expect(night.counts.stars).toBeGreaterThan(0)
    expect(day.counts.stars).toBe(0)
  })
})

describe('天気のアイコン', () => {
  it('演出からアイコンを選ぶ（夜の晴れ・くもりは夜の絵、霧はくもり）', () => {
    expect(iconOf(sceneOf(0, false))).toBe('sunny')
    expect(iconOf(sceneOf(0, true))).toBe('night-clear')
    expect(iconOf(sceneOf(2, false))).toBe('partly-cloudy')
    expect(iconOf(sceneOf(3, true))).toBe('night-cloudy')
    expect(iconOf(sceneOf(45, false))).toBe('cloudy')
    expect(iconOf(sceneOf(61, true))).toBe('rain')
    expect(iconOf(sceneOf(73, false))).toBe('snow')
    expect(iconOf(sceneOf(95, false))).toBe('thunder')
    expect(iconSrc('rain')).toBe('/api/assets/art/weather-rain.png')
  })
})

/* 日本時間の時刻と昼夜の境界。時刻はすべて固定の値（今の時計は使わない） */

/** 日本時間の日時を、秒（UNIX 時刻）で表す */
const jst = (y: number, mo: number, d: number, h: number, mi = 0, s = 0) =>
  Date.UTC(y, mo - 1, d, h - 9, mi, s) / 1000

/** ホームの家の欄と同じ順で、時刻と天気から演出を決める */
const sceneAt = (sec: number, code: number | null | undefined) =>
  sceneOf(code, isNightHour(jstHour(sec)))

describe('日本時間の時と昼夜の境界', () => {
  it('日付は日本時間の0時で切り替わる（世界標準時の15時）', () => {
    expect(jstHour(Date.UTC(2026, 11, 17, 14, 59, 59) / 1000)).toBe(23)
    expect(jstHour(Date.UTC(2026, 11, 17, 15, 0, 0) / 1000)).toBe(0)
    // 年またぎも同じ
    expect(jstHour(jst(2026, 12, 31, 23, 59, 59))).toBe(23)
    expect(jstHour(jst(2027, 1, 1, 0, 0, 0))).toBe(0)
    // 世界標準時の0時は、日本時間の9時
    expect(jstHour(Date.UTC(2026, 11, 18, 0, 0, 0) / 1000)).toBe(9)
  })

  it.each([
    ['日付が変わる直前', jst(2026, 12, 17, 23, 59, 59), true],
    ['日付が変わった直後', jst(2026, 12, 18, 0, 0, 0), true],
    ['朝5時の直前', jst(2026, 12, 18, 4, 59, 59), true],
    ['朝5時ちょうど', jst(2026, 12, 18, 5, 0, 0), false],
    ['朝5時の直後', jst(2026, 12, 18, 5, 0, 1), false],
    ['夜19時の直前', jst(2026, 12, 18, 18, 59, 59), false],
    ['夜19時ちょうど', jst(2026, 12, 18, 19, 0, 0), true],
    ['夜19時の直後', jst(2026, 12, 18, 19, 0, 1), true],
  ])('%s は夜=%s', (_, sec, night) => {
    const scene = sceneAt(sec, 0)
    expect(scene.night).toBe(night)
    expect(isDarkSky(scene)).toBe(night)
    expect(iconOf(scene)).toBe(night ? 'night-clear' : 'sunny')
  })
})

describe('天気が分からないときの昼夜', () => {
  it.each([null, undefined, -1])('天気が %s でも、昼夜は時刻で決まる', (code) => {
    const day = sceneAt(jst(2026, 12, 18, 12), code)
    const night = sceneAt(jst(2026, 12, 18, 22), code)
    expect(day).toEqual({ kind: 'clear', intensity: 0.5, night: false })
    expect(night).toEqual({ kind: 'clear', intensity: 0.5, night: true })
    expect(sceneLabel(day)).toBe('晴れ')
    expect(iconOf(day)).toBe('sunny')
    expect(iconOf(night)).toBe('night-clear')
    expect(skyOf(day, 12)).toContain('#cbe6ec')
    expect(skyOf(night, 22)).toContain('#1f2c44')
  })

  it('天気が分からない朝・夕は、時刻の色になる（夜の境界の直前・直後）', () => {
    const morning = sceneAt(jst(2026, 12, 18, 5), null)
    const evening = sceneAt(jst(2026, 12, 18, 18, 59, 59), null)
    const night = sceneAt(jst(2026, 12, 18, 19), null)
    expect(skyOf(morning, 5)).toContain('#f6ead8')
    expect(skyOf(evening, 18)).toContain('#f5dccb')
    expect(skyOf(night, 19)).toContain('#1f2c44')
    expect(sceneAt(jst(2026, 12, 18, 4, 59, 59), null).night).toBe(true)
  })
})

describe('晴れの背景の時刻の切り替わり', () => {
  it.each([
    [5, '#f6ead8'],
    [9, '#f6ead8'],
    [10, '#cbe6ec'],
    [15, '#cbe6ec'],
    [16, '#f5dccb'],
    [18, '#f5dccb'],
  ])('%s時は %s', (hour, color) => {
    expect(skyOf(sceneOf(0, false), hour)).toContain(color)
    expect(skyOf(sceneOf(2, false), hour)).toContain(color)
  })
})

describe('全景に重ねる雪', () => {
  it('奥の小さい雪も上空で消えずに手前の層を揺れながら降りる', () => {
    const fixed = vi.spyOn(Math, 'random').mockReturnValue(0.25)
    try {
      const engine = new WeatherEngine(sceneOf(73, true))
      engine.resize(390, 293)
      const arc = vi.fn()
      const noop = () => {}
      const ctx = {
        arc,
        save: noop,
        restore: noop,
        beginPath: noop,
        clearRect: noop,
        fill: noop,
      } as unknown as CanvasRenderingContext2D
      engine.draw(ctx, 'front')
      const [x, y] = arc.mock.calls[0]
      arc.mockClear()
      for (let i = 0; i < 150; i++) engine.step(1 / 30)
      engine.draw(ctx, 'front')
      const [nextX, nextY] = arc.mock.calls[0]
      expect(nextX).not.toBe(x)
      expect(nextY).toBeGreaterThan(y)
      expect(nextY).toBeGreaterThan(293 * 0.29)
    } finally {
      fixed.mockRestore()
    }
  })
  it('サイズが大きくなっても粒の数に上限を設ける', () => {
    const engine = new WeatherEngine(sceneOf(75, false))
    engine.resize(320, 240)
    const start = engine.counts.flakes
    engine.resize(2000, 1600)
    expect(engine.counts.flakes).toBeLessThanOrEqual(300)
    expect(engine.counts.flakes).toBeGreaterThan(start)
    engine.resize(320, 240)
    expect(engine.counts.flakes).toBe(start)
  })
})
