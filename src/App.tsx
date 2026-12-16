import { Layout } from './app/Layout'
import { tabFromPath } from './app/tabs'
import { usePath } from './app/usePath'
import { HomePage, LifePage, PlaceholderPage } from './pages/Pages'
import { UpdateBanner } from './pwa/UpdateBanner'

export function App() {
  const [path, navigate] = usePath()
  const tab = tabFromPath(path)

  return (
    <>
      <Layout tab={tab} onNavigate={navigate}>
        {tab.id === 'home' && <HomePage />}
        {tab.id === 'schedule' && <PlaceholderPage what="予定と車の予約" />}
        {tab.id === 'todo' && <PlaceholderPage what="Todo" />}
        {tab.id === 'kondate' && <PlaceholderPage what="こんだてへの入口" />}
        {tab.id === 'life' && <LifePage />}
      </Layout>
      <UpdateBanner />
    </>
  )
}
