import { act, renderHook } from '@testing-library/react'
import {
  type BeforeInstallPromptEvent,
  detectPlatform,
  isIos,
  isStandalone,
  promptInstall,
  resetInstallStateForTest,
  startInstallCapture,
  useInstallState,
} from './install'

const ua = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  ipadOs:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  lineOnIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.0.0',
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
}

describe('端末の見分け', () => {
  it('iPhone は ios、Android は android、PC は other', () => {
    expect(detectPlatform({ userAgent: ua.iphone, maxTouchPoints: 5 })).toBe('ios')
    expect(detectPlatform({ userAgent: ua.android, maxTouchPoints: 5 })).toBe('android')
    expect(detectPlatform({ userAgent: ua.windows, maxTouchPoints: 0 })).toBe('other')
  })

  it('iPadOS の Safari は Mac のふりをするが、タッチの点数で iOS とわかる', () => {
    expect(isIos({ userAgent: ua.ipadOs, maxTouchPoints: 5 })).toBe(true)
    // 本物の Mac
    expect(isIos({ userAgent: ua.ipadOs, maxTouchPoints: 0 })).toBe(false)
  })

  it('LINE の中のブラウザは、iPhone でも in-app（追加できないので Safari へ案内する）', () => {
    expect(detectPlatform({ userAgent: ua.lineOnIphone, maxTouchPoints: 5 })).toBe('in-app')
  })

  it('iOS のホーム画面から開くと standalone', () => {
    const nav = navigator as Navigator & { standalone?: boolean }
    Object.defineProperty(nav, 'standalone', { value: true, configurable: true })
    expect(isStandalone()).toBe(true)
    Object.defineProperty(nav, 'standalone', { value: undefined, configurable: true })
    expect(isStandalone()).toBe(false)
  })
})

describe('インストールの申し出（Android/Chrome）', () => {
  beforeEach(() => resetInstallStateForTest())

  function fakePrompt(outcome: 'accepted' | 'dismissed') {
    const event = new Event('beforeinstallprompt', {
      cancelable: true,
    }) as BeforeInstallPromptEvent
    event.prompt = vi.fn(async () => {})
    event.userChoice = Promise.resolve({ outcome })
    return event
  }

  it('届いた申し出を持っておき、使ったら捨てる。受け入れたら追加済みになる', async () => {
    startInstallCapture()
    const { result } = renderHook(() => useInstallState())
    expect(result.current.prompt).toBeNull()

    const event = fakePrompt('accepted')
    act(() => {
      window.dispatchEvent(event)
    })
    expect(result.current.prompt).toBe(event)
    expect(event.defaultPrevented).toBe(true)

    await act(() => promptInstall())
    expect(event.prompt).toHaveBeenCalledOnce()
    expect(result.current.prompt).toBeNull()
    expect(result.current.installed).toBe(true)
  })

  it('appinstalled が届いたら追加済みになる', () => {
    startInstallCapture()
    const { result } = renderHook(() => useInstallState())
    act(() => {
      window.dispatchEvent(new Event('appinstalled'))
    })
    expect(result.current.installed).toBe(true)
  })
})
