import { ExternalLink, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import type { HomeData } from '@/kondate/api/schema'
import { hasAllergy } from '@/kondate/lib/allergen'
import { today } from '@/kondate/lib/date'
import { api } from '@/lib/api'
import { Card, Section } from '@/ui/ui'

/*
 * ホームの「こんだて」（K-2、docs/plans/kondate-merge.md の 4.1）。
 * - こんだてを使い始めた家族：今日の昼と夜。料理を押すとレシピ、枠を押すと献立へ
 * - まだの家族（いその家族は K-5 まで）：今のこんだてのアプリへのリンクだけ
 * - 読めなかったときも、リンクだけを出す（ホームの他の欄を止めない）
 */

/** こんだて（今のアプリ。移し替えの後に消す） */
export const KONDATE_URL = 'https://kondate.kondate-home.workers.dev'

const SLOT_LABELS = { lunch: '昼', dinner: '夜' } as const

type State = { status: 'loading' } | { status: 'closed' } | { status: 'ok'; home: HomeData }

function HomeKondateBody({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    ;(async () => {
      const st = await api<{ enabled: boolean }>('/kondate/status')
      if (!st.enabled) return { status: 'closed' } as const
      const home = await api<HomeData>(`/kondate/home?date=${today()}`)
      return { status: 'ok', home } as const
    })()
      .then((s) => alive && setState(s))
      .catch(() => alive && setState({ status: 'closed' }))
    return () => {
      alive = false
    }
  }, [])

  if (state.status === 'loading') return <p className="text-ink/70">読み込んでいます…</p>
  if (state.status === 'closed' || !onNavigate) {
    return (
      <a
        href={KONDATE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center gap-1 self-start font-bold text-kondate-strong underline"
      >
        こんだてを開く
        <ExternalLink aria-hidden className="size-4" />
        <span className="sr-only">（別のアプリが開きます）</span>
      </a>
    )
  }
  const shop = state.home.shopping
  return (
    <>
      <ul className="flex flex-col gap-2">
        {state.home.meals.map((m) => (
          <li key={m.slot} className="flex flex-col gap-1">
            <p className="text-sm text-ink/70">今日の{SLOT_LABELS[m.slot]}</p>
            {m.dishes.length === 0 ? (
              <button
                type="button"
                onClick={() => onNavigate('/kondate/plan')}
                className="min-h-11 self-start text-kondate-strong underline"
              >
                まだ決まっていません（献立へ）
              </button>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {m.dishes.map((d) => {
                  const title = d.recipe?.name ?? d.entry.freeText ?? ''
                  const allergy = hasAllergy(d.ngMatches)
                  return (
                    <li key={`${d.position}-${title}`}>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(d.recipe ? `/kondate/recipes/${d.recipe.id}` : '/kondate/plan')
                        }
                        className={`flex min-h-11 items-center gap-1 rounded-xl border px-3 font-bold ${
                          allergy ? 'border-red-700 text-red-700' : 'border-ink/20'
                        }`}
                      >
                        {allergy && <TriangleAlert aria-label="アレルギー" className="size-4" />}
                        {d.recipe?.emoji && <span aria-hidden>{d.recipe.emoji}</span>}
                        {title}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {shop && shop.total > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('/kondate/shopping')}
          className="min-h-11 self-start text-kondate-strong underline"
        >
          買い物リスト：{shop.checked}/{shop.total} 買った
        </button>
      )}
    </>
  )
}

/** ホームの「今日のこんだて」（見出しはカードの外。段階U の U-2） */
export function HomeKondate({ onNavigate }: { onNavigate?: (path: string) => void }) {
  return (
    <Section id="home-kondate" title="今日のこんだて">
      <Card padded className="flex flex-col gap-2">
        <HomeKondateBody onNavigate={onNavigate} />
      </Card>
    </Section>
  )
}
