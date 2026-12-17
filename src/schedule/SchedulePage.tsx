import { Check, ChevronLeft, ChevronRight, Lock, Plus, Repeat } from 'lucide-react'
import { useEffect, useState } from 'react'

import { ApiError, api } from '@/lib/api'
import type { Todo } from '@/todo/types'
import { CarConflicts } from './CarConflicts'
import { loadMonth, saveMonth } from './cache'
import {
  addMonths,
  dayLabel,
  monthGrid,
  overlapsDay,
  sameYmd,
  timeLabel,
  WEEKDAYS,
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
 */

type Data =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ok'
      events: EventView[]
      members: Map<string, Member>
      cars: CarView[]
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

export function SchedulePage({ userId, today = todayYmd() }: { userId: string; today?: Ymd }) {
  const [month, setMonth] = useState({ y: today.y, m: today.m })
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

  useEffect(() => {
    void reload
    let alive = true
    setData({ status: 'loading' })
    Promise.all([
      api<{ events: EventView[] }>(`/events?from=${grid.from}&to=${grid.to}`),
      api<{ members: Member[] }>('/family'),
      api<{ reservations: CarView[] }>(`/car?from=${grid.from}&to=${grid.to}`),
    ])
      .then(([ev, fam, cr]) => {
        if (!alive) return
        saveMonth(userId, grid.from, ev.events, fam.members, cr.reservations)
        setData({
          status: 'ok',
          events: ev.events,
          cars: cr.reservations,
          members: new Map(fam.members.map((m) => [m.id, m])),
        })
      })
      .catch((e: unknown) => {
        if (!alive) return
        // 通信が無いときは、最後に読めた控えを出す
        const saved = e instanceof ApiError && e.status === 0 ? loadMonth(userId, grid.from) : null
        if (saved) {
          setData({
            status: 'ok',
            events: saved.events,
            cars: saved.cars ?? [],
            members: new Map(saved.members.map((m) => [m.id, m])),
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
  }, [grid.from, grid.to, reload, userId])

  const move = (n: number) => {
    const next = addMonths(month.y, month.m, n)
    setMonth(next)
    setSelected(next.y === today.y && next.m === today.m ? today : { y: next.y, m: next.m, d: 1 })
  }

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
        onSaved={(e) => backToMonth(ymdOf(e.startAt))}
        onDeleted={() => backToMonth()}
        onCancel={() => setView({ kind: 'month' })}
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
          className="min-h-12 rounded-xl bg-schedule-strong font-bold text-white"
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
          className="min-h-12 rounded-xl border border-ink/20 font-bold"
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
          className="min-h-12 rounded-xl border border-ink/20 font-bold"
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
      {data.status === 'ok' && data.savedAt === undefined && (
        <CarConflicts key={reload} onChanged={() => setReload((n) => n + 1)} />
      )}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => move(-1)}
          aria-label="前の月"
          className="grid size-11 place-items-center rounded-full text-schedule-strong"
        >
          <ChevronLeft aria-hidden />
        </button>
        <h2 className="text-xl text-schedule-strong" aria-live="polite">
          {month.y}年{month.m}月
        </h2>
        <button
          type="button"
          onClick={() => move(1)}
          aria-label="次の月"
          className="grid size-11 place-items-center rounded-full text-schedule-strong"
        >
          <ChevronRight aria-hidden />
        </button>
      </div>

      <section aria-label="月の予定" className="rounded-2xl bg-white p-2 shadow-sm">
        <div className="grid grid-cols-7 text-center text-ink/60 text-sm">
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
                    ? 'bg-schedule-strong font-bold text-white'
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
                        backgroundColor: isSelected ? 'white' : dotColor(e, members),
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
          <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
            <p role="alert">予定を読み込めませんでした。{data.message}</p>
            <button
              type="button"
              onClick={() => setReload((n) => n + 1)}
              className="min-h-11 self-start rounded-xl border border-ink/20 px-4 font-bold"
            >
              もう一度
            </button>
          </div>
        )}
        {data.status === 'ok' && dayEvents.length === 0 && (
          <p className="rounded-2xl bg-white p-4 text-ink/70 shadow-sm">
            この日の予定はありません。
          </p>
        )}
        {dayEvents.length > 0 && (
          <ul className="flex flex-col gap-2">
            {dayEvents.map((e) => (
              <li key={`${e.id}:${e.startAt}`}>
                <EventRow
                  event={e}
                  day={selected}
                  members={members}
                  onOpen={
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
                  }
                />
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
              <li key={t.id} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
                <span
                  aria-hidden
                  className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${
                    t.done ? 'border-todo-strong bg-todo-strong text-white' : 'border-ink/30'
                  }`}
                >
                  {t.done && <Check className="size-4" strokeWidth={3} />}
                </span>
                <span className="min-w-0">
                  <span
                    className={`line-clamp-2 break-words ${t.done ? 'text-ink/50 line-through' : ''}`}
                  >
                    {t.title}
                  </span>
                  <span className="sr-only">{t.done ? '（完了）' : '（未完了）'}</span>
                  {t.eventTitle && dayEventIds.has(t.eventId ?? '') && (
                    <span className="block text-ink/60 text-xs">予定：{t.eventTitle}</span>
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
            <p className="rounded-2xl bg-white p-4 text-ink/70 shadow-sm">
              この日は車の予約はありません。
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {dayCars.map((r) => {
                const who = r.reservedBy ? members.get(r.reservedBy) : undefined
                return (
                  <li
                    key={r.id}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm"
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
  )
}

function MemberMark({ m }: { m: Member }) {
  return (
    <span
      title={m.displayName}
      className="grid size-7 shrink-0 place-items-center rounded-full font-bold text-sm text-white"
      style={{ backgroundColor: m.color }}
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
      <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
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
      className="flex w-full items-start gap-3 rounded-2xl bg-white p-4 text-left shadow-sm"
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
          <p className="mt-1 flex items-center gap-1 text-ink/60 text-xs">
            <Repeat aria-hidden className="size-3" />
            {describeRule(e.rrule, ymdOf(e.startAt))}
          </p>
        )}
        {e.mine && e.visibility !== 'full' && (
          <p className="mt-1 inline-flex items-center gap-1 text-ink/60 text-xs">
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
