import { useState } from 'react'

import { logout, type Me } from '@/auth/useMe'
import { InstallHintCard, InstallSection } from '@/pwa/InstallSection'
import { TextSizeSetting } from '@/settings/TextSizeSetting'

/* 各タブの中身。M0 は枠だけで、機能は M2 から入れる（roadmap.md） */

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">{children}</section>
  )
}

export function HomePage({ me }: { me: Me }) {
  return (
    <>
      <Card>
        <h2 className="text-lg">{me.user.displayName}さん、ようこそ</h2>
        {me.member ? (
          <p>{me.member.family.name}</p>
        ) : (
          <p>まだ家族がありません。家族の作成と招待は、次の更新で使えるようになります。</p>
        )}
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

function AccountSection({ me, onSignedOut }: { me: Me; onSignedOut: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg">アカウント</h2>
      <p className="break-all text-sm">{me.user.email}</p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await logout()
          } finally {
            onSignedOut()
          }
        }}
        className="min-h-11 self-start rounded-xl border border-ink/20 px-4 font-bold"
      >
        ログアウト
      </button>
    </section>
  )
}

export function LifePage({ me, onSignedOut }: { me: Me; onSignedOut: () => void }) {
  return (
    <>
      <Card>
        <TextSizeSetting />
      </Card>
      <Card>
        <InstallSection />
      </Card>
      <Card>
        <AccountSection me={me} onSignedOut={onSignedOut} />
      </Card>
    </>
  )
}
