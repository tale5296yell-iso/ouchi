import { readFileSync } from 'node:fs'

import { api, setup, setupFamily } from './test/login'

/* 家と車の画像（server/assets/routes.ts）：家族だけに、Worker の全景か R2 の従来の絵を返す */

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

function fakeBucket(keys: string[]) {
  return {
    get: async (key: string) =>
      keys.includes(key) ? { body: new Blob([PNG, new TextEncoder().encode(key)]).stream() } : null,
  } as unknown as R2Bucket
}

describe('家と車の画像', () => {
  it('全景もログインと家族の両方が必要', async () => {
    const { env, db } = setup()
    const admin = await setupFamily(env)
    const path = '/assets/home-image?state=home&scene=day'
    expect((await api(env, '', path)).status).toBe(401)
    db.exec('UPDATE members SET deleted_at = 1')
    expect((await api(env, admin, path)).status).toBe(403)
  })

  it('全景は天気と車の有無が一致する WebP だけを、キャッシュさせずに返す', async () => {
    const { env } = setup()
    const admin = await setupFamily(env)
    for (const scene of [
      'day',
      'night',
      'sunset',
      'cloudy',
      'overcast',
      'rain',
      'rain-day',
      'snow',
      'snow-day',
    ]) {
      for (const state of ['home', 'away']) {
        const res = await api(env, admin, `/assets/home-image?state=${state}&scene=${scene}`)
        expect(res.status).toBe(200)
        expect(res.headers.get('content-type')).toBe('image/webp')
        expect(res.headers.get('cache-control')).toBe('private, no-store')
        expect(res.headers.get('x-content-type-options')).toBe('nosniff')
        const bytes = Buffer.from(await res.arrayBuffer())
        expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
        expect(bytes.equals(readFileSync(`server/assets/scenes/${scene}-${state}.webp.bin`))).toBe(
          true,
        )
      }
    }
  })

  it('全景の指定が不正なら従来の絵も返さない', async () => {
    const { env } = setup()
    const admin = await setupFamily(env)
    for (const query of [
      'state=home&scene=',
      'state=away&scene=../x',
      'state=away&scene=constructor',
      'state=other&scene=day',
    ]) {
      expect((await api(env, admin, `/assets/home-image?${query}`)).status).toBe(400)
    }
  })

  it('ログインしていなければ 401 で、画像の中身を返さない', async () => {
    const s = setup()
    const env = { ...s.env, PRIVATE_ASSETS: fakeBucket(['home.png', 'away.png']) }
    await setupFamily(env)
    for (const state of ['home', 'away']) {
      const res = await api(env, '', `/assets/home-image?state=${state}`)
      expect(res.status).toBe(401)
      expect(res.headers.get('content-type')).not.toContain('image')
      expect(await res.text()).not.toContain('.png')
    }
  })

  it('家族には、指定した方の画像を、キャッシュに残さない形で返す', async () => {
    const s = setup()
    const env = { ...s.env, PRIVATE_ASSETS: fakeBucket(['home.png', 'away.png']) }
    const admin = await setupFamily(env)
    const res = await api(env, admin, '/assets/home-image?state=away')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(new TextDecoder().decode(await res.arrayBuffer())).toContain('away.png')
  })

  it('知らない種類は 400。R2 が無い・画像が無いときは 503', async () => {
    const s = setup()
    const admin = await setupFamily(s.env)
    expect((await api(s.env, admin, '/assets/home-image?state=../x')).status).toBe(400)
    expect((await api(s.env, admin, '/assets/home-image?state=home')).status).toBe(503)
    const env = { ...s.env, PRIVATE_ASSETS: fakeBucket([]) }
    expect((await api(env, admin, '/assets/home-image?state=home')).status).toBe(503)
  })
})

describe('飾りの絵（段階U）', () => {
  it('ログインの後だけ、決まった3点を R2 から返す。ほかの名前は 404', async () => {
    const s = setup()
    const env = { ...s.env, PRIVATE_ASSETS: fakeBucket(['art/weather.png', 'art/backpack.png']) }
    const cookie = await setupFamily(env)
    expect((await api(env, '', '/assets/art/weather.png')).status).toBe(401)
    const ok = await api(env, cookie, '/assets/art/weather.png')
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('image/png')
    expect((await api(env, cookie, '/assets/art/home.png')).status).toBe(404)
    expect((await api(env, cookie, '/assets/art/clipboard.png')).status).toBe(503)
  })
})
