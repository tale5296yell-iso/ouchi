/*
 * ホームの家の欄の天気の演出（段階U の U-8）。今の天気（WMO の番号）と時刻から、演出の種類と背景を決める。
 * 描くのは WeatherCanvas.tsx。ここは計算だけ（テストしやすいように）。
 */

export type SceneKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'thunder'

export type Scene = {
  kind: SceneKind
  /** 強さ（0.4〜1）。雨・雪の粒の数、雲の濃さに使う */
  intensity: number
  night: boolean
}

/** WMO の天気の番号（Open-Meteo の weather_code）から演出へ */
export function sceneOf(code: number | null | undefined, night: boolean): Scene {
  const at = (kind: SceneKind, intensity = 0.7): Scene => ({ kind, intensity, night })
  if (code === null || code === undefined || code < 0) return at('clear', 0.5)
  if (code <= 1) return at('clear', 0.6)
  if (code === 2) return at('partly', 0.6)
  if (code === 3) return at('cloudy', 0.8)
  if (code === 45 || code === 48) return at('fog', 0.8)
  // 霧雨・雨・にわか雨（弱・並・強）
  if ([51, 56, 61, 66, 80].includes(code)) return at('rain', 0.45)
  if ([53, 63, 81].includes(code)) return at('rain', 0.7)
  if ([55, 57, 65, 67, 82].includes(code)) return at('rain', 1)
  // 雪・にわか雪
  if ([71, 77, 85].includes(code)) return at('snow', 0.45)
  if (code === 73) return at('snow', 0.7)
  if ([75, 86].includes(code)) return at('snow', 1)
  if (code >= 95) return at('thunder', 1)
  return at('cloudy', 0.6)
}

/** 日本時間の時（0〜23） */
export const jstHour = (sec: number) => new Date((sec + 9 * 3600) * 1000).getUTCHours()

export const isNightHour = (h: number) => h >= 19 || h < 5

/**
 * 家の欄の背景。晴れは時刻（朝・昼・夕・夜）の色、それ以外は天気の色を時刻で少し寄せる。
 * 雪は白い粒が見えるよう、少し青みのある灰色にする。
 */
export function skyOf(scene: Scene, hour: number): string {
  const glow = (c: string) => `radial-gradient(ellipse at 80% 90%, ${c}, transparent 60%)`
  if (scene.night) {
    if (scene.kind === 'clear' || scene.kind === 'partly')
      return `${glow('#4a5d7c')}, linear-gradient(160deg, #1f2c44, #3a4d6e)`
    if (scene.kind === 'snow')
      return `${glow('#5a6a85')}, linear-gradient(160deg, #2b3850, #4b5c78)`
    return `${glow('#46546b')}, linear-gradient(160deg, #26303f, #414e63)`
  }
  switch (scene.kind) {
    case 'rain':
    case 'thunder':
      return `${glow('#c5d0cf')}, linear-gradient(160deg, #b9c6cc, #dde4e2)`
    case 'snow':
      return `${glow('#dfe6ec')}, linear-gradient(160deg, #b8c5d1, #dde4ea)`
    case 'cloudy':
      return `${glow('#e2e6dc')}, linear-gradient(140deg, #d4ddd8, #eef1ea)`
    case 'fog':
      return `${glow('#eceee8')}, linear-gradient(140deg, #dde2de, #f0f1ec)`
    default:
      break
  }
  // 晴れ・晴れ時々くもり：時刻の色
  if (hour >= 5 && hour < 10) return `${glow('#f3e2c6')}, linear-gradient(120deg, #f6ead8, #f3f4ea)`
  if (hour >= 16) return `${glow('#f1d2b4')}, linear-gradient(120deg, #f5dccb, #f4ecdf)`
  return `${glow('#e6efd6')}, linear-gradient(170deg, #cbe6ec, #e4f1e7 72%)`
}

/** 背景が暗いか（文字の色を明るくする） */
export const isDarkSky = (scene: Scene) => scene.night

/** 天気の短い言葉（見本のホームの「10:00 晴れ」） */
export function sceneLabel(scene: Scene): string {
  return {
    clear: '晴れ',
    partly: '晴れ時々くもり',
    cloudy: 'くもり',
    fog: '霧',
    rain: '雨',
    snow: '雪',
    thunder: '雷雨',
  }[scene.kind]
}

/** 天気のアイコン（Codex が見本の質感に合わせて描いた8点。R2 の art/weather-<名前>.png） */
export type WeatherIcon =
  | 'sunny'
  | 'partly-cloudy'
  | 'cloudy'
  | 'rain'
  | 'snow'
  | 'thunder'
  | 'night-clear'
  | 'night-cloudy'

export const WEATHER_ICONS: readonly WeatherIcon[] = [
  'sunny',
  'partly-cloudy',
  'cloudy',
  'rain',
  'snow',
  'thunder',
  'night-clear',
  'night-cloudy',
]

/** 演出からアイコンへ。霧はくもり。夜の雨・雪・雷は昼と同じ絵 */
export function iconOf(scene: Scene): WeatherIcon {
  switch (scene.kind) {
    case 'clear':
      return scene.night ? 'night-clear' : 'sunny'
    case 'partly':
      return scene.night ? 'night-cloudy' : 'partly-cloudy'
    case 'cloudy':
    case 'fog':
      return scene.night ? 'night-cloudy' : 'cloudy'
    default:
      return scene.kind
  }
}

export const iconSrc = (icon: WeatherIcon) => `/api/assets/art/weather-${icon}.png`

/** 同じ構図の背景を選ぶ。雲の量や降り方、霧・雷は手前で動かす。 */
export function homeScene({ kind, night }: Scene, hour: number) {
  switch (kind) {
    case 'rain':
    case 'thunder':
      return night ? 'rain' : 'rain-day'
    case 'snow':
      return night ? 'snow' : 'snow-day'
    case 'cloudy':
    case 'fog':
      return night ? 'overcast' : 'cloudy'
    default:
      return night ? 'night' : hour >= 16 ? 'sunset' : 'day'
  }
}
