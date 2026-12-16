import { dispatchDue } from './push/routes'
import { encryptPayload, fromBase64url, parseVapidKey, sendPush } from './push/webpush'
import { api, invite, join, setup, setupFamily } from './test/login'

/* Web Push の試し（server/push/） */

const b64u = (b: Uint8Array) => Buffer.from(b).toString('base64url')

/** ブラウザーの側の鍵（受け手） */
async function receiver() {
  const keys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer)
  const auth = crypto.getRandomValues(new Uint8Array(16))
  return { keys, p256dh: b64u(pub), auth: b64u(auth), authBytes: auth, pub }
}

/** RFC 8291 の復号（ブラウザーがすること）。暗号化が正しいかを確かめる */
async function decrypt(body: Uint8Array, r: Awaited<ReturnType<typeof receiver>>) {
  const salt = body.slice(0, 16)
  const idlen = body[20] ?? 0
  const asPublic = body.slice(21, 21 + idlen)
  const cipher = body.slice(21 + idlen)
  const asKey = await crypto.subtle.importKey(
    'raw',
    asPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const secret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      r.keys.privateKey,
      256,
    ),
  )
  const hk = async (s: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) => {
    const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
    return new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info }, k, n * 8),
    )
  }
  const te = new TextEncoder()
  const ikm = await hk(
    r.authBytes,
    secret,
    new Uint8Array([...te.encode('WebPush: info\0'), ...r.pub, ...asPublic]),
    32,
  )
  const cek = await hk(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hk(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12)
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aes, cipher),
  )
  expect(plain[plain.length - 1]).toBe(2)
  return new TextDecoder().decode(plain.slice(0, -1))
}

async function vapidSecret() {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const jwk = (await crypto.subtle.exportKey('jwk', kp.privateKey)) as JsonWebKey
  return {
    secret: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }),
    kp,
  }
}

describe('暗号化と送り手の証明', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('受け手の鍵で元の本文に戻せる（RFC 8291）', async () => {
    const r = await receiver()
    const body = await encryptPayload(
      new TextEncoder().encode('{"body":"テスト"}'),
      r.p256dh,
      r.auth,
    )
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096)
    expect(await decrypt(body, r)).toBe('{"body":"テスト"}')
  })

  it('VAPID の JWT は公開鍵で確かめられ、宛先の origin と利用者のメールの無い sub を持つ', async () => {
    const { secret, kp } = await vapidSecret()
    const key = parseVapidKey(secret)
    const r = await receiver()
    let req: { url: string; init: RequestInit } | null = null
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        req = { url, init }
        return new Response(null, { status: 201 })
      }),
    )
    const status = await sendPush(
      { endpoint: 'https://push.example.com/send/abc', p256dh: r.p256dh, auth: r.auth },
      { body: 'x' },
      key,
      1_800_000_000,
    )
    expect(status).toBe(201)
    const headers = (req as unknown as { init: RequestInit }).init.headers as Record<string, string>
    expect(headers['Content-Encoding']).toBe('aes128gcm')
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(headers.Authorization ?? '')
    expect(m?.[2]).toBe(key.publicKey)
    const [h, c, s] = (m?.[1] ?? '').split('.') as [string, string, string]
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      kp.publicKey,
      fromBase64url(s),
      new TextEncoder().encode(`${h}.${c}`),
    )
    expect(ok).toBe(true)
    const claims = JSON.parse(Buffer.from(c, 'base64url').toString())
    expect(claims.aud).toBe('https://push.example.com')
    expect(claims.sub).toBe('https://ouchi.kondate-home.workers.dev')
  })
})

describe('試しの通知', () => {
  afterEach(() => vi.unstubAllGlobals())

  async function ready() {
    const s = setup()
    const { secret } = await vapidSecret()
    const env = { ...s.env, VAPID_KEY: secret }
    const admin = await setupFamily(env)
    const r = await receiver()
    const sent: string[] = []
    let reply = 201
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        sent.push(url)
        return new Response(null, { status: reply })
      }),
    )
    const reg = await api(env, admin, '/push/devices', 'POST', {
      endpoint: 'https://push.example.com/send/me',
      keys: { p256dh: r.p256dh, auth: r.auth },
      label: 'Android',
    })
    expect(reg.status).toBe(201)
    return { ...s, env, admin, sent, setReply: (n: number) => (reply = n) }
  }

  it('今すぐ送ると、登録した端末に1回届き、送信済みになる', async () => {
    const { env, admin, sent } = await ready()
    const res = await api(env, admin, '/push/test', 'POST', { delay: 0 })
    expect(await res.json()).toMatchObject({ duplicate: false })
    expect(sent).toEqual(['https://push.example.com/send/me'])
    const jobs = (await (await api(env, admin, '/push/jobs')).json()) as {
      jobs: { status: string }[]
    }
    expect(jobs.jobs[0]?.status).toBe('sent')
  })

  it('同じ dedupe_key は2回入らず、2回目は送らない', async () => {
    const { env, admin, sent } = await ready()
    await api(env, admin, '/push/test', 'POST', { delay: 0, dedupeKey: 'same' })
    const again = await api(env, admin, '/push/test', 'POST', { delay: 0, dedupeKey: 'same' })
    expect(await again.json()).toMatchObject({ duplicate: true })
    expect(sent).toHaveLength(1)
  })

  it('送る前に取り消すと、時刻が来ても送らない', async () => {
    const { env, admin, sent } = await ready()
    const res = await api(env, admin, '/push/test', 'POST', { delay: 60 })
    const { id } = (await res.json()) as { id: string }
    expect(sent).toHaveLength(0)
    expect((await api(env, admin, `/push/test/${id}/cancel`, 'POST')).status).toBe(200)
    expect(await dispatchDue(env, Math.floor(Date.now() / 1000) + 120)).toBe(0)
    expect(sent).toHaveLength(0)
    // 2回目の取り消しは 409
    expect((await api(env, admin, `/push/test/${id}/cancel`, 'POST')).status).toBe(409)
  })

  it('時刻が来たら Cron が送り、Cron と今すぐが重なっても1回だけ', async () => {
    const { env, admin, sent } = await ready()
    await api(env, admin, '/push/test', 'POST', { delay: 60 })
    const later = Math.floor(Date.now() / 1000) + 61
    await Promise.all([dispatchDue(env, later), dispatchDue(env, later)])
    expect(sent).toHaveLength(1)
  })

  it('配信先が 410 を返したら、その端末を止め、送信は失敗にする', async () => {
    const { env, admin, setReply, db } = await ready()
    setReply(410)
    await api(env, admin, '/push/test', 'POST', { delay: 0 })
    expect(db.prepare('SELECT disabled_at IS NOT NULL AS off FROM devices').get()).toEqual({
      off: 1,
    })
    expect(db.prepare('SELECT status FROM notification_jobs').get()).toEqual({ status: 'failed' })
  })

  it('ほかの人の通知は取り消せず、端末も見えない', async () => {
    const { env, admin } = await ready()
    const res = await api(env, admin, '/push/test', 'POST', { delay: 60 })
    const { id } = (await res.json()) as { id: string }
    const { cookie: spouse } = await join(env, await invite(env, admin))
    expect((await api(env, spouse, `/push/test/${id}/cancel`, 'POST')).status).toBe(409)
    const list = (await (await api(env, spouse, '/push/devices')).json()) as { devices: unknown[] }
    expect(list.devices).toEqual([])
  })

  it('ログインしていなければ使えない', async () => {
    const { env } = await ready()
    expect((await api(env, '', '/push/test', 'POST', { delay: 0 })).status).toBe(401)
  })
})
