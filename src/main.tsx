import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import appCss from './index.css?inline'
import { startInstallCapture } from './pwa/install'
import { startPwa } from './pwa/register'

// スタイルだけが読み込めず全画面が崩れるのを防ぐ。画面と同じファイルで配り、描く前に適用する。
const style = document.createElement('style')
style.textContent = appCss
document.head.append(style)

const root = document.getElementById('root')
if (!root) throw new Error('#root がありません')

// Android のインストールの申し出は開いた直後に一度だけ届くので、先に受け取っておく
startInstallCapture()
startPwa()

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
