import { Check, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'

import { TitleActions } from '@/app/Layout'
import { cameFromHome, useSearch } from '@/app/usePath'
import { ApiError, api } from '@/lib/api'
import { EventPreparation } from '@/prep/EventPreparation'
import { PackingScope } from '@/prep/PackingScope'
import { useEventShopping } from '@/prep/useEventShopping'
import type { Todo } from '@/todo/types'
import { Sheet } from '@/ui/Sheet'
import { CarConflicts } from './CarConflicts'
import { loadMonth, saveMonth } from './cache'
import { readCalendar } from './calendar'
import { DayTimeline } from './DayTimeline'
import {
  addMonths,
  DAY,
  dayLabel,
  monthGrid,
  overlapsDay,
  parseDate,
  sameYmd,
  startOfDay,
  weekdayOf,
  type Ymd,
  ymdOf,
} from './date'
import { EventDetail } from './EventDetail'
import { EventForm } from './EventForm'
import { MonthCalendar } from './MonthCalendar'
import { dayTimeline } from './timeline'
import { type CarView, type DetailedEvent, type EventView, isDetailed, type Member } from './types'
import { WeekDashboard, WeekHeader, WeekNotices } from './WeekDashboard'
import { WeekOverview } from './WeekOverview'

/*
 * 予定のタブ：月間の表示と、選んだ日の一覧（PR 2-2）と、追加・編集・詳細への入口（PR 2-3）。
 * 家族の予定は、サーバーが見る人に合わせて削った項目だけを使う（server/events/share.ts）。
 * 「時間帯のみ共有」は、時間と「予定あり」だけ。登録者の色・1文字も出さない（決定 12-A）。
 * U2-3（home-u2.md の 9章）：ホームから開く入口
 * - ?d=YYYY-MM-DD でその日を開く。&new=1 でその日の入力。&e=<予定 ID> で本人の単発の予定の編集
 *   （開く前に取り直した一覧で確かめる。見えない・取り消された・繰り返し・特定できないときは別の物を開かず「見つかりません」）
 * - ホームから開いた入力・編集は、閉じる・保存の後に戻る操作でホームへ戻す（ホームの元の位置に戻る）
 */

type Data =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ok'
      events: EventView[]
      members: Map<string, Member>
      cars: CarView[]
      tokens?: ReadonlyMap<string, string>
      links?: ReadonlyMap<EventView, CarView>
      /** 読んだ範囲と、読んだときの再読み込みの番号（ホームからの編集の確かめに使う） */
      from: number
      to: number
      reload: number
      /** 端末の控えを出しているとき、その時点（ミリ秒） */
      savedAt?: number
    }

type View =
  | { kind: 'month' }
  | { kind: 'form'; event: DetailedEvent; mode?: 'event' | 'occurrence' | 'split' }
  | { kind: 'scope'; event: DetailedEvent }
  | { kind: 'detail'; event: DetailedEvent }

function todayYmd(): Ymd {
  return ymdOf(Math.floor(Date.now() / 1000))
}

type Mode = 'month' | 'week' | 'list'
const MODE_LABELS: Record<Mode, string> = { month: '月', week: '週', list: 'リスト' }
const MODE_UNITS: Record<Mode, string> = { month: '月', week: '週', list: '30日' }
/** リストで並べる日数 */
const LIST_DAYS = 30

/** 表示の形ごとの、読む期間 [from, to) */
function rangeOf(mode: Mode, grid: { from: number; to: number }, selected: Ymd) {
  if (mode === 'month') return { from: grid.from, to: grid.to }
  const day = startOfDay(selected)
  if (mode === 'week') {
    const from = day - weekdayOf(selected) * DAY
    return { from, to: from + 7 * DAY }
  }
  return { from: day, to: day + LIST_DAYS * DAY }
}

/** 予定・予約のある日だけを日付順にまとめるリスト。 */
function DaysView({
  from,
  days,
  today,
  events,
  cars,
  members,
  status,
  onRetry,
  openEvent,
}: {
  from: number
  days: number
  today: Ymd
  events: EventView[]
  cars: CarView[]
  members: Map<string, Member>
  status: Data
  onRetry: () => void
  openEvent: (e: EventView) => (() => void) | undefined
}) {
  if (status.status === 'loading') return <p className="text-ink/70">読み込んでいます…</p>
  if (status.status === 'error') {
    return (
      <div className="flex flex-col gap-2 ui-card p-4">
        <p role="alert">予定を読み込めませんでした。{status.message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="min-h-11 self-start rounded-xl border border-input px-4 font-bold"
        >
          もう一度
        </button>
      </div>
    )
  }
  const list = Array.from({ length: days }, (_, i) => ymdOf(from + i * DAY))
    .map((day) => ({
      day,
      items: dayTimeline(day, events, cars, status.links),
    }))
    .filter((d) => d.items.length > 0)
  if (list.length === 0) {
    return (
      <p className="rounded-2xl bg-card p-4 text-ink/70 shadow-sm">この期間の予定はありません。</p>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {list.map(({ day, items }) => (
        <section key={startOfDay(day)} aria-label={dayLabel(day)} className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className={`font-bold ${sameYmd(day, today) ? 'text-schedule-strong' : ''}`}>
              {dayLabel(day)}
              {sameYmd(day, today) ? '・今日' : ''}
            </h3>
          </div>
          <DayTimeline entries={items} day={day} members={members} openEvent={openEvent} />
        </section>
      ))}
    </div>
  )
}

export function SchedulePage({
  userId,
  canEditPrep = false,
  memberId,
  familyId,
  onMismatch,
  today: fixedToday,
}: {
  userId: string
  canEditPrep?: boolean
  memberId?: string
  familyId?: string
  onMismatch?: () => void
  today?: Ymd
}) {
  const today = fixedToday ?? todayYmd()
  const [month, setMonth] = useState({ y: today.y, m: today.m })
  /** 表示の形：月（表と選んだ日）・週（選んだ日の週の7日）・リスト（選んだ日から30日） */
  const [mode, setMode] = useState<Mode>('month')
  const [view, setView] = useState<View>({ kind: 'month' })
  // 新規入力中も元の表示・選択日を保つ。週で別の日の「＋」を押しても一覧を並べ替えない。
  const [shoppingChanged, setShoppingChanged] = useState(false)
  const [weekOpen, setWeekOpen] = useState(false)
  const [creation, setCreation] = useState<{ day: Ymd; fromHome: boolean } | null>(null)
  const [selected, setSelected] = useState<Ymd>(today)
  const [result, setData] = useState<Data>({ status: 'loading' })
  const [reload, setReload] = useState(0)
  // 通信断では対応を消す。復帰時と表示中の定期更新で共有範囲の変更を取り込む。
  const [offline, setOffline] = useState(() => !navigator.onLine)
  useEffect(() => {
    const lost = () => {
      setOffline(true)
      clearLinks()
    }
    const clearLinks = () =>
      setData((prev) =>
        prev.status === 'ok' ? { ...prev, links: undefined, tokens: undefined } : prev,
      )
    const resume = () => {
      if (document.hidden) {
        clearLinks()
        return
      }
      setOffline(!navigator.onLine)
      if ((view.kind === 'month' || view.kind === 'detail') && navigator.onLine) {
        setReload((n) => n + 1)
      }
    }
    const timer = window.setInterval(
      () => {
        if (!document.hidden && navigator.onLine) resume()
      },
      3 * 60 * 1000,
    )
    window.addEventListener('offline', lost)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('offline', lost)
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [view.kind])
  // やること（カレンダーに出す物と、予定に紐づく物）。読めなくても予定は出す
  const [todos, setTodos] = useState<Todo[]>([])
  useEffect(() => {
    void reload
    let alive = true
    api<{ todos: Todo[] }>('/todos')
      .then((r) => alive && setTodos(r.todos))
      .catch(() => alive && setTodos([]))
    return () => {
      alive = false
    }
  }, [reload])
  const grid = monthGrid(month.y, month.m)
  const range = rangeOf(mode, grid, selected)
  // 日曜0時に返却する前週の車も受け渡しの判定に含める。日別の表示範囲は変えない。
  const calendarFrom = mode === 'week' ? range.from - 60 : range.from
  // 月・週を動かした瞬間に、前の期間の結果で空き時間を示さない。
  const wantShopping = mode === 'week' && canEditPrep && !!memberId && !!familyId
  const current =
    offline && result.status === 'ok' ? { ...result, links: undefined, tokens: undefined } : result
  const data: Data =
    result.status === 'ok' &&
    (result.from !== range.from || result.to !== range.to || result.reload !== reload)
      ? { status: 'loading' }
      : current

  useEffect(() => {
    void reload
    let alive = true
    setData({ status: 'loading' })
    Promise.all([
      readCalendar(calendarFrom, range.to, wantShopping),
      api<{ members: Member[] }>('/family'),
    ])
      .then(([ev, fam]) => {
        if (!alive) return
        const { viewer } = ev
        if (
          viewer.userId !== userId ||
          (memberId !== undefined && viewer.memberId !== memberId) ||
          (familyId !== undefined && viewer.familyId !== familyId)
        ) {
          setTodos([])
          setData({ status: 'error', message: 'ログイン状態を確認してください。' })
          onMismatch?.()
          return
        }
        // 予定と予約の対応は画面だけで使い、月別の控えには加えない。
        const inRange = ev.events.filter((e) => e.endAt > range.from)
        saveMonth(
          userId,
          range.from,
          range.to,
          inRange,
          fam.members,
          ev.cars.filter((c) => c.endAt > range.from),
        )
        setData({
          status: 'ok',
          events: inRange,
          cars: ev.cars,
          tokens: document.hidden ? undefined : ev.tokens,
          links: document.hidden ? undefined : ev.links,
          members: new Map(fam.members.map((m) => [m.id, m])),
          from: range.from,
          to: range.to,
          reload,
        })
      })
      .catch((e: unknown) => {
        if (!alive) return
        // 通信が無いときは、最後に読めた控えを出す
        const saved =
          e instanceof ApiError && e.status === 0 ? loadMonth(userId, range.from, range.to) : null
        if (saved) {
          setData({
            status: 'ok',
            events: saved.events,
            cars: saved.cars ?? [],
            members: new Map(saved.members.map((m) => [m.id, m])),
            from: range.from,
            to: range.to,
            reload,
            savedAt: saved.savedAt,
          })
          return
        }
        setData({
          status: 'error',
          message: e instanceof ApiError ? e.message : 'うまくいきませんでした',
        })
      })
    return () => {
      alive = false
    }
  }, [
    calendarFrom,
    range.from,
    range.to,
    reload,
    userId,
    memberId,
    familyId,
    onMismatch,
    wantShopping,
  ])

  // ホームからの入口（?d=…&e=… / &new=1）
  const search = useSearch()
  const [pending, setPending] = useState<{ id: string; day: Ymd; minReload: number } | null>(null)
  const [missing, setMissing] = useState(false)
  const [returnHome, setReturnHome] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 検索条件が変わったときだけ読む（reload はその時点の値）
  useEffect(() => {
    const q = new URLSearchParams(search)
    const day = parseDate(q.get('d') ?? '')
    if (!day) return
    setSelected(day)
    setMonth({ y: day.y, m: day.m })
    setMissing(false)
    const fromHome = cameFromHome()
    const id = q.get('e')
    if (q.get('new') === '1') {
      setCreation({ day, fromHome })
    } else if (id) {
      // 取り直した一覧で確かめてから開く
      const next = reload + 1
      setReload(next)
      setPending({ id, day, minReload: next })
      setView({ kind: 'month' })
      setReturnHome(fromHome)
    } else {
      setView({ kind: 'month' })
    }
    // 使った入口は URL から外す（開き直し・読み込み直しで同じ編集を開かない。ホームから来た印は残す）
    window.history.replaceState(window.history.state, '', '/schedule')
  }, [search])
  useEffect(() => {
    if (!pending || data.status === 'loading') return
    if (data.status === 'error') {
      setPending(null)
      return
    }
    const dayStart = startOfDay(pending.day)
    if (data.reload < pending.minReload || dayStart < data.from || dayStart >= data.to) return
    setPending(null)
    const e = data.events.find(
      (x): x is DetailedEvent =>
        isDetailed(x) && x.id === pending.id && x.mine && !x.rrule && overlapsDay(x, pending.day),
    )
    if (e && data.savedAt === undefined) setView({ kind: 'form', event: e })
    else setMissing(true)
  }, [pending, data])
  /** 編集を閉じた後：ホームから開いた物は、戻る操作でホームへ（元の位置に戻る） */
  const leaveForm = (then: () => void) => {
    if (returnHome && cameFromHome()) {
      setReturnHome(false)
      window.history.back()
      return
    }
    setReturnHome(false)
    then()
  }

  const select = (day: Ymd) => {
    setSelected(day)
    setMonth({ y: day.y, m: day.m })
  }
  const move = (n: number) => {
    if (mode === 'month') {
      const next = addMonths(month.y, month.m, n)
      setMonth(next)
      setSelected(next.y === today.y && next.m === today.m ? today : { y: next.y, m: next.m, d: 1 })
      return
    }
    select(ymdOf(startOfDay(selected) + n * (mode === 'week' ? 7 : LIST_DAYS) * DAY))
  }
  const openEvent = (e: EventView) =>
    isDetailed(e) && data.status === 'ok' && data.savedAt === undefined
      ? () =>
          setView(
            !e.mine
              ? { kind: 'detail', event: e }
              : e.rrule
                ? { kind: 'scope', event: e }
                : { kind: 'form', event: e },
          )
      : undefined

  const events = data.status === 'ok' ? data.events : []
  const members = data.status === 'ok' ? data.members : new Map<string, Member>()
  const cars = data.status === 'ok' ? data.cars : []
  const entries = dayTimeline(selected, events, cars, data.status === 'ok' ? data.links : undefined)
  const shopping = useEventShopping({
    tokens: data.status === 'ok' ? data.tokens : undefined,
    onStale: () => {
      setShoppingChanged(true)
      setReload((n) => n + 1)
    },
    userId,
    memberId,
    familyId,
    from: range.from,
    to: range.to,
    onMismatch,
    events:
      mode === 'week' &&
      view.kind === 'month' &&
      canEditPrep &&
      data.status === 'ok' &&
      data.savedAt === undefined &&
      !offline
        ? events
        : undefined,
  })
  const preparation =
    data.status === 'ok' && !offline && data.savedAt === undefined
      ? (event: DetailedEvent) => (
          <EventPreparation
            key={`${event.id}:${event.startAt}`}
            event={event}
            canEdit={canEditPrep}
            shopping={shopping.forEvent(event)}
          />
        )
      : undefined
  const dayEventIds = new Set(
    entries.flatMap((entry) => (entry.kind === 'event' ? [entry.item.id] : [])),
  )
  const dayTodos = (data.status === 'ok' ? todos : []).filter(
    (t) =>
      (t.showOnCalendar &&
        t.dueAt !== null &&
        overlapsDay({ startAt: t.dueAt, endAt: t.dueAt + 1 }, selected)) ||
      (t.eventId !== null && dayEventIds.has(t.eventId)),
  )

  const backToMonth = (day?: Ymd) => {
    if (day) {
      setMonth({ y: day.y, m: day.m })
      setSelected(day)
    }
    setView({ kind: 'month' })
    setReload((n) => n + 1)
  }

  const prepScope =
    canEditPrep && memberId && familyId ? { userId, memberId, familyId, onMismatch } : undefined
  if (view.kind === 'form') {
    return (
      <EventForm
        prepScope={prepScope}
        event={view.event}
        mode={view.mode}
        day={selected}
        members={[...members.values()]}
        onSaved={(e) => leaveForm(() => backToMonth(ymdOf(e.startAt)))}
        onDeleted={() => leaveForm(() => backToMonth())}
        onCancel={() => leaveForm(() => backToMonth())}
      />
    )
  }
  if (view.kind === 'scope') {
    const e = view.event
    return (
      <section className="flex flex-col gap-3">
        <h2 className="break-words text-xl text-schedule-strong">{e.title}</h2>
        <p>繰り返しの予定です。どちらを変えますか？</p>
        <button
          type="button"
          onClick={() => setView({ kind: 'form', event: e, mode: 'occurrence' })}
          className="min-h-12 rounded-xl bg-schedule-strong font-bold text-on-strong"
        >
          この回だけ（{dayLabel(ymdOf(e.startAt))}）
        </button>
        <button
          type="button"
          onClick={async () => {
            try {
              // この回以降：繰り返しの中身に、この回の時刻と識別子を入れて開く。最初の回なら「すべて」と同じ
              const r = await api<{ event: DetailedEvent }>(`/events/${e.id}`)
              setView(
                e.occurrenceKey === r.event.startAt
                  ? { kind: 'form', event: r.event }
                  : {
                      kind: 'form',
                      mode: 'split',
                      event: {
                        ...r.event,
                        startAt: e.startAt,
                        endAt: e.endAt,
                        occurrenceKey: e.occurrenceKey,
                      },
                    },
              )
            } catch {
              setView({ kind: 'month' })
              setReload((n) => n + 1)
            }
          }}
          className="min-h-12 rounded-xl border border-input font-bold"
        >
          この回以降
        </button>
        <button
          type="button"
          onClick={async () => {
            try {
              // すべての回：繰り返しの元（最初の回の日時）を読み直して開く
              const r = await api<{ event: DetailedEvent }>(`/events/${e.id}`)
              setView({ kind: 'form', event: r.event })
            } catch {
              setView({ kind: 'month' })
              setReload((n) => n + 1)
            }
          }}
          className="min-h-12 rounded-xl border border-input font-bold"
        >
          すべての回
        </button>
        <button
          type="button"
          onClick={() => backToMonth()}
          className="min-h-11 rounded-xl px-4 text-ink/70"
        >
          やめる
        </button>
      </section>
    )
  }
  if (view.kind === 'detail') {
    if (data.status === 'loading') return <p>読み込んでいます…</p>
    // 再取得後は、同じ回を引き続き閲覧できる場合だけ詳細を表示する。
    const matches = events.includes(view.event)
      ? [view.event]
      : events.filter((e) => e.id === view.event.id && e.startAt === view.event.startAt)
    const event = matches[0]
    if (
      data.status !== 'ok' ||
      matches.length !== 1 ||
      !isDetailed(event) ||
      event.mine ||
      offline
    ) {
      return (
        <section>
          <p role="status">この予定の詳細を確認できません。</p>
          <button
            type="button"
            className="min-h-11 font-bold"
            onClick={() => setView({ kind: 'month' })}
          >
            もどる
          </button>
        </section>
      )
    }
    return (
      <EventDetail
        event={event}
        car={data.links?.get(event)}
        members={members}
        todos={todos.filter((t) => t.eventId === event.id)}
        onBack={() => setView({ kind: 'month' })}
      />
    )
  }

  const openCreation = (day: Ymd) => setCreation({ day, fromHome: false })
  const closeCreation = () => {
    setCreation(null)
    setWeekOpen(false)
    setShoppingChanged(false)
  }
  const addButton = (
    <button
      type="button"
      onClick={() => openCreation(selected)}
      aria-label={weekOpen ? `${dayLabel(selected)}に予定を追加` : undefined}
      disabled={data.status !== 'ok' || data.savedAt !== undefined || offline}
      className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-(--tab-selected) px-3 font-bold text-schedule-strong text-sm disabled:opacity-40"
    >
      <Plus aria-hidden className="size-5" />
      予定を追加
    </button>
  )

  return (
    <>
      {data.status === 'ok' && data.savedAt !== undefined && (
        <p role="status" className="rounded-xl bg-kondate/10 p-3 text-sm">
          通信がありません。{new Date(data.savedAt).getHours()}時
          {String(new Date(data.savedAt).getMinutes()).padStart(2, '0')}
          分の時点の内容です（家族の予定は時間だけ）。
        </p>
      )}
      {missing && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl bg-destructive-soft p-3.5 text-sm"
        >
          <p className="flex-1">
            予定が見つかりませんでした。取り消されたか、見られない予定です。この日の予定を出しています。
          </p>
          <button
            type="button"
            onClick={() => setMissing(false)}
            className="min-h-11 shrink-0 px-2 font-bold text-todo-strong"
          >
            閉じる
          </button>
        </div>
      )}
      {data.status === 'ok' && data.savedAt === undefined && (
        <CarConflicts key={reload} onChanged={() => setReload((n) => n + 1)} />
      )}
      <TitleActions>
        <fieldset className="grid min-w-0 grid-cols-[1fr_1fr_1.2fr] gap-[3px] rounded-[0.95rem] bg-(--tab-selected) p-[3px]">
          <legend className="sr-only">表示の形</legend>
          {(['month', 'week', 'list'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`min-h-[44px] min-w-[44px] whitespace-nowrap rounded-[0.7rem] text-[min(0.875rem,5.5vw)] transition ${
                mode === m
                  ? 'bg-card font-bold text-schedule-strong shadow-sm'
                  : 'text-muted-foreground'
              }`}
            >
              {MODE_LABELS[m]}
            </button>
          ))}
        </fieldset>
      </TitleActions>
      {mode === 'list' && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => move(-1)}
            aria-label={`前の${MODE_UNITS[mode]}`}
            className="grid size-11 shrink-0 place-items-center rounded-full text-schedule-strong"
          >
            <ChevronLeft aria-hidden />
          </button>
          <h2
            className="text-balance text-center text-[min(1.25rem,5.5vw)] text-schedule-strong"
            aria-live="polite"
          >
            {`${dayLabel(selected)}から${LIST_DAYS}日間`}
          </h2>
          <button
            type="button"
            onClick={() => move(1)}
            aria-label={`次の${MODE_UNITS[mode]}`}
            className="grid size-11 shrink-0 place-items-center rounded-full text-schedule-strong"
          >
            <ChevronRight aria-hidden />
          </button>
        </div>
      )}
      {mode === 'list' && <div className="flex justify-end">{addButton}</div>}
      {mode === 'week' && data.status === 'error' && !weekOpen && (
        <WeekHeader from={range.from} today={today} onMove={move} onSelect={select} />
      )}
      {mode === 'week' && data.status === 'ok' && (
        <WeekDashboard
          shopping={shopping.missing}
          from={range.from}
          today={today}
          selected={selected}
          events={events}
          members={members}
          cars={cars}
          offline={offline || data.savedAt !== undefined}
          links={data.links}
          todos={todos}
          onSelect={select}
          onMove={move}
          onDay={(day) => {
            select(day)
            setWeekOpen(true)
          }}
        />
      )}
      {(mode === 'list' || (mode === 'week' && data.status !== 'ok' && !weekOpen)) && (
        <DaysView
          from={range.from}
          days={LIST_DAYS}
          today={today}
          events={events}
          cars={cars}
          members={members}
          status={data}
          onRetry={() => setReload((n) => n + 1)}
          openEvent={openEvent}
        />
      )}
      {mode === 'month' && (
        <>
          <MonthCalendar
            month={month}
            today={today}
            selected={selected}
            cells={grid.cells}
            events={events}
            members={members}
            cars={cars}
            onSelect={select}
            onMove={move}
            onToday={() => select(fixedToday ?? todayYmd())}
          />
          <section aria-labelledby="day-title" className="-mt-1 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="day-title" aria-live="polite" className="text-lg">
                {dayLabel(selected)}
              </h2>
              {addButton}
            </div>
            {data.status === 'loading' && <p className="text-ink/70">読み込んでいます…</p>}
            {data.status === 'error' && (
              <div className="flex flex-col gap-2 ui-card p-4">
                <p role="alert">予定を読み込めませんでした。{data.message}</p>
                <button
                  type="button"
                  onClick={() => setReload((n) => n + 1)}
                  className="min-h-11 self-start rounded-xl border border-input px-4 font-bold"
                >
                  もう一度
                </button>
              </div>
            )}
            {data.status === 'ok' &&
              (entries.length ? (
                <DayTimeline
                  entries={entries}
                  day={selected}
                  members={members}
                  openEvent={openEvent}
                />
              ) : (
                <div className="ui-card p-4 text-muted-foreground">
                  <p>この日の予定はありません。</p>
                  {data.savedAt === undefined && (
                    <p className="mt-1 text-sm">この日は車の予約はありません。</p>
                  )}
                </div>
              ))}
          </section>

          {dayTodos.length > 0 && (
            <section aria-labelledby="day-todo-title" className="flex flex-col gap-3">
              <h2 id="day-todo-title" className="text-lg">
                やること
              </h2>
              <ul className="flex flex-col gap-2">
                {dayTodos.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 ui-card p-4">
                    <span
                      aria-hidden
                      className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${
                        t.done ? 'border-todo-strong bg-todo-strong text-on-strong' : 'border-input'
                      }`}
                    >
                      {t.done && <Check className="size-4" strokeWidth={3} />}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={`line-clamp-2 break-words ${t.done ? 'text-muted-foreground line-through' : ''}`}
                      >
                        {t.title}
                      </span>
                      <span className="sr-only">{t.done ? '（完了）' : '（未完了）'}</span>
                      {t.eventTitle && dayEventIds.has(t.eventId ?? '') && (
                        <span className="block text-muted-foreground text-xs">
                          予定：{t.eventTitle}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <Sheet
        open={creation !== null || weekOpen}
        stickyActions={creation !== null}
        onClose={closeCreation}
        reuseHistoryEntry={creation?.fromHome}
        labelledBy={creation ? 'event-form-title' : 'week-day-title'}
        tone="sheet-tone-schedule"
      >
        {creation ? (
          <EventForm
            prepScope={prepScope}
            day={creation.day}
            fromHome={creation.fromHome}
            members={[...members.values()]}
            onSaved={(e) => {
              closeCreation()
              // ホームからならシートが履歴を1つ戻す。予定タブでは保存した日を表示する。
              if (!creation?.fromHome) backToMonth(ymdOf(e.startAt))
            }}
            onDeleted={closeCreation}
            onCancel={weekOpen ? () => setCreation(null) : closeCreation}
          />
        ) : (
          <section
            data-tab="schedule"
            className="flex flex-col gap-3"
            aria-labelledby="week-day-title"
          >
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h2 id="week-day-title" className="text-lg">
                {dayLabel(selected)}
              </h2>
              {data.status === 'ok' && !offline && data.savedAt === undefined && addButton}
            </div>
            {data.status === 'loading' ? (
              <p role="status">読み込んでいます…</p>
            ) : data.status === 'error' ? (
              <div role="alert">
                <p>{data.message}</p>
                <button
                  type="button"
                  className="min-h-11 text-schedule-strong"
                  onClick={() => setReload((n) => n + 1)}
                >
                  もう一度
                </button>
              </div>
            ) : (
              <>
                {data.savedAt !== undefined && (
                  <p role="status">通信がありません。保存済みの予定です。</p>
                )}
                {shoppingChanged && (
                  <p role="status" className="rounded-xl bg-muted p-3 text-sm">
                    予定か買い物リストが変わったため、保存できませんでした。最新の内容をご確認ください。
                  </p>
                )}
                <WeekNotices
                  shopping={shopping.missing}
                  day={selected}
                  todos={todos}
                  events={events}
                  cars={cars}
                  offline={offline || data.savedAt !== undefined}
                />
                <WeekOverview
                  hideDays
                  from={range.from}
                  selected={selected}
                  today={today}
                  events={events}
                  members={members}
                  cars={cars}
                  offline={offline || data.savedAt !== undefined}
                  onSelect={select}
                />
                {entries.length ? (
                  <PackingScope.Provider
                    value={memberId && familyId ? { userId, memberId, familyId, onMismatch } : null}
                  >
                    <DayTimeline
                      preparation={preparation}
                      weekly
                      entries={entries}
                      day={selected}
                      members={members}
                      openEvent={offline ? () => undefined : openEvent}
                    />
                  </PackingScope.Provider>
                ) : (
                  <p className="ui-card p-4">この日の予定はありません。</p>
                )}
              </>
            )}
          </section>
        )}
      </Sheet>
    </>
  )
}
