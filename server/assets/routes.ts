import { Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { picture } from './pictures'

/*
 * 家と車の画像（PR 2-6、requirements.md の 4.10、security-privacy-cost.md）。
 * - 自宅と車の絵なので、ログインして家族に入った人にだけ返す（静的なファイルとして配らない）
 * - 天気別の全景は Worker に同梱。従来の画面には非公開の R2 から home.png・away.png を返す
 * - 端末や途中の共有のキャッシュに残さない（private, no-store）
 * 従来の画像を求められ、R2 がまだつながっていないときは 503。
 */
export const assets = new Hono<AppEnv>()
assets.use('*', requireUser, requireMember)

const KEYS = { home: 'home.png', away: 'away.png' } as const
const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
}

assets.get('/home-image', async (c) => {
  const state = c.req.query('state')
  if (state !== 'home' && state !== 'away') {
    return c.json({ error: { code: 'bad_request', message: '画像の種類を確かめてください' } }, 400)
  }
  const scene = c.req.query('scene')
  if (scene !== undefined) {
    const image = picture(scene, state)
    if (!image) {
      return c.json(
        { error: { code: 'bad_request', message: '画像の種類を確かめてください' } },
        400,
      )
    }
    return new Response(image, { headers: { ...PRIVATE_HEADERS, 'Content-Type': 'image/webp' } })
  }
  const bucket = c.env.PRIVATE_ASSETS
  const obj = bucket ? await bucket.get(KEYS[state]) : null
  if (!obj) {
    return c.json(
      { error: { code: 'not_configured', message: '家の画像の準備ができていません' } },
      503,
      { 'Cache-Control': 'no-store' },
    )
  }
  return new Response(obj.body, { headers: { ...PRIVATE_HEADERS, 'Content-Type': 'image/png' } })
})

/**
 * 見本の飾りの絵（段階U。docs/design/assets/details.png から切り出した天気・リュック・クリップボードの3点と、
 * 天気のアイコン8点〈docs/design/assets/weather/〉）。
 * 自宅の絵ではないが、資料一式を外に出さない決まり（docs/design/README.md）に合わせ、静的なファイルにせず
 * ログインの後だけ R2（art/*.png）から返す。変わらない絵なので、本人の端末にだけ1週間控えてよい
 */
const ART = [
  'weather',
  'backpack',
  'clipboard',
  // 天気のアイコン（docs/design/assets/weather/ の8点を縮めた物。src/home/weatherScene.ts の WEATHER_ICONS）
  'weather-sunny',
  'weather-partly-cloudy',
  'weather-cloudy',
  'weather-rain',
  'weather-snow',
  'weather-thunder',
  'weather-night-clear',
  'weather-night-cloudy',
] as const

assets.get('/art/:name', async (c) => {
  const name = c.req.param('name').replace(/\.png$/, '')
  if (!ART.includes(name as (typeof ART)[number])) {
    return c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)
  }
  const obj = await c.env.PRIVATE_ASSETS?.get(`art/${name}.png`)
  if (!obj) {
    return c.json({ error: { code: 'not_configured', message: '絵の準備ができていません' } }, 503)
  }
  return new Response(obj.body, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'private, max-age=604800',
      'X-Content-Type-Options': 'nosniff',
    },
  })
})
