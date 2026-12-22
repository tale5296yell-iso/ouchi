import { lazy, Suspense } from 'react'

import { Layout } from './app/Layout'
import { tabFromPath, titleOfPath } from './app/tabs'
import { usePath } from './app/usePath'
import { SignedOutScreen } from './auth/LoginScreen'
import { useMe } from './auth/useMe'
import { HomePage, LifePage, PlaceholderPage } from './pages/Pages'
import { PackingScope } from './prep/PackingScope'
import { PrepPage } from './prep/PrepPage'
import { UpdateBanner } from './pwa/UpdateBanner'
import { SchedulePage } from './schedule/SchedulePage'
import { useTheme } from './settings/useTheme'
import { TodoPage } from './todo/TodoPage'

// こんだての画面は大きいので、タブを開いたときに読み込む
const KondateApp = lazy(async () => ({
  default: (await import('./kondate/KondateApp')).KondateApp,
}))

export function App() {
  useTheme()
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
          className="min-h-11 self-start rounded-xl border border-input px-4 font-bold"
        >
          もう一度
        </button>
      </main>
    )
  }
  if (meState.status === 'signed-out') {
    return <SignedOutScreen onSignedIn={reloadMe} />
  }
  if (meState.status === 'offline') {
    // 圏外で開いた（最後に所属を確かめてから7日の内）：こんだての買い物だけ（kondate-merge.md の 4.8）
    return (
      <Layout tab={tab} onNavigate={navigate}>
        {tab.id === 'kondate' ? (
          <Suspense fallback={<p className="text-ink/70">読み込んでいます…</p>}>
            <KondateApp scope={meState.scope} offline />
          </Suspense>
        ) : (
          <section className="flex flex-col gap-3 ui-card p-4">
            <p role="alert">圏外のため、ここは開けません。電波のある所で開き直してください。</p>
            <p>買い物リストは、こんだてのタブから見られます。</p>
            <button
              type="button"
              onClick={() => navigate('/kondate/shopping')}
              className="min-h-11 self-start rounded-xl bg-kondate-strong px-4 font-bold text-on-strong"
            >
              買い物リストを開く
            </button>
            <button
              type="button"
              onClick={reloadMe}
              className="min-h-11 self-start rounded-xl border border-input px-4 font-bold"
            >
              もう一度つなぐ
            </button>
          </section>
        )}
      </Layout>
    )
  }

  const { me } = meState
  return (
    <>
      <PackingScope.Provider
        key={me.member?.id}
        value={
          me.member
            ? {
                userId: me.user.id,
                memberId: me.member.id,
                familyId: me.member.family.id,
                onMismatch: reloadMe,
              }
            : null
        }
      >
        <Layout tab={tab} onNavigate={navigate} title={titleOfPath(path)}>
          {tab.id === 'home' && <HomePage onMismatch={reloadMe} me={me} onNavigate={navigate} />}
          {tab.id === 'schedule' &&
            (me.member ? (
              <SchedulePage
                canEditPrep={me.member.role !== 'child'}
                key={me.member.id}
                userId={me.user.id}
                memberId={me.member.id}
                familyId={me.member.family.id}
                onMismatch={reloadMe}
              />
            ) : (
              <PlaceholderPage what="予定と車の予約" />
            ))}
          {tab.id === 'todo' &&
            (me.member ? (
              <TodoPage isChild={me.member.role === 'child'} />
            ) : (
              <PlaceholderPage what="Todo" />
            ))}
          {tab.id === 'kondate' &&
            (me.member ? (
              <Suspense fallback={<p className="text-ink/70">読み込んでいます…</p>}>
                <KondateApp
                  key={me.member.id}
                  scope={{
                    userId: me.user.id,
                    memberId: me.member.id,
                    familyId: me.member.family.id,
                  }}
                />
              </Suspense>
            ) : (
              <PlaceholderPage what="こんだて" />
            ))}
          {tab.id === 'life' &&
            (path === '/prep' && me.member ? (
              <PrepPage canEdit={me.member.role !== 'child'} onNavigate={navigate} />
            ) : (
              <LifePage
                me={me}
                path={path}
                onSignedOut={reloadMe}
                onChanged={reloadMe}
                onNavigate={navigate}
              />
            ))}
        </Layout>
      </PackingScope.Provider>
      <UpdateBanner />
    </>
  )
}
