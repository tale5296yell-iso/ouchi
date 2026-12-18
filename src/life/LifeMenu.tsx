import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'

import { addDays, type GarbageData, todayYmd } from '@/garbage/types'
import { api } from '@/lib/api'
import { Card, Row, Section, SectionAction } from '@/ui/ui'

/*
 * 暮らしのタブの入口（段階U の U-3。見本 01 の右の画面）。
 * 上に「明日の準備」の大きな入口（持ち物の残り・進み具合・リュックの絵）、
 * その下に「家族のこと」「買い物と在庫」（買い物リスト・日用品）の行、最後に「設定」への入口。
 */

type Item = { checked: boolean }

export function LifeMenu({
  onNavigate,
  tomorrow,
  now = Date.now(),
}: {
  onNavigate: (path: string) => void
  /** 明日の日付（YYYY-MM-DD） */
  tomorrow: string
  now?: number
}) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [garbage, setGarbage] = useState<GarbageData | null>(null)
  const [lowItems, setLowItems] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    api<{ items: Item[] }>(`/prep/items?date=${tomorrow}`)
      .then((r) => live && setItems(r.items))
      .catch(() => {})
    api<GarbageData>('/garbage?days=2')
      .then((r) => live && setGarbage(r))
      .catch(() => {})
    // こんだてを使い始める前の家族では断られる（そのときは何も出さない）
    api<{ items: { low: boolean }[] }>('/kondate/items')
      .then((r) => live && setLowItems(r.items.filter((i) => i.low).length))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [tomorrow])

  const left = items ? items.filter((i) => !i.checked).length : null
  const total = items?.length ?? 0
  const tomorrowGarbage =
    garbage?.days.find((d) => d.date === addDays(todayYmd(now), 1))?.names ?? []

  return (
    <>
      <button
        type="button"
        onClick={() => onNavigate('/prep')}
        className="relative isolate flex min-h-36 w-full flex-col gap-2 overflow-hidden rounded-[1.3rem] ui-feature px-5 py-5 text-left"
      >
        <span className="flex items-center gap-1 font-bold font-heading text-[1.15rem] text-(--tab-strong)">
          明日の準備
          <ChevronRight aria-hidden className="size-4" />
        </span>
        <span className="max-w-[60%] text-muted-foreground text-sm">
          {left === null
            ? '起床の目安・傘・ゴミ・車と持ち物'
            : total === 0
              ? '持ち物はまだありません'
              : left === 0
                ? '持ち物はそろっています'
                : `持ち物はあと${left}つです`}
        </span>
        {total > 0 && (
          <span aria-hidden className="mt-1 h-1.5 w-[58%] overflow-hidden rounded-full bg-life/25">
            <span
              className="block h-full rounded-full bg-(--tab-strong)"
              style={{ width: `${((total - (left ?? 0)) / total) * 100}%` }}
            />
          </span>
        )}
        <img
          src="/api/assets/art/backpack.png"
          alt=""
          aria-hidden
          className="ui-art -translate-y-1/2 absolute top-1/2 right-4 -z-10 w-24"
          onError={(e) => {
            e.currentTarget.style.display = 'none'
          }}
        />
      </button>

      <Card>
        <Row onClick={() => onNavigate('/life/guide')}>
          <span className="flex items-center gap-2">
            <BookOpen aria-hidden className="size-5 shrink-0 text-life-strong" />
            使い方ガイド
          </span>
        </Row>
      </Card>
      <Section id="life-family" title="家族のこと">
        <Card>
          <Row
            aside={tomorrowGarbage.length > 0 ? `明日は${tomorrowGarbage.join('、')}` : undefined}
            onClick={() => onNavigate('/life/garbage')}
          >
            ゴミ出し
          </Row>
        </Card>
      </Section>

      <Section id="life-shopping" title="買い物と在庫">
        <Card>
          <Row onClick={() => onNavigate('/kondate/shopping')}>買い物リスト</Row>
          <Row
            aside={lowItems ? `残り少ない${lowItems}つ` : undefined}
            onClick={() => onNavigate('/life/items')}
          >
            日用品
          </Row>
        </Card>
      </Section>

      <Section
        id="life-settings"
        title="設定"
        action={
          <SectionAction icon="more" onClick={() => onNavigate('/life/settings')}>
            家族・通知・文字
          </SectionAction>
        }
      >
        {null}
      </Section>
    </>
  )
}

/** タブの中の画面から、暮らしの入口へ戻る */
export function BackToLife({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onNavigate('/life')}
      className="-mt-2 inline-flex min-h-11 items-center gap-1 self-start font-semibold text-(--tab-strong) text-sm"
    >
      <ChevronLeft aria-hidden className="size-4" />
      暮らし
    </button>
  )
}
