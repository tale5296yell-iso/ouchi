import { lazy, Suspense, useCallback, useEffect, useState } from 'react'

import { type Navigate, takeHomeScroll } from '@/app/usePath'

import { logout, type Me } from '@/auth/useMe'
import { FamilySection } from '@/family/FamilySection'
import { GarbageSection } from '@/garbage/GarbageSection'
import { HomeGarbage } from '@/garbage/HomeGarbage'
import { CarReceipt, type Receipt } from '@/home/CarAdjustment'
import { HomeHero } from '@/home/HomeHero'
import { HomeSheets, type SheetTarget } from '@/home/HomeSheets'
import { HomeToday } from '@/home/HomeToday'
import { useHomeFeed } from '@/home/useHomeFeed'
import { ItemsPage } from '@/items/ItemsPage'
import { BackToLife, LifeMenu } from '@/life/LifeMenu'
import { NotifySettings } from '@/notify/NotifySettings'
import { useCarNotification } from '@/notify/useCarNotification'
import { HomePrep } from '@/prep/HomePrep'
import { tomorrowOf } from '@/prep/PrepPage'
import { InstallHintCard, InstallSection } from '@/pwa/InstallSection'
import { KeepAwakeSetting } from '@/pwa/KeepAwakeSetting'
import { CarConflictNotice } from '@/schedule/CarConflicts'
import { DisplaySetting } from '@/settings/DisplaySetting'
import { TextSizeSetting } from '@/settings/TextSizeSetting'
import { TrialSection } from '@/trial/TrialSection'

/* 各タブの中身。M0 は枠だけで、機能は M2 から入れる（roadmap.md） */

const Guide = lazy(() => import('@/life/Guide'))

function Card({ children }: { children: React.ReactNode }) {
  return <section className="flex flex-col gap-2 ui-card p-4">{children}</section>
}

export function HomePage({
  me,
  onNavigate,
  onMismatch,
}: {
  me: Me
  onNavigate?: Navigate
  onMismatch: () => void
}) {
  const [restoreTo] = useState(takeHomeScroll)
  const feed = useHomeFeed(me, onMismatch, restoreTo?.expanded)
  const navigate: Navigate | undefined =
    onNavigate &&
    ((to, options) =>
      onNavigate(to, options?.fromHome ? { ...options, todosExpanded: feed.expanded } : options))
  const { schedule } = feed
  const [sheet, setSheet] = useState<SheetTarget | null>(null)
  const openSheet = (t: SheetTarget) => {
    const pair = schedule.pairs.find((p) =>
      t.kind === 'car' ? p.car === t.car : p.event === t.event,
    )
    setSheet({ ...t, pair: pair ?? null })
  }
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const clear = useCallback(() => setReceipt(null), [])
  useCarNotification(schedule, (car, action) =>
    openSheet({
      kind: 'car',
      car,
      cars: schedule.cars,
      action,
      members: me.member ? [me.member] : [],
      now: feed.now,
    }),
  )
  const reload = () => {
    setSheet(null)
    schedule.retry()
  }
  // 取得の切り替わりで旧応答の詳細を直ちに隠す。同じ番号の別の予定へ付け替えない。
  const discard =
    schedule.status !== 'ok' ||
    (sheet !== null &&
      !(sheet.kind === 'car'
        ? schedule.cars.includes(sheet.car)
        : schedule.events.includes(sheet.event)))
  useEffect(() => {
    if (discard) setSheet(null)
  }, [discard])
  // 予定の編集・追加から戻る操作で戻ったときだけ、離れたときの位置に戻す（一覧が描けた後。9章）
  const [restored, setRestored] = useState(false)
  const onSettled = useCallback(() => {
    if (restored) return
    setRestored(true)
    if (restoreTo !== null) requestAnimationFrame(() => window.scrollTo(0, restoreTo.y))
  }, [restored, restoreTo])
  if (!me.member) {
    // 家族に入る前は上部（HomeHero）を出さないので、見出しだけ置く
    return (
      <>
        <h1 className="pt-[calc(1.25rem+env(safe-area-inset-top))] font-heading text-[1.6875rem] text-(--tab-strong)">
          ホーム
        </h1>
        <Card>
          <p>まだ家族に入っていません。家族から届いた招待のリンクを開いてください。</p>
        </Card>
      </>
    )
  }
  return (
    <>
      <h2 className="sr-only">
        {me.member.displayName}さん、おかえりなさい（{me.member.family.name}）
      </h2>
      <HomeHero key={me.member.id} onNavigate={navigate} feed={feed} onOpenSheet={openSheet}>
        {onNavigate && <CarConflictNotice onOpen={() => onNavigate('/schedule')} />}
      </HomeHero>
      {receipt && receipt.reservation.reservedBy === me.member.id && (
        <CarReceipt
          key={receipt.reservation.id + receipt.reservation.version}
          receipt={receipt}
          clear={clear}
          reload={schedule.retry}
        />
      )}
      <HomeToday onNavigate={navigate} feed={feed} onOpenSheet={openSheet} onSettled={onSettled} />
      <div className="home-chores">
        <HomeGarbage
          now={feed.now * 1000}
          tick={feed.tick}
          onOpen={navigate ? () => navigate('/life/garbage', { fromHome: true }) : undefined}
        />
        {navigate && (
          <HomePrep
            now={feed.now * 1000}
            prep={feed.prep}
            onOpen={() => navigate('/prep', { fromHome: true })}
          />
        )}
      </div>
      <InstallHintCard />
      <HomeSheets
        adjustment={
          me.member.role === 'child'
            ? undefined
            : {
                now: feed.now,
                reload,
                saved: (value) => {
                  setReceipt(value)
                  reload()
                },
              }
        }
        discard={discard}
        target={discard ? null : sheet}
        onClose={() => setSheet(null)}
        onNavigate={navigate}
      />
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
        className="min-h-11 self-start rounded-xl border border-input px-4 font-bold"
      >
        ログアウト
      </button>
    </section>
  )
}

export function LifePage({
  me,
  path = '/life',
  onSignedOut,
  onChanged,
  onNavigate,
}: {
  me: Me
  path?: string
  onSignedOut: () => void
  onChanged: () => void
  onNavigate?: (path: string) => void
}) {
  const sub = path.replace(/\/$/, '')
  if (onNavigate && sub === '/life/guide') {
    return (
      <>
        <BackToLife onNavigate={onNavigate} />
        <Suspense fallback={<p>使い方を読み込んでいます…</p>}>
          <Guide />
        </Suspense>
      </>
    )
  }
  if (me.member && onNavigate && sub === '/life/garbage') {
    return (
      <>
        <BackToLife onNavigate={onNavigate} />
        <Card>
          <GarbageSection />
        </Card>
      </>
    )
  }
  if (me.member && onNavigate && (sub === '/life/items' || sub.startsWith('/life/items/'))) {
    return (
      <>
        {sub === '/life/items' && <BackToLife onNavigate={onNavigate} />}
        <ItemsPage path={sub} onNavigate={onNavigate} />
      </>
    )
  }
  // 入口（家族に入っている人だけ）。家族が無い人・設定の画面は、設定を並べる
  if (me.member && onNavigate && sub !== '/life/settings') {
    return <LifeMenu onNavigate={onNavigate} tomorrow={tomorrowOf(Math.floor(Date.now() / 1000))} />
  }
  return (
    <>
      {!me.member && onNavigate && (
        <button
          type="button"
          className="min-h-11 font-bold text-life-strong"
          onClick={() => onNavigate('/life/guide')}
        >
          使い方ガイド
        </button>
      )}
      {me.member && onNavigate && <BackToLife onNavigate={onNavigate} />}
      {me.member && (
        <Card>
          <FamilySection me={me} onChanged={onChanged} />
        </Card>
      )}
      {me.member && (
        <Card>
          <NotifySettings />
        </Card>
      )}
      <Card>
        <KeepAwakeSetting />
      </Card>
      <Card>
        <TextSizeSetting />
      </Card>
      <Card>
        <DisplaySetting />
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
