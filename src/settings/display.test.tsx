import { render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const radio = (name: string) => screen.getByRole('radio', { name })
const reset = () => screen.getByRole('button', { name: '表示を元に戻す' })

describe('この端末の表示', () => {
  beforeEach(() => {
    // アプリを開き直し、端末から設定を読み込む。
    vi.resetModules()
    localStorage.clear()
  })
  afterEach(() => vi.restoreAllMocks())

  it('選択をすぐ反映し、元に戻す操作は文字の大きさや他のキーに触れない', async () => {
    const user = userEvent.setup()
    const { DisplaySetting } = await import('./DisplaySetting')
    const { useDisplay } = await import('./display')
    localStorage.setItem('ouchi:text-size', '17')
    localStorage.setItem('other', 'keep')
    render(<DisplaySetting />)
    const { result } = renderHook(useDisplay)
    expect(radio('今日の予定')).toBeChecked()
    expect(radio('いつもどおり')).toBeChecked()
    expect(radio('少なめ')).toHaveAccessibleDescription(/2件.*緊急・期限切れ/)
    await user.click(radio('今日のこんだて'))
    await user.click(radio('少なめ'))
    expect(result.current).toMatchObject({ first: 'dinner', size: 'small' })
    expect(localStorage.getItem('ouchi:home-first')).toBe('dinner')
    expect(localStorage.getItem('ouchi:todo-size')).toBe('small')
    await user.click(reset())
    expect(result.current).toMatchObject({ first: 'schedule', size: 'normal' })
    expect(localStorage.getItem('ouchi:home-first')).toBeNull()
    expect(localStorage.getItem('ouchi:todo-size')).toBeNull()
    expect(localStorage.getItem('ouchi:text-size')).toBe('17')
    expect(localStorage.getItem('other')).toBe('keep')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('端末連動中だけ配色を追従し、明示した配色とリセットを優先する', async () => {
    const user = userEvent.setup()
    localStorage.setItem('ouchi:theme', 'unknown')
    const media = Object.assign(new EventTarget(), { matches: true })
    vi.stubGlobal('matchMedia', () => media)
    try {
      const { DisplaySetting } = await import('./DisplaySetting')
      const { useTheme } = await import('./useTheme')
      renderHook(useTheme)
      render(<DisplaySetting />)
      const color = () => document.documentElement.dataset.theme
      expect(color()).toBe('light')
      await user.click(radio('端末に合わせる'))
      expect(color()).toBe('dark')
      expect(localStorage.getItem('ouchi:theme')).toBe('system')
      media.matches = false
      media.dispatchEvent(new Event('change'))
      expect(color()).toBe('light')
      await user.click(radio('暗い'))
      expect(localStorage.getItem('ouchi:theme')).toBe('dark')
      media.dispatchEvent(new Event('change'))
      expect(color()).toBe('dark')
      await user.click(reset())
      expect(color()).toBe('light')
      expect(localStorage.getItem('ouchi:theme')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([
    ['unknown', 'small', '今日の予定', '少なめ'],
    ['todo', 'unknown', 'やること', 'いつもどおり'],
  ])('未知の値だけを既定にする（%s・%s）', async (first, size, section, amount) => {
    localStorage.setItem('ouchi:home-first', first)
    localStorage.setItem('ouchi:todo-size', size)
    const { DisplaySetting } = await import('./DisplaySetting')
    render(<DisplaySetting />)
    expect(radio(section)).toBeChecked()
    expect(radio(amount)).toBeChecked()
  })

  it('読み書きを拒否されても、画面を移って戻ると選択と注意が残る', async () => {
    const user = userEvent.setup()
    const deny = () => {
      throw new DOMException('拒否', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(deny)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(deny)
    const { DisplaySetting } = await import('./DisplaySetting')
    const view = render(<DisplaySetting />)
    expect(screen.getByRole('alert')).toHaveTextContent('保存できません')
    await user.click(radio('やること'))
    await user.click(radio('少なめ'))
    view.unmount()
    render(<DisplaySetting />)
    expect(radio('やること')).toBeChecked()
    expect(radio('少なめ')).toBeChecked()
    expect(screen.getByRole('alert')).toHaveTextContent('再読み込み')
  })

  it('一つだけリセットできない場合も残りを戻し、失敗を伝える', async () => {
    const user = userEvent.setup()
    localStorage.setItem('ouchi:home-first', 'dinner')
    localStorage.setItem('ouchi:todo-size', 'small')
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new Error('拒否')
    })
    const { DisplaySetting } = await import('./DisplaySetting')
    render(<DisplaySetting />)
    await user.click(reset())
    expect(radio('今日の予定')).toBeChecked()
    expect(radio('いつもどおり')).toBeChecked()
    expect(localStorage.getItem('ouchi:home-first')).toBe('dinner')
    expect(localStorage.getItem('ouchi:todo-size')).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('保存できません')
    await user.click(radio('少なめ'))
    expect(screen.getByRole('alert')).toHaveTextContent('保存できません')
    await user.click(reset())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(localStorage.getItem('ouchi:home-first')).toBeNull()
  })

  it('他のタブの変更で操作中の表示は動かさず、こちらの変更で上書きもしない', async () => {
    const user = userEvent.setup()
    const { DisplaySetting } = await import('./DisplaySetting')
    const view = render(<DisplaySetting />)
    localStorage.setItem('ouchi:home-first', 'todo')
    window.dispatchEvent(new StorageEvent('storage', { key: 'ouchi:home-first', newValue: 'todo' }))
    view.rerender(<DisplaySetting />)
    expect(radio('今日の予定')).toBeChecked()
    await user.click(radio('少なめ'))
    expect(radio('今日の予定')).toBeChecked()
    expect(localStorage.getItem('ouchi:home-first')).toBe('todo')
  })
})
