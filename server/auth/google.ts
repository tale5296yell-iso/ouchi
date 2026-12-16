/*
 * Google の OpenID Connect（openid・email・profile だけ）。
 * 公式で確かめた事実（2026-12-16）：この3つだけなら、OAuth のアプリは「テスト中」のままでよく、
 * テストの利用者の登録も、Google の確認の手続きも要らない（docs/plans/security-privacy-cost.md の0章）。
 */
export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com']

export function authorizeUrl(p: {
  clientId: string
  redirectUri: string
  state: string
  nonce: string
  codeChallenge: string
}): string {
  const q = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: p.state,
    nonce: p.nonce,
    code_challenge: p.codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  })
  return `${GOOGLE_AUTH_URL}?${q}`
}

export type GoogleIdentity = { sub: string; email: string; name: string }

export class GoogleLoginError extends Error {}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const part = jwt.split('.')[1]
  if (!part) throw new GoogleLoginError('id_token の形が違う')
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))))
}

/**
 * 認可コードを Google のトークンの窓口で引き換え、本人の情報を取り出す。
 * id_token は Google の窓口から TLS で直接受け取るので、署名の検証は省き（OpenID Connect Core 3.1.3.7）、
 * 発行元・宛先・期限・nonce・メールの確認済みを確かめる（Worker の CPU の 10ms を守るため）。
 */
export async function exchangeCode(p: {
  clientId: string
  clientSecret: string
  redirectUri: string
  code: string
  codeVerifier: string
  nonce: string
  now: number
}): Promise<GoogleIdentity> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: p.clientId,
      client_secret: p.clientSecret,
      redirect_uri: p.redirectUri,
      grant_type: 'authorization_code',
      code: p.code,
      code_verifier: p.codeVerifier,
    }),
  })
  if (!res.ok) throw new GoogleLoginError(`トークンの窓口が ${res.status}`)
  const body = (await res.json()) as { id_token?: string }
  if (!body.id_token) throw new GoogleLoginError('id_token が無い')

  const c = decodeJwtPayload(body.id_token)
  if (!ISSUERS.includes(String(c.iss))) throw new GoogleLoginError('発行元が違う')
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud]
  if (!aud.includes(p.clientId)) throw new GoogleLoginError('宛先が違う')
  if (typeof c.exp !== 'number' || c.exp <= p.now) throw new GoogleLoginError('期限切れ')
  if (c.nonce !== p.nonce) throw new GoogleLoginError('nonce が違う')
  if (c.email_verified !== true || typeof c.email !== 'string') {
    throw new GoogleLoginError('メールが確かめられていない')
  }
  if (typeof c.sub !== 'string' || !c.sub) throw new GoogleLoginError('sub が無い')
  const name = typeof c.name === 'string' && c.name ? c.name : c.email.split('@')[0]
  return { sub: c.sub, email: c.email.toLowerCase(), name }
}
