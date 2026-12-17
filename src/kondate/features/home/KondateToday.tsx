import { ChevronRight, ShoppingBasket, TriangleAlert } from 'lucide-react'
import { useNavigate } from 'react-router'

import { useHome } from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { hasAllergy } from '@/kondate/lib/allergen'
import { today } from '@/kondate/lib/date'
import { Card, Row, Section, SectionAction } from '@/ui/ui'

/*
 * こんだてのタブの最初の画面（段階U の U-6。見本 04 の中）。
 * 上に「今夜のこんだて」（主菜を大きく、ほかの料理を下に）、その下に買い物リストの進み具合と入口。
 * 料理の写真は使わず、レシピの絵文字を大きく出す（見本の料理の画像は本番用の素材ではないため）。
 */
export function KondateToday() {
  const navigate = useNavigate()
  const home = useHome(today())
  const dinner = home.data?.meals.find((m) => m.slot === 'dinner')
  const lunch = home.data?.meals.find((m) => m.slot === 'lunch')
  const nameOf = (d: NonNullable<typeof dinner>['dishes'][number]) =>
    d.recipe?.name ?? d.entry.freeText ?? ''
  const [main, ...sides] = dinner?.dishes ?? []
  const shop = home.data?.shopping
  const allergyDishes = [...(dinner?.dishes ?? []), ...(lunch?.dishes ?? [])].filter((d) =>
    hasAllergy(d.ngMatches),
  )

  return (
    <>
      <button
        type="button"
        onClick={() => navigate(main?.recipe ? `/recipes/${main.recipe.id}` : '/plan')}
        className="relative isolate flex min-h-36 w-full flex-col gap-1 overflow-hidden rounded-[1.3rem] bg-linear-125 from-[#f6ead9] to-[#f8f1e6] px-5 py-5 text-left shadow-[inset_0_1px_1px_#ffffff91,0_5px_10px_#514d2307]"
      >
        <span className="text-ink/65 text-sm">今夜のこんだて</span>
        {home.isPending ? (
          <span className="text-ink/60">読み込んでいます…</span>
        ) : !main ? (
          <span className="flex items-center gap-1 font-bold font-heading text-[1.3rem] text-kondate-strong">
            まだ決まっていません
            <ChevronRight aria-hidden className="size-5" />
          </span>
        ) : (
          <>
            <span className="max-w-[65%] break-words font-bold font-heading text-[1.6rem] leading-snug tracking-wide">
              {nameOf(main)}
            </span>
            {sides.length > 0 && (
              <span className="max-w-[65%] text-ink/75">{sides.map(nameOf).join('・')}</span>
            )}
            {main.recipe?.emoji && (
              <span
                aria-hidden
                className="-translate-y-1/2 absolute top-1/2 right-5 -z-10 text-[4.5rem] drop-shadow-[0_6px_6px_#45432c26]"
              >
                {main.recipe.emoji}
              </span>
            )}
          </>
        )}
      </button>
      {allergyDishes.length > 0 && (
        <div
          role="alert"
          className="-mt-2 flex flex-col gap-1 rounded-lg border-2 border-destructive bg-card p-3"
        >
          <p className="flex items-center gap-1 font-bold text-destructive text-sm">
            <TriangleAlert aria-hidden className="size-4" />
            アレルギーに当たる食材があります
          </p>
          {allergyDishes.map((d) => (
            <div key={`${d.position}-${nameOf(d)}`} className="flex flex-col gap-1">
              <span className="text-sm">{nameOf(d)}</span>
              <AllergenBadges matches={d.ngMatches} />
            </div>
          ))}
        </div>
      )}
      {lunch && lunch.dishes.length > 0 && (
        <p className="-mt-2 px-1 text-ink/70 text-sm">昼：{lunch.dishes.map(nameOf).join('・')}</p>
      )}

      <Section
        id="kondate-shopping"
        title="買い物リスト"
        action={
          <SectionAction icon="more" onClick={() => navigate('/shopping')}>
            開く
          </SectionAction>
        }
      >
        <Card>
          <Row
            onClick={() => navigate('/shopping')}
            aside={shop && shop.total > 0 ? `${shop.checked} / ${shop.total}` : undefined}
          >
            <span className="flex items-center gap-2">
              <ShoppingBasket aria-hidden className="size-5 text-kondate-strong" />
              {shop && shop.total > 0 ? `あと${shop.total - shop.checked}品` : '買う物はありません'}
            </span>
          </Row>
        </Card>
      </Section>

      <Section id="kondate-week" title="今週の献立">
        <Card>
          <Row
            onClick={() => navigate('/plan')}
            aside={home.data ? `${home.data.weekPlannedCount}食 決まり` : undefined}
          >
            献立
          </Row>
          <Row onClick={() => navigate('/recipes')}>レシピ</Row>
          <Row onClick={() => navigate('/settings')} aside="NG・年齢・予算">
            こんだての設定
          </Row>
        </Card>
      </Section>
    </>
  )
}
