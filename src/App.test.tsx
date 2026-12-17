import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'
import { route } from './test/route'

const ME = {
  user: { id: 'u1', loginId: 'iso', displayName: 'いそ' },
  isAdmin: true,
  member: null,
}

const unauthorized = () => new Response('{}', { status: 401 })

describe('ログイン', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'))
  afterEach(() => vi.unstubAllGlobals())

  it('ID とパスワードでログインすると、アプリに入る', async () => {
    const user = userEvent.setup()
    let signedIn = false
    const calls = route({
      'GET /api/me': () => (signedIn ? Response.json(ME) : unauthorized()),
      'GET /api/auth/status': () => Response.json({ setupNeeded: false }),
      'POST /api/auth/login': () => {
        signedIn = true
        return Response.json({ ok: true })
      },
    })
    render(<App />)
    await user.type(await screen.findByLabelText('ログイン ID'), 'iso')
    await user.type(screen.getByLabelText('パスワード'), 'iso-password-1')
    await user.click(screen.getByRole('button', { name: 'ログイン' }))
    expect(await screen.findByRole('heading', { level: 1, name: /^ホーム/ })).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/auth/login')?.body).toEqual({
      loginId: 'iso',
      password: 'iso-password-1',
    })
  })

  it('ID かパスワードが違えば、サーバーの文を出す', async () => {
    const user = userEvent.setup()
    route({
      'GET /api/me': unauthorized,
      'GET /api/auth/status': () => Response.json({ setupNeeded: false }),
      'POST /api/auth/login': () =>
        Response.json({ error: { message: 'ID かパスワードが違います' } }, { status: 401 }),
    })
    render(<App />)
    await user.type(await screen.findByLabelText('ログイン ID'), 'iso')
    await user.type(screen.getByLabelText('パスワード'), 'wrong-pass')
    await user.click(screen.getByRole('button', { name: 'ログイン' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('ID かパスワードが違います')
  })

  it('家族がまだ無ければ、最初の家族を作る画面を出す', async () => {
    route({
      'GET /api/me': unauthorized,
      'GET /api/auth/status': () => Response.json({ setupNeeded: true }),
    })
    render(<App />)
    expect(await screen.findByLabelText('家族の名前')).toBeInTheDocument()
  })

  it('サーバーにつながらなければ、そう出す', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    render(<App />)
    expect(await screen.findByText(/サーバーにつながりませんでした/)).toBeInTheDocument()
  })

  it('ログアウトすると、ログインの画面に戻る', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/life')
    let signedIn = true
    route({
      'GET /api/me': () => (signedIn ? Response.json(ME) : unauthorized()),
      'GET /api/family': () =>
        Response.json({ family: { id: 'f1', name: 'いその家' }, members: [] }),
      'GET /api/auth/status': () => Response.json({ setupNeeded: false }),
      'POST /api/auth/logout': () => {
        signedIn = false
        return Response.json({ ok: true })
      },
    })
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'ログアウト' }))
    expect(await screen.findByRole('button', { name: 'ログイン' })).toBeInTheDocument()
  })
})

describe('タブ', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(ME)),
    )
    window.history.replaceState(null, '', '/')
    localStorage.clear()
    document.documentElement.dataset.textSize = '16'
  })
  afterEach(() => vi.unstubAllGlobals())

  it('5つのタブがあり、押すとその画面と URL に変わる', async () => {
    const user = userEvent.setup()
    render(<App />)
    const nav = await screen.findByRole('navigation', { name: 'タブ' })
    for (const name of ['ホーム', '予定', 'Todo', 'こんだて', '暮らし']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument()
    }
    await user.click(within(nav).getByRole('link', { name: 'Todo' }))
    expect(window.location.pathname).toBe('/todo')
    expect(screen.getByRole('heading', { level: 1, name: 'やること' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'Todo' })).toHaveAttribute('aria-current', 'page')
  })

  it('知らないパスはホームを出す', async () => {
    window.history.replaceState(null, '', '/nai')
    render(<App />)
    expect(await screen.findByRole('heading', { level: 1, name: /^ホーム/ })).toBeInTheDocument()
  })

  it('暮らしで文字の大きさを 17px にすると、全体に当たり、覚える', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/life')
    render(<App />)
    await user.click(await screen.findByRole('radio', { name: /大きめ（17px）/ }))
    expect(document.documentElement.dataset.textSize).toBe('17')
    expect(localStorage.getItem('ouchi:text-size')).toBe('17')
  })
})
