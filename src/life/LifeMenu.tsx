import { BookOpen, ChevronLeft, ChevronRight, Settings, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'

import { addDays, dateLabel, type GarbageData, todayYmd } from '@/garbage/types'
import { useRefreshTick } from '@/home/useHomeData'
import { useTonight } from '@/home/useTonight'
import type { HomeData } from '@/kondate/api/schema'
import { ApiError, api } from '@/lib/api'
import { usePackingScope } from '@/prep/PackingScope'
import { Card, Row } from '@/ui/ui'
import { LifeArt, type LifePicture } from './LifeArt'

type Navigate = (path: string) => void

/** 通信失敗や未開通を空のリストと区別する。ほかのカードの表示は待たせない。 */
function useInfo<T extends object>(path: string) {
  const [data, setData] = useState<T | string>('読み込み中…')
  useEffect(() => {
    let live = true
    api<T>(path)
      .then((result) => live && setData(result))
      .catch((e: unknown) => {
        if (!live) return
        const error = e instanceof ApiError && e.status === 403 && e.data.error
        const closed =
          error && typeof error === 'object' && 'code' in error && error.code === 'kondate_closed'
        setData(closed ? 'こんだての利用前' : '取得できません')
      })
    return () => {
      live = false
    }
  }, [path])
  return data
}

function garbageSummary(data: GarbageData | string, tomorrow: string) {
  if (typeof data === 'string') return data
  const names = data.days?.find((d) => d.date === tomorrow)?.names
  if (names?.length) return `明日は${names.join('、')}`
  if (!data.days || !data.rules) return '取得できません'
  return data.rules.length ? '明日は収集なし' : '収集日を設定'
}

function stockSummary(data: { items: { low: boolean }[] } | string) {
  if (typeof data === 'string') return data
  if (!data.items) return '取得できません'
  if (!data.items.length) return '日用品を登録'
  const low = data.items.filter((i) => i.low).length
  return low ? `残り少ない${low}品` : '残り少ない物なし'
}

function shoppingSummary(data: HomeData | string, today: string) {
  if (typeof data === 'string') return data
  if (!data.shopping || data.date !== today) return '取得できません'
  const { total, checked } = data.shopping
  if (!Number.isInteger(total) || !Number.isInteger(checked) || checked < 0 || total < checked)
    return '取得できません'
  if (!total) return 'いつでも 0品'
  return checked === total ? 'いつでも 購入済み' : `いつでも あと${total - checked}品`
}

function Tile({
  picture,
  title,
  value,
  color,
  onClick,
}: {
  picture: LifePicture
  title: string
  value: string
  color: string
  onClick: () => void
}) {
  return (
    <button className={`ui-card ${color}`} type="button" onClick={onClick}>
      <span className="mb-1 flex items-center justify-between">
        <LifeArt picture={picture} />
        <ChevronRight aria-hidden className="size-4" />
      </span>
      <span className="font-bold font-heading leading-snug">{title}</span>
      <span
        className={`mt-1 text-ink text-sm leading-snug tabular-nums ${picture === 'garbage' ? 'line-clamp-2' : 'text-pretty'}`}
      >
        {value}
      </span>
    </button>
  )
}

export function LifeMenu({
  onNavigate,
  tomorrow,
  now,
}: {
  onNavigate: Navigate
  tomorrow: string
  now?: number
}) {
  const [date, setDate] = useState(tomorrow)
  useEffect(() => {
    setDate(tomorrow)
    if (now !== undefined) return
    // 暮らしを開いたまま日本時間で日付をまたぐときだけ、表示と取得対象を切り替える。
    let timer: number
    function schedule() {
      window.clearTimeout(timer)
      const next = addDays(todayYmd(), 1)
      timer = window.setTimeout(update, Date.parse(`${next}T00:00:00+09:00`) - Date.now() + 50)
    }
    function update() {
      setDate(addDays(todayYmd(), 1))
      schedule()
    }
    schedule()
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [tomorrow, now])
  return <Dashboard key={date} tomorrow={date} onNavigate={onNavigate} />
}

function Dashboard({ onNavigate, tomorrow }: { onNavigate: Navigate; tomorrow: string }) {
  const today = addDays(tomorrow, -1)
  const { tick } = useRefreshTick(tomorrow)
  const prep = useTonight(tomorrow, tick, usePackingScope(), false)
  const garbage = useInfo<GarbageData>('/garbage?days=2')
  const stock = useInfo<{ items: { low: boolean }[] }>('/kondate/items')
  // 既存の集計は「いつでも」だけ。この一覧を直接開き、来週の材料や在庫を含めない。
  const shopping = useInfo<HomeData>(`/kondate/home?date=${today}`)
  const items = prep.status === 'ok' ? prep.items : null
  const total = items?.length ?? 0
  const done = items?.filter((i) => i.checked).length ?? 0
  const missing = prep.status === 'checking' ? '読み込み中…' : '取得できません'

  return (
    <>
      <button
        type="button"
        onClick={() => onNavigate('/prep')}
        className="life-hero ui-feature text-left text-life-strong"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-semibold text-sm">{dateLabel(tomorrow)}</span>
          <span className="flex items-center gap-1 font-bold font-heading text-[1.4rem] leading-snug">
            明日の準備 <ChevronRight aria-hidden className="size-5 shrink-0" />
          </span>
          <span className="text-ink text-sm">
            {!items
              ? '起床の目安・傘・ゴミ・車と持ち物'
              : total === 0
                ? '持ち物はまだありません'
                : done === total
                  ? '持ち物はそろっています'
                  : `持ち物はあと${total - done}つです`}
          </span>
          {total > 0 && (
            <span aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-life/20">
              <span
                className="block h-full rounded-full bg-life-strong"
                style={{ width: `${(done / total) * 100}%` }}
              />
            </span>
          )}
        </span>
        <span aria-hidden className="life-hero-art">
          <Sparkles className="absolute top-0 right-0 size-5 text-kondate-strong" />
          <img
            src="/api/assets/art/backpack.png"
            alt=""
            className="drop-shadow-sm"
            onError={(e) => {
              if (e.currentTarget.parentElement) e.currentTarget.parentElement.hidden = true
            }}
          />
        </span>
      </button>

      <section className="life-grid" aria-label="暮らしの一覧">
        <Tile
          picture="garbage"
          title="ゴミ出し"
          value={garbageSummary(garbage, tomorrow)}
          color="text-home-strong"
          onClick={() => onNavigate('/life/garbage')}
        />
        <Tile
          picture="bag"
          title="明日の持ち物"
          value={
            !items ? missing : total === 0 ? '持ち物を追加' : `${total}点のうち${done}点準備済み`
          }
          color="text-life-strong"
          onClick={() => onNavigate('/prep')}
        />
        <Tile
          picture="stock"
          title="日用品"
          value={stockSummary(stock)}
          color="text-schedule-strong"
          onClick={() => onNavigate('/life/items')}
        />
        <Tile
          picture="shopping"
          title="買い物リスト"
          value={shoppingSummary(shopping, today)}
          color="text-kondate-strong"
          onClick={() => onNavigate('/kondate/shopping?tab=buy')}
        />
      </section>

      <Card>
        <Row onClick={() => onNavigate('/life/guide')}>
          <span className="flex items-center gap-2">
            <BookOpen aria-hidden className="size-5 shrink-0 text-life-strong" />
            使い方ガイド
          </span>
        </Row>
        <Row onClick={() => onNavigate('/life/settings')}>
          <span className="flex flex-wrap items-center gap-x-2">
            <Settings aria-hidden className="size-5 shrink-0 text-life-strong" />
            設定
            <span className="text-muted-foreground text-sm">家族・通知・文字</span>
          </span>
        </Row>
      </Card>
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
