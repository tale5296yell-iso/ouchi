import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { App } from '@/App'
import { route } from '@/test/route'

const USER = { id: 'u1', loginId: 'iso', displayName: 'いそ' }
const MEMBER = {
  id: 'm1',
  role: 'admin',
  displayName: 'いそ',
  color: '#3a7bd5',
  shortLabel: 'い',
  family: { id: 'f1', name: 'いその家' },
}
const unauthorized = () => new Response('{}', { status: 401 })

describe('家族の画面', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'))
  afterEach(() => vi.unstubAllGlobals())

  it('最初の家族を作ると、そのままアプリに入る', async () => {
    const user = userEvent.setup()
    let made = false
    const calls = route({
      'GET /api/me': () =>
        made ? Response.json({ user: USER, isAdmin: true, member: MEMBER }) : unauthorized(),
      'GET /api/auth/status': () => Response.json({ setupNeeded: true }),
      'POST /api/auth/setup': () => {
        made = true
        return Response.json({ ok: true }, { status: 201 })
      },
    })
    render(<App />)
    await user.type(await screen.findByLabelText('家族の名前'), 'いその家')
    await user.type(screen.getByLabelText('ログイン ID'), 'iso')
    await user.type(screen.getByLabelText('パスワード'), 'iso-password-1')
    await user.type(screen.getByLabelText('名前'), 'いそ')
    await user.type(screen.getByLabelText('1文字'), 'い')
    await user.click(screen.getByRole('button', { name: '作る' }))
    expect(await screen.findByText(/いその家/)).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/auth/setup')?.body).toMatchObject({
      familyName: 'いその家',
      loginId: 'iso',
      displayName: 'いそ',
      shortLabel: 'い',
      color: '#3a7bd5',
    })
  })

  it('招待のリンクを開くと、家族の名前を出し、入ると URL から合言葉を消す', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/join?invite=tok')
    let joined = false
    route({
      'GET /api/me': () =>
        joined
          ? Response.json({ user: USER, isAdmin: false, member: { ...MEMBER, role: 'adult' } })
          : unauthorized(),
      'GET /api/auth/invite?token=tok': () => Response.json({ familyName: 'いその家' }),
      'POST /api/auth/join': () => {
        joined = true
        return Response.json({ ok: true }, { status: 201 })
      },
    })
    render(<App />)
    expect(await screen.findByText(/「いその家」に招待されています/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('ログイン ID'), 'hana')
    await user.type(screen.getByLabelText('パスワード'), 'hana-password-1')
    await user.type(screen.getByLabelText('名前'), 'はな')
    await user.type(screen.getByLabelText('1文字'), 'は')
    await user.click(screen.getByRole('button', { name: '家族に入る' }))
    expect(await screen.findByRole('heading', { level: 1, name: /^ホーム/ })).toBeInTheDocument()
    expect(window.location.search).toBe('')
  })

  it('使えない招待のリンクは、そう伝える', async () => {
    window.history.replaceState(null, '', '/join?invite=old')
    route({
      'GET /api/me': unauthorized,
      'GET /api/auth/invite?token=old': () => new Response('{}', { status: 404 }),
    })
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('使用済みか期限切れ')
  })

  it('暮らしのタブで、管理者は招待のリンクを作れる', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/life/settings')
    route({
      'GET /api/me': () => Response.json({ user: USER, isAdmin: true, member: MEMBER }),
      'GET /api/family': () =>
        Response.json({
          family: { id: 'f1', name: 'いその家' },
          members: [{ ...MEMBER, hasAccount: true }],
        }),
      'GET /api/family/invitations': () => Response.json({ invitations: [] }),
      'POST /api/family/invitations': () =>
        Response.json({ id: 'i1', url: 'https://x/join?invite=t', expiresAt: 0 }),
    })
    render(<App />)
    expect(await screen.findByText('管理者')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '招待のリンクを作る' }))
    expect(await screen.findByText('https://x/join?invite=t')).toBeInTheDocument()
  })
})
