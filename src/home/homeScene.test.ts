import { homeScene, isNightHour, sceneOf } from './weatherScene'

describe('ホームの背景', () => {
  it.each([
    [0, 4, 'night'],
    [0, 5, 'day'],
    [1, 15, 'day'],
    [2, 16, 'sunset'],
    [0, 18, 'sunset'],
    [0, 19, 'night'],
    [3, 17, 'cloudy'],
    [45, 21, 'overcast'],
    [61, 10, 'rain-day'],
    [95, 15, 'rain-day'],
    [65, 23, 'rain'],
    [85, 10, 'snow-day'],
    [71, 21, 'snow'],
  ] as const)('天気コード %i、%i時の背景は %s', (code, hour, expected) => {
    expect(homeScene(sceneOf(code, isNightHour(hour)), hour)).toBe(expected)
  })
})
