/* 合言葉づくりとハッシュ。Workers と Node（テスト）の両方にある Web Crypto だけを使う */

export function base64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 推測できない合言葉（既定は 32 バイト） */
export function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)))
}

/** DB に入れる合言葉のハッシュ。秘密の値（pepper）を混ぜるので、DB が漏れても合言葉は作れない */
export async function hashToken(pepper: string, token: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token))
  return base64url(new Uint8Array(sig))
}

/** PKCE の code_challenge（S256） */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(new Uint8Array(digest))
}

export const nowSec = () => Math.floor(Date.now() / 1000)
