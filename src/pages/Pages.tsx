import { useState } from 'react'

import { logout, type Me } from '@/auth/useMe'
import { FamilySection } from '@/family/FamilySection'
import { GarbageSection } from '@/garbage/GarbageSection'
import { HomeGarbage } from '@/garbage/HomeGarbage'
import { HomeDiorama } from '@/home/HomeDiorama'
import { HomeToday } from '@/home/HomeToday'
import { NotifySettings } from '@/notify/NotifySettings'
import { HomePrep } from '@/prep/HomePrep'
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
      {onNavigate && <HomePrep onOpen={() => onNavigate('/prep')} />}
      <HomeToday onNavigate={onNavigate} />
      <HomeGarbage />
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
          // まだ送れていない買い物の変更があれば、送るか・捨てるかを選んでもらう（kondate-merge.md の 4.8）
          const { beforeLogout } = await import('@/kondate/logout')
          const ok = await beforeLogout((n) =>
            window.confirm(
              `こんだての買い物リストに、まだ送れていない変更が${n}件あります。捨ててログアウトしますか？（「キャンセル」なら、ログアウトしません）`,
            ),
          ).catch(() => true)
          if (!ok) {
            setBusy(false)
            return
          }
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
  onNavigate,
}: {
  me: Me
  onSignedOut: () => void
  onChanged: () => void
  onNavigate?: (path: string) => void
}) {
  return (
    <>
      {me.member && onNavigate && (
        <Card>
          <h2 className="text-lg">明日の準備</h2>
          <p className="text-ink/70 text-sm">
            起床の目安・傘・ゴミ・車と、学校の持ち物・提出物・お弁当をまとめて見られます。
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/prep')}
            className="min-h-11 self-start rounded-xl bg-(--tab-strong) px-4 font-bold text-white"
          >
            明日の準備を開く
          </button>
        </Card>
      )}
      {me.member && (
        <Card>
          <FamilySection me={me} onChanged={onChanged} />
        </Card>
      )}
      {me.member && (
        <Card>
          <GarbageSection />
        </Card>
      )}
      {me.member && (
        <Card>
          <NotifySettings />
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
