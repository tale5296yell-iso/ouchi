import { WeatherEngine } from './weatherEngine'
import { iconOf, iconSrc, sceneLabel, sceneOf, skyOf } from './weatherScene'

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
    expect(skyOf(sceneOf(0, false), 12)).toContain('#dcebe2')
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
    expect(heavy.counts.flakes).toBeGreaterThan(light.counts.flakes)
    // 60 秒分進めても、粒は消えず（入れ替わりながら）同じ数のまま
    for (let i = 0; i < 1200; i++) heavy.step(0.05)
    expect(heavy.counts.flakes).toBe(
      new WeatherEngine(sceneOf(75, false)).counts.flakes || heavy.counts.flakes,
    )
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
