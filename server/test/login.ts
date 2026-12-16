import { app } from '../index'
import { testD1 } from './d1'

/* ログインを通すテストの補助 */
export const APP = 'https://ouchi.kondate-home.workers.dev'

export type TestEnv = ReturnType<typeof setup>['env']

export function setup() {
  const { d1, db } = testD1()
  return { env: { DB: d1, SESSION_PEPPER: 'pepper' }, db }
}

/** 応答の Set-Cookie から、セッションの Cookie を「名前=値」で取り出す（無ければ空） */
export function sessionCookieOf(res: Response): string {
  const sc = res.headers.getSetCookie().find((s) => s.startsWith('__Host-ouchi_session='))
  return sc ? (sc.split(';')[0] ?? '') : ''
}

export function api(env: TestEnv, cookie: string, path: string, method = 'GET', body?: unknown) {
  return app.request(
    `${APP}/api${path}`,
    {
      method,
      headers: { cookie, origin: APP, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  )
}

export const ADMIN = {
  loginId: 'iso',
  password: 'iso-password-1',
  displayName: 'いそ',
  color: '#3a7bd5',
  shortLabel: 'い',
}
export const SPOUSE = {
  loginId: 'hana',
  password: 'hana-password-1',
  displayName: 'はな',
  color: '#e0607e',
  shortLabel: 'は',
}

/** 最初の家族と管理者を作り、管理者のセッションの Cookie を返す */
export async function setupFamily(env: TestEnv) {
  const res = await api(env, '', '/auth/setup', 'POST', { ...ADMIN, familyName: 'いその家' })
  expect(res.status).toBe(201)
  return sessionCookieOf(res)
}

export async function login(env: TestEnv, loginId: string, password: string) {
  const res = await api(env, '', '/auth/login', 'POST', { loginId, password })
  return { res, cookie: sessionCookieOf(res) }
}

/** 管理者が招待のリンクを作り、その合言葉を返す */
export async function invite(env: TestEnv, admin: string, body: Record<string, unknown> = {}) {
  const res = await api(env, admin, '/family/invitations', 'POST', { role: 'adult', ...body })
  expect(res.status).toBe(201)
  const { url } = (await res.json()) as { url: string }
  expect(new URL(url).pathname).toBe('/join')
  return new URL(url).searchParams.get('invite') ?? ''
}

export async function join(env: TestEnv, token: string, account = SPOUSE) {
  const res = await api(env, '', '/auth/join', 'POST', { ...account, token })
  return { res, cookie: sessionCookieOf(res) }
}
