import { useEffect, useState } from 'react'

type Health = 'loading' | 'ok' | 'error'

/** M0 の骨組み。API（/api/health）につながるかだけを出す。画面は PR 0-2 から作る */
export function App() {
  const [health, setHealth] = useState<Health>('loading')

  useEffect(() => {
    fetch('/api/health')
      .then((res) => setHealth(res.ok ? 'ok' : 'error'))
      .catch(() => setHealth('error'))
  }, [])

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-6">
      <h1 className="text-2xl font-bold text-home-strong">おうち</h1>
      <p>家族の生活管理アプリ（準備中）</p>
      <p role="status">
        {health === 'loading' && 'サーバーを確かめています…'}
        {health === 'ok' && 'サーバーにつながりました'}
        {health === 'error' && 'サーバーにつながりませんでした'}
      </p>
    </main>
  )
}
