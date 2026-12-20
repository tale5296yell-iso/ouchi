import { base64url } from '../lib/crypto'

/*
 * Web Push の送信（外部のライブラリを使わず、Web Crypto だけで書く）
 * - 中身の暗号化：RFC 8291（aes128gcm、RFC 8188）
 * - 送り手の証明：RFC 8292（VAPID。ES256 の JWT）
 * Worker の CPU（無料枠は1回 10ms）に収まるよう、1回の送信は ECDH・HKDF・AES-GCM・署名を1回ずつだけ。
 */

const enc = new TextEncoder()

export function fromBase64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0))
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let i = 0
  for (const p of parts) {
    out.set(p, i)
    i += p.length
  }
  return out
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    bytes * 8,
  )
  return new Uint8Array(bits)
}

/** RFC 8291 の暗号化。受け手の公開鍵（p256dh）と auth で、本文を1つのレコードにする */
export async function encryptPayload(
  payload: Uint8Array,
  p256dh: string,
  auth: string,
  /* テスト用：送り手の鍵と塩を決める */
  fixed?: { senderKeys: CryptoKeyPair; salt: Uint8Array },
): Promise<Uint8Array> {
  const uaPublic = fromBase64url(p256dh)
  const authSecret = fromBase64url(auth)
  const sender =
    fixed?.senderKeys ??
    ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair)
  const asPublic = new Uint8Array(
    (await crypto.subtle.exportKey('raw', sender.publicKey)) as ArrayBuffer,
  )
  const uaKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      // Workers の型は public を $public と書くが、実際の名前は public（Web Crypto の決まり）
      { name: 'ECDH', public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      sender.privateKey,
      256,
    ),
  )
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic)
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32)
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)

  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  // 最後のレコードの区切り（0x02）を付ける。詰め物は無し
  const plain = concat(payload, new Uint8Array([2]))
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, plain),
  )

  const rs = new Uint8Array(4)
  new DataView(rs.buffer).setUint32(0, 4096)
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher)
}

/** VAPID の鍵（秘密の値 VAPID_KEY に入れた JWK の文字列） */
export type VapidKey = { jwk: JsonWebKey; publicKey: string }

export function parseVapidKey(secret: string): VapidKey {
  const jwk = JSON.parse(secret) as JsonWebKey
  if (!jwk.x || !jwk.y || !jwk.d) throw new Error('VAPID_KEY の形が違う')
  // 公開鍵は「04 || x || y」の 65 バイト（ブラウザーの applicationServerKey と Authorization の k）
  const publicKey = base64url(
    concat(new Uint8Array([4]), fromBase64url(jwk.x), fromBase64url(jwk.y)),
  )
  return { jwk, publicKey }
}

async function vapidJwt(endpoint: string, key: VapidKey, now: number): Promise<string> {
  const header = base64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = base64url(
    enc.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: now + 12 * 60 * 60,
        // 連絡先。利用者のメールは入れない（このアプリの URL にする）
        sub: 'https://ouchi.kondate-home.workers.dev',
      }),
    ),
  )
  const signer = await crypto.subtle.importKey(
    'jwk',
    { ...key.jwk, key_ops: ['sign'] },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signer,
    enc.encode(`${header}.${claims}`),
  )
  return `${header}.${claims}.${base64url(new Uint8Array(sig))}`
}

export type PushTarget = { endpoint: string; p256dh: string; auth: string }

/** 1つの端末へ送る。戻り値は配信先の HTTP の状態（404・410 はその端末を止める合図） */
export async function sendPush(
  target: PushTarget,
  message: unknown,
  key: VapidKey,
  now: number,
  ttl = 24 * 60 * 60,
): Promise<number> {
  const body = await encryptPayload(enc.encode(JSON.stringify(message)), target.p256dh, target.auth)
  const res = await fetch(target.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${await vapidJwt(target.endpoint, key, now)}, k=${key.publicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: 'normal',
    },
    body,
  })
  return res.status
}
