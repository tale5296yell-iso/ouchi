import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './App'
import { startInstallCapture } from './pwa/install'
import { startPwa } from './pwa/register'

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
