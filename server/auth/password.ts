import { base64url } from '../lib/crypto'

/*
 * パスワードの保存。PBKDF2-SHA256、塩は 16 バイト。
 * 回数は 20,000：Workers の無料枠の CPU（1回 10ms）に収めるため（2026-12-16 に Node で約 4ms を測った）。
 * 回数を下げた分は、続けて失敗したら止める仕組み（routes.ts）で補う。
 * 形：pbkdf2$<回数>$<塩>$<ハッシュ>（回数を後で上げても、古い形を読める）
 */
const ITERATIONS = 20_000

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  )
  return new Uint8Array(bits)
}

function fromBase64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0))
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await derive(password, salt, ITERATIONS)
  return `pbkdf2$${ITERATIONS}$${base64url(salt)}$${base64url(hash)}`
}

/** 保存した形と照らす。stored が無い（その ID の人がいない）ときも、同じだけ計算して時間をそろえる */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [kind, n, saltS, hashS] = (stored ?? '').split('$')
  const ok = kind === 'pbkdf2' && Number(n) > 0 && Boolean(saltS) && Boolean(hashS)
  const salt = ok ? fromBase64url(saltS) : new Uint8Array(16)
  const got = await derive(password, salt, ok ? Number(n) : ITERATIONS)
  if (!ok) return false
  const want = fromBase64url(hashS)
  if (want.length !== got.length) return false
  let diff = 0
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i]
  return diff === 0
}
