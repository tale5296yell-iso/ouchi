import { Check, ChevronLeft, ChevronRight, Lock, Plus, Repeat } from 'lucide-react'
import { useEffect, useState } from 'react'

import { cameFromHome, useSearch } from '@/app/usePath'
import { memberInk } from '@/family/colors'
import { ApiError, api } from '@/lib/api'
import type { Todo } from '@/todo/types'
import { CarConflicts } from './CarConflicts'
import { loadMonth, saveMonth } from './cache'
import {
  addMonths,
  DAY,
  dayLabel,
  monthGrid,
  overlapsDay,
  parseDate,
  sameYmd,
  startOfDay,
  timeLabel,
  WEEKDAYS,
  weekdayOf,
  type Ymd,
  ymdOf,
} from './date'
import { EventDetail } from './EventDetail'
import { EventForm } from './EventForm'
import { describeRule } from './repeat'
import { type CarView, type DetailedEvent, type EventView, isDetailed, type Member } from './types'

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
      /** 読んだ範囲と、読んだときの再読み込みの番号（ホームからの編集の確かめに使う） */
      from: number
      to: number
      reload: number
      /** 端末の控えを出しているとき、その時点（ミリ秒） */
      savedAt?: number
    }

type View =
  | { kind: 'month' }
  | { kind: 'form'; event?: DetailedEvent; mode?: 'event' | 'occurrence' | 'split' }
  | { kind: 'scope'; event: DetailedEvent }
  | { kind: 'detail'; event: DetailedEvent }

const BUSY_COLOR = '#9aa5a0'

function dotColor(e: EventView, members: Map<string, Member>): string {
  if (!isDetailed(e) || !e.ownerMemberId) return BUSY_COLOR
  return members.get(e.ownerMemberId)?.color ?? BUSY_COLOR
}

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

function weekLabel(from: number) {
  const a = ymdOf(from)
  const b = ymdOf(from + 6 * DAY)
  return a.m === b.m ? `${a.m}月${a.d}日〜${b.d}日` : `${a.m}月${a.d}日〜${b.m}月${b.d}日`
}

/**
 * 週・リストの表示（PR 3-5）：日ごとに予定を時刻順に並べる。
 * 週は7日すべて（予定の無い日も）、リストは予定のある日だけ
 */
function DaysView({
  from,
  days,
  today,
  events,
  members,
  status,
  onRetry,
  openEvent,
  onAdd,
  compact,
}: {
  from: number
  days: number
  today: Ymd
  events: EventView[]
  members: Map<string, Member>
  status: Data
  onRetry: () => void
  openEvent: (e: EventView) => (() => void) | undefined
  onAdd: (day: Ymd) => void
  compact: boolean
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
      items: events
        .filter((e) => overlapsDay(e, day))
        .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startAt - b.startAt),
    }))
    .filter((d) => !compact || d.items.length > 0)
  if (list.length === 0) {
    return (
      <p className="rounded-2xl bg-card p-4 text-ink/70 shadow-sm">この期間の予定はありません。</p>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {list.map(({ day, items }) => (
        <section
          key={`${day.y}-${day.m}-${day.d}`}
          aria-label={dayLabel(day)}
          className="flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className={`font-bold ${sameYmd(day, today) ? 'text-schedule-strong' : ''}`}>
              {dayLabel(day)}
              {sameYmd(day, today) ? '・今日' : ''}
            </h3>
            {!compact && status.savedAt === undefined && (
              <button
                type="button"
                onClick={() => onAdd(day)}
                aria-label={`${dayLabel(day)}に予定を追加`}
                className="grid size-11 place-items-center text-schedule-strong"
              >
                <Plus aria-hidden className="size-5" />
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-1 text-muted-foreground text-sm">予定なし</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {items.map((e) => (
                <li key={`${e.id}:${e.startAt}`}>
                  <EventRow event={e} day={day} members={members} onOpen={openEvent(e)} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}

export function SchedulePage({ userId, today = todayYmd() }: { userId: string; today?: Ymd }) {
  const [month, setMonth] = useState({ y: today.y, m: today.m })
  /** 表示の形：月（表と選んだ日）・週（選んだ日の週の7日）・リスト（選んだ日から30日） */
  const [mode, setMode] = useState<Mode>('month')
  const [view, setView] = useState<View>({ kind: 'month' })
  const [selected, setSelected] = useState<Ymd>(today)
  const [data, setData] = useState<Data>({ status: 'loading' })
  const [reload, setReload] = useState(0)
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

  useEffect(() => {
    void reload
    let alive = true
    setData({ status: 'loading' })
    Promise.all([
      api<{ events: EventView[] }>(`/events?from=${range.from}&to=${range.to}`),
      api<{ members: Member[] }>('/family'),
      api<{ reservations: CarView[] }>(`/car?from=${range.from}&to=${range.to}`),
    ])
      .then(([ev, fam, cr]) => {
        if (!alive) return
        saveMonth(userId, range.from, range.to, ev.events, fam.members, cr.reservations)
        setData({
          status: 'ok',
          events: ev.events,
          cars: cr.reservations,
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
  }, [range.from, range.to, reload, userId])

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
      setView({ kind: 'form' })
      setReturnHome(fromHome)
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
  /** 入力・編集を閉じた後：ホームから開いた物は、戻る操作でホームへ（元の位置に戻る） */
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
  // 終日の予定を先に、ほかは始まりの順（サーバーが始まりの順で返す）
  const dayEvents = events
    .filter((e) => overlapsDay(e, selected))
    .sort((a, b) => Number(b.allDay) - Number(a.allDay))
  const dayCars = (data.status === 'ok' ? data.cars : []).filter((r) => overlapsDay(r, selected))
  const dayEventIds = new Set(dayEvents.map((e) => e.id))
  const dayTodos = todos.filter(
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

  if (view.kind === 'form') {
    return (
      <EventForm
        event={view.event}
        mode={view.mode}
        day={selected}
        members={[...members.values()]}
        onSaved={(e) => leaveForm(() => backToMonth(ymdOf(e.startAt)))}
        onDeleted={() => leaveForm(() => backToMonth())}
        onCancel={() => leaveForm(() => setView({ kind: 'month' }))}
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
          onClick={() => setView({ kind: 'month' })}
          className="min-h-11 rounded-xl px-4 text-ink/70"
        >
          やめる
        </button>
      </section>
    )
  }
  if (view.kind === 'detail') {
    return (
      <EventDetail
        event={view.event}
        members={members}
        todos={todos.filter((t) => t.eventId === view.event.id)}
        onBack={() => setView({ kind: 'month' })}
      />
    )
  }

  const addButton = (
    <button
      type="button"
      onClick={() => setView({ kind: 'form' })}
      disabled={data.status !== 'ok' || data.savedAt !== undefined}
      className="inline-flex min-h-11 items-center gap-1 px-2 font-bold text-schedule-strong disabled:opacity-40"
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
      <fieldset className="grid grid-cols-3 gap-1 rounded-[0.9rem] bg-(--tab-selected) p-1">
        <legend className="sr-only">表示の形</legend>
        {(['month', 'week', 'list'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`min-h-10 rounded-[0.7rem] text-sm transition ${
              mode === m
                ? 'bg-card font-bold text-schedule-strong inset-ring inset-ring-current'
                : 'text-muted-foreground'
            }`}
          >
            {MODE_LABELS[m]}
          </button>
        ))}
      </fieldset>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => move(-1)}
          aria-label={`前の${MODE_UNITS[mode]}`}
          className="grid size-11 place-items-center rounded-full text-schedule-strong"
        >
          <ChevronLeft aria-hidden />
        </button>
        <h2 className="text-xl text-schedule-strong" aria-live="polite">
          {mode === 'month'
            ? `${month.y}年${month.m}月`
            : mode === 'week'
              ? weekLabel(range.from)
              : `${dayLabel(selected)}から${LIST_DAYS}日間`}
        </h2>
        <button
          type="button"
          onClick={() => move(1)}
          aria-label={`次の${MODE_UNITS[mode]}`}
          className="grid size-11 place-items-center rounded-full text-schedule-strong"
        >
          <ChevronRight aria-hidden />
        </button>
      </div>

      {mode !== 'month' && (
        <DaysView
          from={range.from}
          days={mode === 'week' ? 7 : LIST_DAYS}
          today={today}
          events={events}
          members={members}
          status={data}
          onRetry={() => setReload((n) => n + 1)}
          openEvent={openEvent}
          onAdd={(day) => {
            setSelected(day)
            setView({ kind: 'form' })
          }}
          compact={mode === 'list'}
        />
      )}
      {mode === 'month' && (
        <>
          <section aria-label="月の予定" className="ui-card p-2">
            <div className="grid grid-cols-7 text-center text-muted-foreground text-sm">
              {WEEKDAYS.map((w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {grid.cells.map((day, i) => {
                // biome-ignore lint/suspicious/noArrayIndexKey: 前後の月の空のマスは中身が無く、並びも変わらない
                if (!day) return <div key={`blank-${i}`} />
                const list = events.filter((e) => overlapsDay(e, day))
                const isSelected = sameYmd(day, selected)
                const isToday = sameYmd(day, today)
                return (
                  <button
                    key={day.d}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${dayLabel(day)}${isToday ? '、今日' : ''}${
                      list.length ? `、予定${list.length}件` : ''
                    }`}
                    onClick={() => setSelected(day)}
                    className={`flex min-h-12 flex-col items-center justify-start gap-0.5 rounded-xl py-1 ${
                      isSelected
                        ? 'bg-schedule-strong font-bold text-on-strong'
                        : isToday
                          ? 'font-bold text-schedule-strong'
                          : ''
                    }`}
                  >
                    <span>{day.d}</span>
                    <span aria-hidden className="flex h-1.5 items-center gap-0.5">
                      {list.slice(0, 3).map((e) => (
                        <span
                          key={`${e.id}:${e.startAt}`}
                          className="size-1.5 rounded-full"
                          style={{
                            backgroundColor: isSelected ? 'currentColor' : dotColor(e, members),
                          }}
                        />
                      ))}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>

          <section aria-labelledby="day-title" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 id="day-title" className="text-lg">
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
            {data.status === 'ok' && dayEvents.length === 0 && (
              <p className="rounded-2xl bg-card p-4 text-ink/70 shadow-sm">
                この日の予定はありません。
              </p>
            )}
            {dayEvents.length > 0 && (
              <ul className="flex flex-col gap-2">
                {dayEvents.map((e) => (
                  <li key={`${e.id}:${e.startAt}`}>
                    <EventRow event={e} day={selected} members={members} onOpen={openEvent(e)} />
                  </li>
                ))}
              </ul>
            )}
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

          {data.status === 'ok' && (
            <section aria-labelledby="car-title" className="flex flex-col gap-3">
              <h2 id="car-title" className="text-lg">
                車の予約
              </h2>
              {dayCars.length === 0 ? (
                <p className="rounded-2xl bg-card p-4 text-ink/70 shadow-sm">
                  この日は車の予約はありません。
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {dayCars.map((r) => {
                    const who = r.reservedBy ? members.get(r.reservedBy) : undefined
                    return (
                      <li
                        key={r.id}
                        className="flex items-center justify-between gap-3 ui-card p-4"
                        style={{ borderLeft: `4px solid ${who?.color ?? BUSY_COLOR}` }}
                      >
                        <span>
                          <span className="sr-only">{r.label}：</span>
                          {timeLabel({ ...r, allDay: false }, selected)}
                        </span>
                        <span className="text-ink/70">{who?.displayName ?? ''}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </>
  )
}

function MemberMark({ m }: { m: Member }) {
  return (
    <span
      title={m.displayName}
      className="grid size-7 shrink-0 place-items-center rounded-full font-bold text-sm"
      style={{ backgroundColor: m.color, color: memberInk(m.color) }}
    >
      <span aria-hidden>{m.shortLabel}</span>
      <span className="sr-only">{m.displayName}</span>
    </span>
  )
}

function EventRow({
  event: e,
  day,
  members,
  onOpen,
}: {
  event: EventView
  day: Ymd
  members: Map<string, Member>
  onOpen?: () => void
}) {
  const time = timeLabel(e, day)
  if (!isDetailed(e)) {
    return (
      <div className="flex items-center gap-3 ui-card p-4">
        <span
          aria-hidden
          className="size-3 shrink-0 rounded-full"
          style={{ backgroundColor: BUSY_COLOR }}
        />
        <div className="min-w-0">
          <p className="font-bold text-ink/70">予定あり</p>
          <p className="text-ink/70 text-sm">{time}</p>
        </div>
      </div>
    )
  }
  const owner = e.ownerMemberId ? members.get(e.ownerMemberId) : undefined
  const who = e.memberIds.map((id) => members.get(id)).filter((m): m is Member => Boolean(m))
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      className="flex w-full items-start gap-3 rounded-2xl bg-card p-4 text-left shadow-sm"
      style={{ borderLeft: `4px solid ${owner?.color ?? BUSY_COLOR}` }}
    >
      <div className="min-w-0 flex-1">
        {/* 長い件名は2行で省く（全文はフォーム・詳細で見る） */}
        <p className="line-clamp-2 break-words font-bold">{e.title}</p>
        <p className="text-ink/70 text-sm">
          {time}
          {e.location ? ` ・ ${e.location}` : ''}
        </p>
        {e.rrule && (
          <p className="mt-1 flex items-center gap-1 text-muted-foreground text-xs">
            <Repeat aria-hidden className="size-3" />
            {describeRule(e.rrule, ymdOf(e.startAt))}
          </p>
        )}
        {e.mine && e.visibility !== 'full' && (
          <p className="mt-1 inline-flex items-center gap-1 text-muted-foreground text-xs">
            <Lock aria-hidden className="size-3" />
            {e.visibility === 'private' ? '自分だけ' : '家族には時間だけ'}
          </p>
        )}
      </div>
      <div className="flex shrink-0 gap-1">
        {(who.length ? who : owner ? [owner] : []).map((m) => (
          <MemberMark key={m.id} m={m} />
        ))}
      </div>
    </button>
  )
}
