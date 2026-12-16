import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { App } from '@/App'

const USER = { id: 'u1', email: 'a@example.com', displayName: 'いそ' }
const MEMBER = {
  id: 'm1',
  role: 'admin',
  displayName: 'いそ',
  color: '#3a7bd5',
  shortLabel: 'い',
  family: { id: 'f1', name: 'いその家' },
}

function route(handlers: Record<string, () => Response>) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const key = `${init?.method ?? 'GET'} ${url}`
      const h = handlers[key]
      if (!h) throw new Error(`想定していない呼び出し：${key}`)
      return h()
    }),
  )
  return calls
}

describe('家族の画面', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'))
  afterEach(() => vi.unstubAllGlobals())

  it('家族の無い管理者には、家族を作る画面を出し、作ると読み直す', async () => {
    const user = userEvent.setup()
    let created = false
    const calls = route({
      'GET /api/me': () =>
        Response.json({ user: USER, isAdmin: true, member: created ? MEMBER : null }),
      'POST /api/family': () => {
        created = true
        return Response.json({ id: 'f1' }, { status: 201 })
      },
    })
    render(<App />)
    await user.type(await screen.findByLabelText('家族の名前'), 'いその家')
    await user.click(screen.getByRole('button', { name: '作る' }))
    expect(await screen.findByText('いその家')).toBeInTheDocument()
    const post = calls.find((c) => c.init?.method === 'POST')
    expect(JSON.parse(String(post?.init?.body))).toMatchObject({
      name: 'いその家',
      displayName: 'いそ',
      shortLabel: 'い',
      color: '#3a7bd5',
    })
  })

  it('暮らしのタブに家族の一覧が出て、管理者は招待のリンクを作れる', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/life')
    route({
      'GET /api/me': () => Response.json({ user: USER, isAdmin: true, member: MEMBER }),
      'GET /api/family': () =>
        Response.json({
          family: { id: 'f1', name: 'いその家' },
          members: [{ ...MEMBER, hasAccount: true }],
        }),
      'GET /api/family/invitations': () => Response.json({ invitations: [] }),
      'POST /api/family/invitations': () =>
        Response.json({ id: 'i1', url: 'https://x/api/auth/login?invite=t', expiresAt: 0 }),
    })
    render(<App />)
    expect(await screen.findByText('管理者')).toBeInTheDocument()
    await user.type(screen.getByLabelText('相手のメールアドレス'), 'spouse@example.com')
    await user.click(screen.getByRole('button', { name: '招待のリンクを作る' }))
    expect(await screen.findByText('https://x/api/auth/login?invite=t')).toBeInTheDocument()
  })
})
