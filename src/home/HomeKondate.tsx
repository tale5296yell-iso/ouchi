import { ExternalLink, MoonStar, ShoppingBasket, Sun, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import type { HomeData, PlanDish, TodayMeal } from '@/kondate/api/schema'
import { today } from '@/kondate/lib/date'
import { api } from '@/lib/api'
import { Card, Section } from '@/ui/ui'
import './homeKondate.css'

/*
 * ホームの「こんだて」（K-2、docs/plans/kondate-merge.md の 4.1）。
 * - こんだてを使い始めた家族：今日の昼と夜。料理を押すとレシピ、枠を押すと献立へ
 * - まだの家族（いその家族は K-5 まで）：今のこんだてのアプリへのリンクだけ
 * - 読めなかったときも、リンクだけを出す（ホームの他の欄を止めない）
 */

/** こんだて（今のアプリ。移し替えの後に消す） */
export const KONDATE_URL = 'https://kondate.kondate-home.workers.dev'

type State = { status: 'loading' } | { status: 'closed' } | { status: 'ok'; home: HomeData }

type Navigate = (path: string) => void

/** メモや絵文字のない料理には、特定の食材を連想させないふた付きの器を描く。 */
function DishArt({ emoji }: { emoji?: string }) {
  return (
    <span className="meal-art" aria-hidden>
      {emoji?.trim() || (
        <svg aria-hidden viewBox="0 0 48 48" width="1em" height="1em" fill="none">
          <circle cx="24" cy="12" r="4" fill="#995931" />
          <path d="M5 33a19 19 0 0 1 38 0Z" fill="#cc6c39" />
          <path d="M6 31a18 18 0 0 1 33-8q-4 8-33 8" fill="#f6ac50" />
          <path d="M12 26q2-5 8-7" stroke="#fff2cb" strokeWidth="3" strokeLinecap="round" />
          <path d="M4 35h40l-6 5H10Z" fill="#408073" />
        </svg>
      )}
    </span>
  )
}

function Dish({ dish, onNavigate }: { dish: PlanDish; onNavigate: Navigate }) {
  const { recipe, entry, ngMatches } = dish
  const allergies = ngMatches.filter((match) => match.severity === 'allergy')
  return (
    <li className={allergies.length ? 'meal-allergy' : undefined}>
      <button
        type="button"
        className="meal-dish flex min-h-11 w-full items-center gap-2 rounded-xl font-bold"
        onClick={() => onNavigate(recipe ? `/kondate/recipes/${recipe.id}` : '/kondate/plan')}
      >
        <DishArt emoji={recipe?.emoji} />
        <span className="min-w-0 wrap-anywhere text-balance">
          {recipe?.name ?? entry.freeText}
          {allergies.length > 0 && (
            <span className="mt-1 block text-sm">
              <span role="img" aria-label="アレルギー">
                <TriangleAlert aria-hidden className="mr-1 inline size-4 align-text-bottom" />
                アレルギー
              </span>
              <span className="block">{allergies.map((m) => m.ngName).join('・')}</span>
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

function Meal({ meal, onNavigate }: { meal: TodayMeal; onNavigate: Navigate }) {
  const dinner = meal.slot === 'dinner'
  const Icon = dinner ? MoonStar : Sun
  return (
    <li className={dinner ? 'meal-table' : 'meal-lunch px-[8px]'}>
      <h3 className="flex items-center gap-[6px] text-kondate-strong">
        <Icon aria-hidden className="size-[20px] shrink-0" />
        {dinner ? '今夜の食卓' : '今日の昼'}
        {dinner && (
          <svg
            aria-hidden
            viewBox="0 0 90 24"
            className="ml-auto w-[80px] max-w-[calc(100%-7.5rem)]"
          >
            <rect x="20" y="2" width="11" height="21" rx="4" fill="#498373" />
            <rect x="20" y="1" width="11" height="20" rx="4" fill="#86b9a2" />
            <path d="M3 8L87 5v4H3zm0 6h84v4L3 15Z" fill="#843f26" />
            <path d="M66 6v3m4-3v3m-4 5v3m4-3v3" stroke="#ffce77" strokeWidth="2" />
          </svg>
        )}
      </h3>
      {meal.dishes.length === 0 ? (
        <button
          type="button"
          onClick={() => onNavigate('/kondate/plan')}
          className="min-h-11 text-left text-kondate-strong underline"
        >
          まだ決まっていません（献立へ）
        </button>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-2">
          {meal.dishes.map((dish) => (
            <Dish key={dish.position} dish={dish} onNavigate={onNavigate} />
          ))}
        </ul>
      )}
    </li>
  )
}

function HomeKondateBody({ onNavigate }: { onNavigate?: Navigate }) {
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
      <ul className="-mx-[8px] flex flex-col gap-3">
        {state.home.meals.map((meal) => (
          <Meal key={meal.slot} meal={meal} onNavigate={onNavigate} />
        ))}
      </ul>
      {shop && shop.total > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('/kondate/shopping')}
          className="flex min-h-11 items-center gap-2 self-start text-left text-kondate-strong underline"
        >
          <ShoppingBasket aria-hidden className="size-[20px] shrink-0" />
          買い物リスト：{shop.checked}/{shop.total} 買った
        </button>
      )}
    </>
  )
}

/** ホームの「今日のこんだて」（見出しはカードの外。段階U の U-2） */
export function HomeKondate({ onNavigate }: { onNavigate?: Navigate }) {
  return (
    <Section id="home-kondate" title="今日のこんだて">
      <Card className="flex flex-col gap-2 p-[16px]">
        <HomeKondateBody onNavigate={onNavigate} />
      </Card>
    </Section>
  )
}
