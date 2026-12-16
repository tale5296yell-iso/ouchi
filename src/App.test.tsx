import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'

describe('App', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('API につながったら、そう出す', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"ok":true}')))
    render(<App />)
    expect(await screen.findByText('サーバーにつながりました')).toBeInTheDocument()
  })

  it('API につながらなかったら、そう出す', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    render(<App />)
    expect(await screen.findByText('サーバーにつながりませんでした')).toBeInTheDocument()
  })
})

describe('タブ', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"ok":true}')))
    window.history.replaceState(null, '', '/')
    localStorage.clear()
    document.documentElement.dataset.textSize = '16'
  })
  afterEach(() => vi.unstubAllGlobals())

  it('5つのタブがあり、押すとその画面と URL に変わる', async () => {
    const user = userEvent.setup()
    render(<App />)
    const nav = screen.getByRole('navigation', { name: 'タブ' })
    for (const name of ['ホーム', '予定', 'Todo', 'こんだて', '暮らし']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument()
    }
    await user.click(within(nav).getByRole('link', { name: 'Todo' }))
    expect(window.location.pathname).toBe('/todo')
    expect(screen.getByRole('heading', { level: 1, name: 'Todo' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'Todo' })).toHaveAttribute('aria-current', 'page')
  })

  it('知らないパスはホームを出す', () => {
    window.history.replaceState(null, '', '/nai')
    render(<App />)
    expect(screen.getByRole('heading', { level: 1, name: 'ホーム' })).toBeInTheDocument()
  })

  it('暮らしで文字の大きさを 17px にすると、全体に当たり、覚える', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/life')
    render(<App />)
    await user.click(screen.getByRole('radio', { name: /大きめ（17px）/ }))
    expect(document.documentElement.dataset.textSize).toBe('17')
    expect(localStorage.getItem('ouchi:text-size')).toBe('17')
  })
})
