/* 天気の見せ方（WMO の天気の番号。Open-Meteo の weather_code） */

export type DayForecast = {
  date: string
  code: number
  max: number | null
  min: number | null
  pop: number | null
}

export function weatherText(code: number): string {
  // 0 快晴・1 おおむね晴れ（ホームの演出・アイコンも晴れ）
  if (code <= 1) return '晴れ'
  if (code === 2) return '晴れ時々くもり'
  if (code === 3) return 'くもり'
  if (code === 45 || code === 48) return '霧'
  if (code >= 51 && code <= 67) return '雨'
  if (code >= 71 && code <= 77) return '雪'
  if (code >= 80 && code <= 82) return 'にわか雨'
  if (code === 85 || code === 86) return 'にわか雪'
  if (code >= 95) return '雷雨'
  return '不明'
}

/** 傘が要りそうか：降水確率 50% 以上か、雨・雪の予報 */
export function needsUmbrella(f: DayForecast): boolean {
  return (f.pop ?? 0) >= 50 || (f.code >= 51 && f.code <= 99)
}
