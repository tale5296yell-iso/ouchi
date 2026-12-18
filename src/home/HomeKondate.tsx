import {
  ChevronRight,
  ExternalLink,
  MoonStar,
  ShoppingBasket,
  Sun,
  TriangleAlert,
} from 'lucide-react'
import type { PlanDish, TodayMeal } from '@/kondate/api/schema'
import { Card, Section } from '@/ui/ui'
import { MealArt } from './MealArt'
import type { HomeMeals } from './useHomeMeals'

/*
 * ホームの「こんだて」（K-2、docs/plans/kondate-merge.md の 4.1）。
 * - こんだてを使い始めた家族：今日の昼と夜。料理を押すとレシピ、枠を押すと献立へ
 * - まだの家族（いその家族は K-5 まで）：今のこんだてのアプリへのリンクだけ
 * - 読めなかったときは、利用前と区別して再試行を出す
 */

/** こんだて（今のアプリ。移し替えの後に消す） */
export const KONDATE_URL = 'https://kondate.kondate-home.workers.dev'

type Props = { state: HomeMeals; onNavigate?: Navigate }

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

function HomeKondateBody({ state, onNavigate }: Props) {
  if (state.status === 'error')
    return (
      <p>
        今日のこんだてを確認できません。
        <button className="min-h-11 px-2 underline" type="button" onClick={state.retry}>
          もう一度読み込む
        </button>
      </p>
    )
  if (state.status === 'loading') return <p className="text-ink/70">読み込んでいます…</p>
  if (state.status !== 'ok' || !onNavigate) {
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
  const meals = state.home.meals
  // 昼と夜の両方があり、どちらも料理0のときだけ、未定の案内を1つにまとめる
  const bothEmpty =
    meals.some((m) => m.slot === 'lunch') &&
    meals.some((m) => m.slot === 'dinner') &&
    meals.every((m) => m.dishes.length === 0)
  const remaining = shop ? shop.total - shop.checked : 0
  return (
    <>
      {bothEmpty ? (
        <button
          type="button"
          onClick={() => onNavigate('/kondate/plan')}
          className="meal-plan-empty flex min-h-11 w-full items-center gap-2 text-left text-kondate-strong"
        >
          <MealArt />
          <span className="min-w-0 flex-1">
            <span className="block text-sm">昼・夜ともに未定</span>
            <span className="block font-bold">献立を決める</span>
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0" />
        </button>
      ) : (
        <ul className="-mx-[8px] flex flex-col gap-3">
          {meals.map((meal) => (
            <Meal key={meal.slot} meal={meal} onNavigate={onNavigate} />
          ))}
        </ul>
      )}
      {shop && shop.total > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('/kondate/shopping?tab=buy')}
          className="meal-shopping flex min-h-11 w-full items-center gap-2 text-left text-kondate-strong"
        >
          <ShoppingBasket aria-hidden className="size-[20px] shrink-0" />
          <span className="min-w-0 flex-1 font-bold">買い物リスト</span>
          <span className="meal-remaining">
            {remaining > 0 ? `あと${remaining}品` : '購入済み'}
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0" />
        </button>
      )}
    </>
  )
}

/** ホームの「今日のこんだて」（見出しはカードの外。段階U の U-2） */
export function HomeKondate(props: Props) {
  return (
    <Section id="home-kondate" title="今日のこんだて">
      <Card className="home-meal-card flex flex-col gap-2 p-[16px]">
        <HomeKondateBody {...props} />
      </Card>
    </Section>
  )
}
