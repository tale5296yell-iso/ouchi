import { render, screen } from '@testing-library/react'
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
