import { app } from '../index'
import { testD1 } from './d1'

/* ログインを通すテストの補助。Google のトークンの窓口は fetch の差し替えで模す */
export const APP = 'https://ouchi.kondate-home.workers.dev'
export const PREVIEW = 'https://pr-9-ouchi.kondate-home.workers.dev'
export const CLIENT_ID = 'cid.apps.googleusercontent.com'

export type TestEnv = ReturnType<typeof setup>['env']

export function setup(adminEmails = 'admin@example.com') {
  const { d1, db } = testD1()
  const env = {
    DB: d1,
    APP_ORIGIN: APP,
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: 'secret',
    SESSION_PEPPER: 'pepper',
    ADMIN_EMAILS: adminEmails,
  }
  return { env, db }
}

/** 応答の Set-Cookie から「名前=値」を取り出して、次の要求の Cookie にする */
export function cookiesOf(res: Response): Record<string, string> {
  const out: Record<string, string> = {}
  for (const sc of res.headers.getSetCookie()) {
    const [pair] = sc.split(';')
    const i = pair.indexOf('=')
    out[pair.slice(0, i)] = pair.slice(i + 1)
  }
  return out
}
export const cookieHeader = (c: Record<string, string>) =>
  Object.entries(c)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')

function idToken(claims: Record<string, unknown>): string {
  const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b({ alg: 'RS256' })}.${b(claims)}.sig`
}

/** Google の画面を通ったことにして、戻り先（callback）の URL を作る。トークンの窓口も模す */
export function googleReturns(
  authorizeLocation: string,
  claims: Partial<Record<string, unknown>> = {},
) {
  const url = new URL(authorizeLocation)
  const nonce = url.searchParams.get('nonce')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        id_token: idToken({
          iss: 'https://accounts.google.com',
          aud: CLIENT_ID,
          exp: Math.floor(Date.now() / 1000) + 300,
          nonce,
          sub: 'google-sub-1',
          email: 'Admin@Example.com',
          email_verified: true,
          name: 'いそ',
          ...claims,
        }),
      }),
    ),
  )
  return `${APP}/api/auth/callback?state=${url.searchParams.get('state')}&code=abc`
}

export async function loginOnApp(env: TestEnv, claims = {}, query = '') {
  const start = await app.request(`${APP}/api/auth/login${query}`, {}, env)
  expect(start.status).toBe(302)
  const location = start.headers.get('location') ?? ''
  expect(location.startsWith('https://accounts.google.com/')).toBe(true)
  const cb = await app.request(
    googleReturns(location, claims),
    { headers: { cookie: cookieHeader(cookiesOf(start)) } },
    env,
  )
  return cb
}
