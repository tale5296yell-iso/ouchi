import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'

const ME = {
  user: { id: 'u1', email: 'a@example.com', displayName: 'いそ' },
  isAdmin: true,
  member: null,
}

describe('ログイン', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'))
  afterEach(() => vi.unstubAllGlobals())

  it('ログインしていなければ、Google でログインのボタンを出す', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))
    render(<App />)
    const link = await screen.findByRole('link', { name: 'Google でログイン' })
    expect(link).toHaveAttribute('href', '/api/auth/login')
  })

  it('招待されていないと戻ってきたら、そう伝える', async () => {
    window.history.replaceState(null, '', '/?login_error=not_invited')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('まだ家族に招待されていません')
  })

  it('サーバーにつながらなければ、そう出す', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    render(<App />)
    expect(await screen.findByText(/サーバーにつながりませんでした/)).toBeInTheDocument()
  })

  it('ログアウトすると、ログインの画面に戻る', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/life')
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(ME))
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'ログアウト' }))
    expect(await screen.findByRole('link', { name: 'Google でログイン' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST' }),
    )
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
    expect(screen.getByRole('heading', { level: 1, name: 'Todo' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'Todo' })).toHaveAttribute('aria-current', 'page')
  })

  it('知らないパスはホームを出す', async () => {
    window.history.replaceState(null, '', '/nai')
    render(<App />)
    expect(await screen.findByRole('heading', { level: 1, name: 'ホーム' })).toBeInTheDocument()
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
