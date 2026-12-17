import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Settings } from 'lucide-react'
import { useState } from 'react'
import { BrowserRouter, Navigate, NavLink, Route, Routes } from 'react-router'

import { KONDATE_URL } from '@/home/HomeToday'
import { useHousehold, useKondateStatus } from '@/kondate/api'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { Toaster } from '@/kondate/components/ui/sonner'
import { PlanPage } from '@/kondate/features/plan/PlanPage'
import { RecipeDetailPage } from '@/kondate/features/recipes/RecipeDetailPage'
import { RecipeEditPage, RecipeNewPage } from '@/kondate/features/recipes/RecipeEditPage'
import { RecipesPage } from '@/kondate/features/recipes/RecipesPage'
import { SettingsPage } from '@/kondate/features/settings/SettingsPage'
import { cn } from '@/kondate/lib/utils'

/*
 * こんだてのタブの中身（docs/plans/kondate-merge.md の 4.1・4.12）。
 * - こんだての画面は react-router で切り替える。使うのはこのタブの中だけ（基準は /kondate）
 * - 利用開始の印が無い家族には、案内と、今のこんだてのアプリへのリンクだけを出す（4.13）
 * - K-2 までにできたのはレシピと献立。買い物・AI は「準備中」
 */

const SECTIONS = [
  { path: '/recipes', label: 'レシピ' },
  { path: '/plan', label: '献立' },
  { path: '/shopping', label: '買い物' },
  { path: '/chat', label: 'AI' },
] as const

export function KondateApp() {
  // 家族を切り替えたときに前の家族の控えが残らないよう、タブを開くたびに作る（App が所属ごとに作り直す）
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }),
  )
  return (
    <QueryClientProvider client={client}>
      <div className="kondate-root flex flex-col gap-4">
        <Gate />
      </div>
      <Toaster />
    </QueryClientProvider>
  )
}

function Gate() {
  const status = useKondateStatus()
  if (status.isPending) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">読み込み中</span>
        <Skeleton className="h-12" />
        <Skeleton className="h-28" />
      </div>
    )
  }
  if (status.isError) {
    return (
      <section role="alert" className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <p>{status.error.message}</p>
        <button
          type="button"
          onClick={() => status.refetch()}
          className="min-h-11 self-start rounded-xl border border-ink/20 px-4 font-bold"
        >
          もう一度
        </button>
      </section>
    )
  }
  if (!status.data.enabled) return <ClosedNotice />
  return <Opened />
}

/** 利用開始の後。初回設定がまだなら、先に初回設定（NG 食材を決める） */
function Opened() {
  const household = useHousehold()
  if (household.isPending) return <Skeleton className="h-28" />
  if (household.isError) {
    return (
      <section role="alert" className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <p>{household.error.message}</p>
        <button
          type="button"
          onClick={() => household.refetch()}
          className="min-h-11 self-start rounded-xl border border-ink/20 px-4 font-bold"
        >
          もう一度
        </button>
      </section>
    )
  }
  if (!household.data.onboarded) return <SettingsPage onboarding />
  return (
    <BrowserRouter basename="/kondate">
      <SectionNav />
      <Routes>
        <Route index element={<Navigate to="/recipes" replace />} />
        <Route path="recipes" element={<RecipesPage />} />
        <Route path="recipes/new" element={<RecipeNewPage />} />
        <Route path="recipes/:id" element={<RecipeDetailPage />} />
        <Route path="recipes/:id/edit" element={<RecipeEditPage />} />
        <Route path="plan" element={<PlanPage />} />
        <Route path="shopping" element={<Preparing what="買い物リスト" />} />
        <Route path="chat" element={<Preparing what="AI に頼む" />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/recipes" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

/** レシピ・献立・買い物・AI の切り替え */
function SectionNav() {
  return (
    <nav aria-label="こんだての中の切り替え">
      <ul className="grid grid-cols-4 gap-1 rounded-xl bg-white p-1 shadow-sm">
        {SECTIONS.map((s) => (
          <li key={s.path}>
            <NavLink
              to={s.path}
              className={({ isActive }) =>
                cn(
                  'flex min-h-11 items-center justify-center rounded-lg px-1 text-center font-bold',
                  isActive ? 'bg-(--tab-selected) text-(--tab-strong)' : 'text-ink/70',
                )
              }
            >
              {s.label}
            </NavLink>
          </li>
        ))}
      </ul>
      <NavLink
        to="/settings"
        className="mt-1 flex min-h-11 items-center justify-end gap-1 px-1 text-sm font-bold text-kondate-strong underline"
      >
        <Settings aria-hidden className="size-4" />
        こんだての設定（NG 食材・年齢・予算）
      </NavLink>
    </nav>
  )
}

function Preparing({ what }: { what: string }) {
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-lg">{what}</h2>
      <p>
        {what}は、おうちに移している途中です（準備中）。今は、こんだてのアプリを使ってください。
      </p>
      <KondateLink />
    </section>
  )
}

/** 利用開始の前の案内（いその家族は、こんだてのデータを移すまでこの表示） */
function ClosedNotice() {
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
      <p>献立と食材の買い物は、今はこんだてのアプリで扱います。</p>
      <p className="text-sm text-ink/70">
        こんだては、おうちに移している途中です。移し終わったら、ここで使えるようになります。
      </p>
      <KondateLink />
    </section>
  )
}

function KondateLink() {
  return (
    <a
      href={KONDATE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="min-h-11 self-start rounded-xl bg-kondate-strong px-4 py-2 font-bold text-white"
    >
      こんだてを開く
      <span className="sr-only">（別のアプリが開きます）</span>
    </a>
  )
}
