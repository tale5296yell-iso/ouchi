import { useState } from 'react'

import { InstallGuide } from './InstallGuide'
import {
  detectPlatform,
  isStandalone,
  isTouchDevice,
  promptInstall,
  useInstallState,
} from './install'

const HINT_KEY = 'ouchi:install-hint-dismissed'

function GuideNow() {
  const { prompt, installed } = useInstallState()
  return (
    <InstallGuide
      platform={detectPlatform()}
      standalone={installed || isStandalone()}
      canPrompt={prompt !== null}
      onPrompt={() => void promptInstall()}
    />
  )
}

/** 暮らしのタブの「アプリとして使う」。いつでも見られる */
export function InstallSection() {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg">アプリとして使う</h2>
      <GuideNow />
    </section>
  )
}

/** ホームのいちばん下の案内。スマホのブラウザで、まだ追加していないときだけ。「今はしない」で消える */
export function InstallHintCard() {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(HINT_KEY) === '1'
    } catch {
      return false
    }
  })
  const { installed } = useInstallState()
  if (dismissed || installed || isStandalone() || !isTouchDevice()) return null

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-lg">ホーム画面に追加すると、アプリのように開けます</h2>
      <GuideNow />
      <button
        type="button"
        className="min-h-11 self-start text-sm underline"
        onClick={() => {
          try {
            localStorage.setItem(HINT_KEY, '1')
          } catch {}
          setDismissed(true)
        }}
      >
        今はしない（暮らしのタブからいつでも見られます）
      </button>
    </section>
  )
}
