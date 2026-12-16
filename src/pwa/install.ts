import { useSyncExternalStore } from 'react'

/*
 * 「ホーム画面に追加」まわりの判定と、Android/Chrome のインストールの申し出（beforeinstallprompt）の保管場所。
 * 申し出はページを開いた直後に一度だけ届くので、main.tsx で startInstallCapture() を呼んで受け取っておく。
 */

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** 案内の出し分け。in-app は LINE などアプリの中のブラウザ（ここからは追加できない） */
export type Platform = 'ios' | 'in-app' | 'android' | 'other'

export type DeviceInfo = {
  userAgent: string
  maxTouchPoints: number
}

function currentDevice(): DeviceInfo {
  return { userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints ?? 0 }
}

export function isInAppBrowser({ userAgent }: DeviceInfo = currentDevice()): boolean {
  return /\bLine\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(userAgent)
}

/** iPhone・iPad。iPadOS の Safari は Mac のふりをするので、タッチの点数で見分ける */
export function isIos({ userAgent, maxTouchPoints }: DeviceInfo = currentDevice()): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

export function detectPlatform(device: DeviceInfo = currentDevice()): Platform {
  if (isInAppBrowser(device)) return 'in-app'
  if (isIos(device)) return 'ios'
  if (/Android/.test(device.userAgent)) return 'android'
  return 'other'
}

/** ホーム画面（インストールしたアプリ）から開いているか */
export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return (
    nav.standalone === true ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches)
  )
}

/** 指で操作する端末か（スマホ・タブレット） */
export function isTouchDevice(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
}

/* ---------- インストールの申し出（Android/Chrome） ---------- */

type InstallState = { prompt: BeforeInstallPromptEvent | null; installed: boolean }

let state: InstallState = { prompt: null, installed: false }
const listeners = new Set<() => void>()
let started = false

function setState(patch: Partial<InstallState>) {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getState(): InstallState {
  return state
}

/** 起動時に1回だけ呼ぶ */
export function startInstallCapture(): void {
  if (started || typeof window === 'undefined') return
  started = true
  window.addEventListener('beforeinstallprompt', (e) => {
    // ブラウザ任せの表示はせず、こちらのボタンから出す
    e.preventDefault()
    setState({ prompt: e as BeforeInstallPromptEvent })
  })
  window.addEventListener('appinstalled', () => setState({ prompt: null, installed: true }))
}

/** 申し出を出す。申し出は1回しか使えないので、使ったら捨てる */
export async function promptInstall(): Promise<void> {
  const { prompt } = state
  if (!prompt) return
  setState({ prompt: null })
  try {
    await prompt.prompt()
    const { outcome } = await prompt.userChoice
    if (outcome === 'accepted') setState({ installed: true })
  } catch {
    // 出せなかったときは、メニューからの手順の文字だけが残る
  }
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, getState, getState)
}

/** テスト用 */
export function resetInstallStateForTest(patch: Partial<InstallState> = {}): void {
  setState({ prompt: null, installed: false, ...patch })
}
