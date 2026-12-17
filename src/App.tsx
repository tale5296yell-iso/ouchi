import { lazy, Suspense } from 'react'

import { Layout } from './app/Layout'
import { tabFromPath } from './app/tabs'
import { usePath } from './app/usePath'
import { SignedOutScreen } from './auth/LoginScreen'
import { useMe } from './auth/useMe'
import { HomePage, LifePage, PlaceholderPage } from './pages/Pages'
import { UpdateBanner } from './pwa/UpdateBanner'
import { SchedulePage } from './schedule/SchedulePage'
import { TodoPage } from './todo/TodoPage'

// こんだての画面は大きいので、タブを開いたときに読み込む
const KondateApp = lazy(async () => ({
  default: (await import('./kondate/KondateApp')).KondateApp,
}))

export function App() {
  const [path, navigate] = usePath()
  const [meState, reloadMe] = useMe()
  const tab = tabFromPath(path)

  if (meState.status === 'loading') {
    return <p className="p-6 text-ink/70">読み込んでいます…</p>
  }
  if (meState.status === 'error') {
    return (
      <main className="mx-auto flex max-w-md flex-col gap-4 p-6">
        <p role="alert">サーバーにつながりませんでした。電波のある所で、もう一度開いてください。</p>
        <button
          type="button"
          onClick={reloadMe}
          className="min-h-11 self-start rounded-xl border border-ink/20 px-4 font-bold"
        >
          もう一度
        </button>
      </main>
    )
  }
  if (meState.status === 'signed-out') {
    return <SignedOutScreen onSignedIn={reloadMe} />
  }

  const { me } = meState
  return (
    <>
      <Layout tab={tab} onNavigate={navigate}>
        {tab.id === 'home' && <HomePage me={me} onNavigate={navigate} />}
        {tab.id === 'schedule' &&
          (me.member ? (
            <SchedulePage userId={me.user.id} />
          ) : (
            <PlaceholderPage what="予定と車の予約" />
          ))}
        {tab.id === 'todo' && (me.member ? <TodoPage /> : <PlaceholderPage what="Todo" />)}
        {tab.id === 'kondate' &&
          (me.member ? (
            <Suspense fallback={<p className="text-ink/70">読み込んでいます…</p>}>
              <KondateApp key={me.member.id} />
            </Suspense>
          ) : (
            <PlaceholderPage what="こんだて" />
          ))}
        {tab.id === 'life' && <LifePage me={me} onSignedOut={reloadMe} onChanged={reloadMe} />}
      </Layout>
      <UpdateBanner />
    </>
  )
}
