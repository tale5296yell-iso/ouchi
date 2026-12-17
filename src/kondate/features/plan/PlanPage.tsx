import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { CalendarDays, Copy, Lightbulb, List, RefreshCw, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { MAX_DISHES, type PlanSlot, useWeekPlan, type WeekPlan } from '@/kondate/api'
import { AppHeader } from '@/kondate/components/AppHeader'
import { QueryBoundary } from '@/kondate/components/QueryBoundary'
import { Button } from '@/kondate/components/ui/button'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { toast } from '@/kondate/components/ui/sonner'
import { hasAllergy } from '@/kondate/lib/allergen'
import { addDays, dayParts, formatWeekRange, startOfWeek, today } from '@/kondate/lib/date'
import { readJson, writeJson } from '@/kondate/lib/storage'
import { DESKTOP_QUERY, useMediaQuery } from '@/kondate/lib/useMediaQuery'
import { suppressTabSwipe } from '@/kondate/lib/useTabSwipe'
import { cn } from '@/kondate/lib/utils'
import { type DragMode, MealSlotCard } from './MealSlotCard'
import { MemoSheet } from './MemoSheet'
import { MoveSheet } from './MoveSheet'
import { RecipePickerSheet } from './RecipePickerSheet'
import { type DishRef, slotName, usePlanActions } from './usePlanActions'

/*
 * 週間献立ボード。スマホは日付タブで1日ずつ、PC は1日1行（昼・夜を横並び）で1週間を並べる。
 * 長押し（PC はドラッグ）で別の枠や日付タブへ動かせる。行き先に献立があれば入れ替え。
 * 枠の右下のコピーの持ち手を長押しで運ぶとコピー。行き先に献立があれば上書き。
 */

/**
 * 落とし先は、指（マウス）の下の枠を優先する。運んでいる見た目との重なりで決めると、
 * 右下の小さなコピーの持ち手から運んだときに、見た目がずれて隣の枠に落ちる
 */
const collisionDetection: CollisionDetection = (args) => {
  const under = pointerWithin(args)
  return under.length > 0 ? under : rectIntersection(args)
}

const HINT_KEY = 'kondate:hint-longpress-dismissed'
/** スマホの見た目: list=1週間を縦に並べる（既定）、day=日付タブで1日ずつ */
const VIEW_KEY = 'kondate:plan-view'
type PlanView = 'list' | 'day'

export function PlanPage() {
  const thisWeek = startOfWeek(today())
  // 週と日はアドレスに残す（レシピの詳細を見て戻ったとき、同じ日を開くため）
  const [params, setParams] = useSearchParams()
  const requested = params.get('week')
  const weekStart = requested === addDays(thisWeek, 7) ? requested : thisWeek
  const setWeekStart = (value: string) =>
    setParams(value === thisWeek ? {} : { week: value }, { replace: true })
  const week = useWeekPlan(weekStart)

  return (
    <>
      <AppHeader title="献立" subtitle={formatWeekRange(weekStart)} />
      <div className="mb-4">
        {/* 「AIで提案」は 2026-11-29 に廃止（AI に頼むは「AI に頼む」のチャットから）。週の切り替えを横いっぱいに */}
        <div
          role="tablist"
          aria-label="週の切り替え"
          className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 lg:max-w-md"
        >
          {(
            [
              [thisWeek, '今週'],
              [addDays(thisWeek, 7), '来週'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={weekStart === value}
              onClick={() => setWeekStart(value)}
              className={cn(
                'h-12 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                weekStart === value ? 'bg-card font-bold shadow-sm' : 'text-muted-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <QueryBoundary query={week} loading={<BoardSkeleton />}>
        {(data) => <Board key={data.weekStart} week={data} />}
      </QueryBoundary>
    </>
  )
}

function Board({ week }: { week: WeekPlan }) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY)
  const actions = usePlanActions()
  const navigate = useNavigate()
  const todayDate = today()
  const [params, setParams] = useSearchParams()
  const inWeek = (date: string | null) => week.days.some((d) => d.date === date)
  const requestedDay = params.get('day')
  const selectedDate = inWeek(requestedDay)
    ? (requestedDay as string)
    : inWeek(todayDate)
      ? todayDate
      : week.days[0].date
  const setSelectedDate = (date: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('day', date)
        return next
      },
      { replace: true },
    )
  /** 料理を選ぶシート。index があればその1品を変える、なければ足す */
  const [picking, setPicking] = useState<{ slot: PlanSlot; index: number | null } | null>(null)
  const [memo, setMemo] = useState<DishRef | null>(null)
  const [moving, setMoving] = useState<{ ref: DishRef; mode: DragMode } | null>(null)
  const [dragging, setDragging] = useState<{
    ref: DishRef
    mode: DragMode
    /** コピーのとき、もとの行の幅（運んでいる間の表示を、移動のときと同じ大きさにする） */
    width?: number
  } | null>(null)
  const [hintHidden, setHintHidden] = useState(() => readJson<boolean>(HINT_KEY) ?? false)
  const [view, setViewState] = useState<PlanView>(() =>
    readJson<PlanView>(VIEW_KEY) === 'day' ? 'day' : 'list',
  )
  const setView = (v: PlanView) => {
    setViewState(v)
    writeJson(VIEW_KEY, v)
  }
  const showList = isDesktop || view === 'list'

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  )

  const day = week.days.find((d) => d.date === selectedDate) ?? week.days[0]
  const allSlots = week.days.flatMap((d) => [d.lunch, d.dinner])
  const find = (date: string, slot: PlanSlot['slot']) =>
    allSlots.find((s) => s.date === date && s.slot === slot)

  function onDragStart(e: DragStartEvent) {
    // 長押しで料理を運んだ指の動きで、タブが切り替わらないように
    suppressTabSwipe()
    const data = e.active.data.current
    const slot = data?.slot as PlanSlot | undefined
    const index = (data?.index as number | undefined) ?? 0
    const mode = (data?.mode as DragMode | undefined) ?? 'move'
    const card = data?.card as { current: HTMLElement | null } | undefined
    setDragging(slot ? { ref: { slot, index }, mode, width: card?.current?.offsetWidth } : null)
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null)
    const data = e.active.data.current
    const fromSlot = data?.slot as PlanSlot | undefined
    if (!fromSlot || !e.over) return
    const from: DishRef = { slot: fromSlot, index: (data?.index as number | undefined) ?? 0 }
    // 日付タブに落としたら、その日の同じ枠（昼なら昼）へ
    const overDate = e.over.data.current?.dayDate as string | undefined
    const to = overDate
      ? find(overDate, fromSlot.slot)
      : (e.over.data.current?.slot as PlanSlot | undefined)
    if (!to) return
    if (data?.mode === 'copy') void actions.copy(from, to)
    else void actions.move(from, to)
  }

  const cardProps = (slot: PlanSlot, compact = false) => ({
    slot,
    compact,
    onOpen: (index: number) => {
      // レシピの献立は詳細へ。メモの献立はメモのシートで見る
      const recipe = slot.dishes[index]?.recipe
      if (recipe) {
        navigate(`/recipes/${recipe.id}`, {
          state: { from: 'plan', meal: slotName(slot.date, slot.slot) },
        })
      } else {
        setMemo({ slot, index })
      }
    },
    onAdd: () => setPicking({ slot, index: null }),
    onReplace: (index: number) => setPicking({ slot, index }),
    onMove: (index: number) => setMoving({ ref: { slot, index }, mode: 'move' }),
    onCopy: (index: number) => {
      if (hasAllergy(slot.dishes[index]?.ngMatches ?? [])) {
        toast('アレルギーの食材が入っているので、コピーできません')
        return
      }
      setMoving({ ref: { slot, index }, mode: 'copy' })
    },
    onSwapLunchDinner: () => {
      const other = find(slot.date, slot.slot === 'lunch' ? 'dinner' : 'lunch')
      if (other) void actions.swap(slot, other)
    },
    onRemove: (index: number) => void actions.remove({ slot, index }),
  })

  const dragged = dragging?.ref.slot.dishes[dragging.ref.index]
  const memoDish = memo?.slot.dishes[memo.index]
  const pickingDish = picking && picking.index !== null ? picking.slot.dishes[picking.index] : null

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      {!isDesktop && (
        <fieldset className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <legend className="sr-only">献立の見た目</legend>
          {(
            [
              ['list', '1週間の一覧', List],
              ['day', '1日ずつ', CalendarDays],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={cn(
                'flex h-12 items-center justify-center gap-2 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                view === value ? 'bg-card font-bold shadow-sm' : 'text-muted-foreground',
              )}
            >
              <Icon aria-hidden className="size-4" />
              {label}
            </button>
          ))}
        </fieldset>
      )}

      {!hintHidden && !isDesktop && (
        <div className="mb-4 flex items-start gap-2 rounded-md bg-muted py-1 pl-3 text-muted-foreground">
          <Lightbulb aria-hidden className="mt-2.5 size-5 shrink-0 max-[340px]:hidden" />
          <p className="flex-1 py-2">
            ヒント:
            {view === 'list'
              ? '料理を長押しすると、ほかの枠へドラッグで動かせます。右のコピーの印を長押しして運ぶとコピーです。「⋯」からもできます。'
              : '料理を長押しすると、もう一方の枠や上の日付へドラッグで動かせます。右のコピーの印を長押しして運ぶとコピーです。「⋯」からもできます。'}
          </p>
          <Button
            variant="ghost"
            size="icon"
            aria-label="ヒントを閉じる"
            onClick={() => {
              setHintHidden(true)
              writeJson(HINT_KEY, true)
            }}
          >
            <X />
          </Button>
        </div>
      )}

      {isDesktop ? (
        // PC: 1日を1行にして昼・夜を横に並べる（サイドバーがあると7列では料理名が読めないため）
        <div className="flex flex-col gap-2">
          {week.days.map((d) => {
            const { weekday, day: n } = dayParts(d.date)
            const isToday = d.date === todayDate
            return (
              <section
                key={d.date}
                aria-label={`${n}日（${weekday}）`}
                className="grid grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)] items-stretch gap-2"
              >
                <h2
                  className={cn(
                    'flex flex-col items-center justify-center rounded-lg',
                    isToday ? 'bg-accent font-bold' : 'text-muted-foreground',
                  )}
                >
                  <span className="text-sm">{isToday ? '今日' : weekday}</span>
                  <span className="text-lg tabular-nums">{n}日</span>
                </h2>
                <MealSlotCard {...cardProps(d.lunch, true)} />
                <MealSlotCard {...cardProps(d.dinner, true)} />
              </section>
            )
          })}
        </div>
      ) : showList ? (
        // スマホの一覧: 1日を1つのまとまりにして、昼・夜の枠を縦に並べる（1枠に最大4品を1品1行で）
        <div className="flex flex-col gap-3">
          {week.days.map((d) => {
            const { month, weekday, day: n } = dayParts(d.date)
            const isToday = d.date === todayDate
            return (
              <section
                key={d.date}
                aria-label={`${n}日（${weekday}）`}
                className="flex flex-col gap-1.5"
              >
                <h2
                  className={cn(
                    'flex items-center gap-2 px-1 tabular-nums',
                    isToday ? 'font-bold text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {month}/{n}（{weekday}）
                  {isToday && (
                    <span className="rounded-full bg-accent px-2 py-0.5 text-sm text-accent-foreground">
                      今日
                    </span>
                  )}
                </h2>
                <div className="flex flex-col gap-2">
                  <MealSlotCard {...cardProps(d.lunch, true)} />
                  <MealSlotCard {...cardProps(d.dinner, true)} />
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="曜日"
            className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1"
          >
            {week.days.map((d) => (
              <DayTab
                key={d.date}
                date={d.date}
                selected={d.date === day.date}
                isToday={d.date === todayDate}
                filledCount={[d.lunch, d.dinner].filter((s) => s.dishes.length > 0).length}
                onSelect={() => setSelectedDate(d.date)}
              />
            ))}
          </div>
          <section role="tabpanel" aria-label={dayLabel(day.date)} className="flex flex-col gap-3">
            <MealSlotCard {...cardProps(day.lunch)} />
            <MealSlotCard {...cardProps(day.dinner)} />
          </section>
        </>
      )}

      <DragOverlay>
        {dragging ? (
          // 移動は料理の行を運ぶ。コピーは行の右の小さな持ち手を運ぶので、
          // 持ち手の位置を右にそろえて、行と同じ幅で出す（移動と同じ見た目）。
          // 「コピー」の印は右上の縁に重ねて、料理名の幅を取らない
          <div
            className="relative flex items-center gap-2 rounded-lg border-2 border-primary bg-card p-3 font-bold shadow-xl"
            style={
              dragging.mode === 'copy' && dragging.width
                ? { position: 'absolute', right: 0, top: 0, width: dragging.width }
                : undefined
            }
          >
            <span aria-hidden className="text-2xl">
              {dragged?.recipe?.emoji ?? '📝'}
            </span>
            <span className="min-w-0 flex-1 break-words">
              {dragged?.recipe?.name ?? dragged?.entry.freeText}
            </span>
            {dragging.mode === 'copy' && (
              <span className="absolute -top-3 right-2 flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-sm whitespace-nowrap text-primary-foreground shadow-sm">
                <Copy aria-hidden className="size-4" />
                コピー
              </span>
            )}
          </div>
        ) : null}
      </DragOverlay>

      <RecipePickerSheet
        open={picking !== null}
        onOpenChange={(o) => !o && setPicking(null)}
        title={
          picking
            ? pickingDish
              ? `${slotName(picking.slot.date, picking.slot.slot)}の「${pickingDish.recipe?.name ?? pickingDish.entry.freeText}」を変える`
              : `${slotName(picking.slot.date, picking.slot.slot)}の献立`
            : ''
        }
        capacity={picking ? (pickingDish ? 1 : MAX_DISHES - picking.slot.dishes.length) : 1}
        currentRecipeId={pickingDish?.entry.recipeId ?? null}
        onPick={(dishes) => {
          if (!picking) return
          if (picking.index !== null && dishes[0]) {
            void actions.replace({ slot: picking.slot, index: picking.index }, dishes[0])
          } else {
            void actions.add(picking.slot, dishes)
          }
        }}
      />
      <MemoSheet
        open={memo !== null}
        onOpenChange={(o) => !o && setMemo(null)}
        slotTitle={memo ? slotName(memo.slot.date, memo.slot.slot) : ''}
        text={memoDish?.entry.freeText ?? ''}
        action={
          <Button
            variant="outline"
            size="lg"
            onClick={() => {
              if (memo) setPicking({ slot: memo.slot, index: memo.index })
              setMemo(null)
            }}
          >
            <RefreshCw aria-hidden />
            献立を変える
          </Button>
        }
      />
      <MoveSheet
        open={moving !== null}
        onOpenChange={(o) => !o && setMoving(null)}
        week={week}
        source={moving?.ref ?? null}
        mode={moving?.mode}
        onPick={(target) => {
          if (!moving) return
          if (moving.mode === 'copy') void actions.copy(moving.ref, target)
          else void actions.move(moving.ref, target)
        }}
      />
    </DndContext>
  )
}

function dayLabel(date: string) {
  const { month, day, weekday } = dayParts(date)
  return `${month}/${day}（${weekday}）`
}

function DayTab({
  date,
  selected,
  isToday,
  filledCount,
  onSelect,
}: {
  date: string
  selected: boolean
  isToday: boolean
  filledCount: number
  onSelect: () => void
}) {
  const { weekday, day } = dayParts(date)
  // 長押しで運んだ料理を日付タブに落とせるようにする
  const drop = useDroppable({ id: `day:${date}`, data: { dayDate: date } })
  return (
    <button
      ref={drop.setNodeRef}
      type="button"
      role="tab"
      aria-selected={selected}
      aria-label={`${day}日（${weekday}）${isToday ? '・今日' : ''}・${filledCount}/2`}
      onClick={onSelect}
      className={cn(
        'flex min-h-16 min-w-12 flex-1 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        selected ? 'border-primary bg-accent font-bold' : 'bg-card',
        drop.isOver && 'ring-[3px] ring-primary',
      )}
    >
      <span className={cn('text-sm', !selected && 'text-muted-foreground')}>
        {isToday ? '今日' : weekday}
      </span>
      <span className="text-lg tabular-nums">{day}</span>
      <span aria-hidden className="flex gap-0.5">
        {[0, 1].map((i) => (
          <span
            key={i}
            className={cn('size-1.5 rounded-full', i < filledCount ? 'bg-primary' : 'bg-muted')}
          />
        ))}
      </span>
    </button>
  )
}

function BoardSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-16" />
      <Skeleton className="h-28" />
      <Skeleton className="h-28" />
    </div>
  )
}
