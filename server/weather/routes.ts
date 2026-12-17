import { type Context, Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { AREAS } from './areas'

/*
 * 天気（4-3）。提供元は Open-Meteo の無料の API（2026-12-17 に https://open-meteo.com/en/terms を確かめた：
 * 非商用〈広告・課金の無い個人のアプリ〉なら無料・鍵なし、1日 1万回まで、出典の表示〈CC BY 4.0〉が要る）。
 * - 送るのは都道府県庁の所在地の座標だけ（家族の住所や位置は送らない）
 * - 予報は地域ごとに3時間控え、問い合わせを減らす。取れないときは控えの古い物か「取れませんでした」
 */
export const weather = new Hono<AppEnv>()
weather.use('*', requireUser, requireMember)

type C = Context<AppEnv>

/** 今の天気（ホームの演出）にも使うので、1時間で取り直す（地域ごとに1日 24回ほど） */
const CACHE_SEC = 3600
/** 控えが古すぎるときは使わない */
const MAX_STALE_SEC = 24 * 3600

export type DayForecast = {
  date: string
  /** WMO の天気の番号 */
  code: number
  max: number | null
  min: number | null
  /** 降水確率（%） */
  pop: number | null
}

/** 今の天気（ホームの背景と演出に使う） */
export type CurrentWeather = { code: number; isDay: boolean }

export type Forecast = { days: DayForecast[]; current: CurrentWeather | null }

type OpenMeteo = {
  current?: { weather_code?: number; is_day?: number }
  daily?: {
    time?: string[]
    weather_code?: number[]
    temperature_2m_max?: (number | null)[]
    temperature_2m_min?: (number | null)[]
    precipitation_probability_max?: (number | null)[]
  }
}

function parse(body: OpenMeteo): Forecast | null {
  const d = body.daily
  if (!d?.time || !d.weather_code) return null
  const c = body.current
  const current =
    c && typeof c.weather_code === 'number' ? { code: c.weather_code, isDay: c.is_day !== 0 } : null
  return {
    current,
    days: d.time.map((date, i) => ({
      date,
      code: d.weather_code?.[i] ?? -1,
      max: d.temperature_2m_max?.[i] ?? null,
      min: d.temperature_2m_min?.[i] ?? null,
      pop: d.precipitation_probability_max?.[i] ?? null,
    })),
  }
}

/*
 * 控えの形：日ごとの配列は `area` の行に、今の天気は `now:<area>` の行に分けて持つ。
 * 仮公開と本番は同じ D1 を使うので、前の版が読む `area` の行は配列のままにしておく。
 */
const nowKey = (area: string) => `now:${area}`

type Row = { at: number; body: string }

function readCurrent(row: Row | null, now: number): CurrentWeather | null {
  if (!row || now - row.at >= MAX_STALE_SEC) return null
  return JSON.parse(row.body) as CurrentWeather | null
}

/** 地域の予報（控えが新しければ控え。外部が失敗したら、24時間までの控え） */
export async function forecastOf(
  db: D1Database,
  area: string,
  now: number,
): Promise<Forecast | null> {
  const a = AREAS[area]
  if (!a) return null
  const sql = 'SELECT fetched_at AS at, body FROM weather_cache WHERE area = ?'
  const [cached, cachedNow] = await Promise.all([
    db.prepare(sql).bind(area).first<Row>(),
    db.prepare(sql).bind(nowKey(area)).first<Row>(),
  ])
  const fromCache = (): Forecast | null =>
    cached
      ? { days: JSON.parse(cached.body) as DayForecast[], current: readCurrent(cachedNow, now) }
      : null
  // 両方の行が新しいときだけ控えを使う（前の版が配列の行だけを新しくしたとき、今の天気を古いまま使わない）
  if (cached && now - cached.at < CACHE_SEC && cachedNow && now - cachedNow.at < CACHE_SEC)
    return fromCache()
  try {
    const url =
      'https://api.open-meteo.com/v1/forecast' +
      `?latitude=${a.lat}&longitude=${a.lon}` +
      '&current=weather_code,is_day' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=Asia%2FTokyo&forecast_days=3'
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (!res.ok) throw new Error(`天気の取得が ${res.status}`)
    const forecast = parse((await res.json()) as OpenMeteo)
    if (!forecast) throw new Error('天気の形が違う')
    const upsert = db.prepare(
      `INSERT INTO weather_cache (area, fetched_at, body) VALUES (?, ?, ?)
       ON CONFLICT(area) DO UPDATE SET fetched_at = excluded.fetched_at, body = excluded.body`,
    )
    await db.batch([
      upsert.bind(area, now, JSON.stringify(forecast.days)),
      upsert.bind(nowKey(area), now, JSON.stringify(forecast.current)),
    ])
    return forecast
  } catch (e) {
    console.warn('天気を取れませんでした', e)
    if (cached && now - cached.at < MAX_STALE_SEC) return fromCache()
    return null
  }
}

async function areaOf(c: C) {
  const r = await c.env.DB.prepare('SELECT area FROM weather_settings WHERE family_id = ?')
    .bind(c.get('me').familyId)
    .first<{ area: string }>()
  return r?.area ?? null
}

weather.get('/', async (c) => {
  c.header('Cache-Control', 'no-store')
  const area = await areaOf(c)
  if (!area) return c.json({ area: null, days: null, current: null })
  const f = await forecastOf(c.env.DB, area, nowSec())
  return c.json({
    area,
    areaName: AREAS[area]?.name ?? '',
    days: f?.days ?? null,
    current: f?.current ?? null,
  })
})

weather.get('/areas', (c) =>
  c.json({ areas: Object.entries(AREAS).map(([code, a]) => ({ code, name: a.name })) }),
)

weather.put('/area', async (c) => {
  if (c.get('me').role === 'child')
    return c.json(
      { error: { code: 'forbidden', message: '地域を変えられるのは大人だけです' } },
      403,
    )
  const body = await c.req.json().catch(() => ({}))
  const area = body.area
  if (typeof area !== 'string' || !AREAS[area])
    return c.json({ error: { code: 'bad_request', message: '地域を選んでください' } }, 400)
  await c.env.DB.prepare(
    `INSERT INTO weather_settings (family_id, area, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(family_id) DO UPDATE SET area = excluded.area, updated_at = excluded.updated_at`,
  )
    .bind(c.get('me').familyId, area, nowSec())
    .run()
  return c.json({ area })
})
