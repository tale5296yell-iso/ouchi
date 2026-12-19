import cloudyAway from './scenes/cloudy-away.webp.bin'
import cloudyHome from './scenes/cloudy-home.webp.bin'
import dayAway from './scenes/day-away.webp.bin'
import dayHome from './scenes/day-home.webp.bin'
import nightAway from './scenes/night-away.webp.bin'
import nightHome from './scenes/night-home.webp.bin'
import overcastAway from './scenes/overcast-away.webp.bin'
import overcastHome from './scenes/overcast-home.webp.bin'
import rainAway from './scenes/rain-away.webp.bin'
import rainDayAway from './scenes/rain-day-away.webp.bin'
import rainDayHome from './scenes/rain-day-home.webp.bin'
import rainHome from './scenes/rain-home.webp.bin'
import snowAway from './scenes/snow-away.webp.bin'
import snowDayAway from './scenes/snow-day-away.webp.bin'
import snowDayHome from './scenes/snow-day-home.webp.bin'
import snowHome from './scenes/snow-home.webp.bin'
import sunsetAway from './scenes/sunset-away.webp.bin'
import sunsetHome from './scenes/sunset-home.webp.bin'

// 全景は Worker にだけ同梱する。画面の静的ファイル・事前キャッシュには入れない。
const pictures = {
  day: { home: dayHome, away: dayAway },
  night: { home: nightHome, away: nightAway },
  sunset: { home: sunsetHome, away: sunsetAway },
  cloudy: { home: cloudyHome, away: cloudyAway },
  overcast: { home: overcastHome, away: overcastAway },
  rain: { home: rainHome, away: rainAway },
  'rain-day': { home: rainDayHome, away: rainDayAway },
  snow: { home: snowHome, away: snowAway },
  'snow-day': { home: snowDayHome, away: snowDayAway },
}

export function picture(scene: string, state: 'home' | 'away') {
  return Object.hasOwn(pictures, scene) ? pictures[scene as keyof typeof pictures][state] : null
}
