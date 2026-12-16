import { InstallHintCard, InstallSection } from '@/pwa/InstallSection'
import { TextSizeSetting } from '@/settings/TextSizeSetting'
import { useHealth } from './useHealth'

/* 各タブの中身。M0 は枠だけで、機能は M2 から入れる（roadmap.md） */

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">{children}</section>
  )
}

export function HomePage() {
  const health = useHealth()
  return (
    <>
      <Card>
        <h2 className="text-lg">ようこそ</h2>
        <p>家族の予定・車・Todo をまとめて扱うアプリです（準備中）。</p>
        <p role="status" className="text-sm text-ink/70">
          {health === 'loading' && 'サーバーを確かめています…'}
          {health === 'ok' && 'サーバーにつながりました'}
          {health === 'error' && 'サーバーにつながりませんでした'}
        </p>
      </Card>
      <InstallHintCard />
    </>
  )
}

export function PlaceholderPage({ what }: { what: string }) {
  return (
    <Card>
      <p>{what}は、これから作ります。</p>
    </Card>
  )
}

export function LifePage() {
  return (
    <>
      <Card>
        <TextSizeSetting />
      </Card>
      <Card>
        <InstallSection />
      </Card>
    </>
  )
}
