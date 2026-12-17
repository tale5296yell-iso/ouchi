import { useState } from 'react'

import { logout, type Me } from '@/auth/useMe'
import { FamilySection } from '@/family/FamilySection'
import { HomeDiorama } from '@/home/HomeDiorama'
import { HomeToday, KONDATE_URL } from '@/home/HomeToday'
import { InstallHintCard, InstallSection } from '@/pwa/InstallSection'
import { CarConflictNotice } from '@/schedule/CarConflicts'
import { TextSizeSetting } from '@/settings/TextSizeSetting'
import { TrialSection } from '@/trial/TrialSection'

/* 各タブの中身。M0 は枠だけで、機能は M2 から入れる（roadmap.md） */

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">{children}</section>
  )
}

export function HomePage({ me, onNavigate }: { me: Me; onNavigate?: (path: string) => void }) {
  if (!me.member) {
    return (
      <Card>
        <p>まだ家族に入っていません。家族から届いた招待のリンクを開いてください。</p>
      </Card>
    )
  }
  return (
    <>
      <Card>
        <h2 className="text-lg">{me.member.displayName}さん、おかえりなさい</h2>
        <p>{me.member.family.name}</p>
      </Card>
      <HomeDiorama />
      {onNavigate && <CarConflictNotice onOpen={() => onNavigate('/schedule')} />}
      <HomeToday onNavigate={onNavigate} />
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
      <p className="break-all text-sm">ログイン ID：{me.user.loginId}</p>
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

export function LifePage({
  me,
  onSignedOut,
  onChanged,
}: {
  me: Me
  onSignedOut: () => void
  onChanged: () => void
}) {
  return (
    <>
      {me.member && (
        <Card>
          <FamilySection me={me} onChanged={onChanged} />
        </Card>
      )}
      <Card>
        <TextSizeSetting />
      </Card>
      <Card>
        <InstallSection />
      </Card>
      {me.member && (
        <Card>
          <TrialSection />
        </Card>
      )}
      <Card>
        <AccountSection me={me} onSignedOut={onSignedOut} />
      </Card>
    </>
  )
}

/** こんだてのタブ：今は別のアプリへの入口だけ（kondate-integration.md の段階①） */
export function KondatePage() {
  return (
    <Card>
      <p>献立と食材の買い物は、こんだてのアプリで扱います。</p>
      <a
        href={KONDATE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="min-h-11 self-start rounded-xl bg-kondate-strong px-4 py-2 font-bold text-white"
      >
        こんだてを開く
        <span className="sr-only">（別のアプリが開きます）</span>
      </a>
    </Card>
  )
}
