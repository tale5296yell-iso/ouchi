import { ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import { useEffect, useState } from 'react'

import { ApiError, api } from '@/lib/api'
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

/*
 * 予定のタブ：月間の表示と、選んだ日の一覧（PR 2-2）。
 * 家族の予定は、サーバーが見る人に合わせて削った項目だけを使う（server/events/share.ts）。
 * 「時間帯のみ共有」は、時間と「予定あり」だけ。登録者の色・1文字も出さない（決定 12-A）。
 */

type Visibility = 'private' | 'busy' | 'full'

export type EventView =
  | {
      id: string
      mine: boolean
      visibility: Visibility
      title: string
      location: string | null
      memo: string | null
      category: string | null
      allDay: boolean
      startAt: number
      endAt: number
      ownerMemberId: string | null
      memberIds: string[]
    }
  | { id: string; mine: false; visibility: 'busy'; allDay: boolean; startAt: number; endAt: number }

type Member = { id: string; displayName: string; color: string; shortLabel: string }

type Data =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; events: EventView[]; members: Map<string, Member> }

const BUSY_COLOR = '#9aa5a0'

function isDetailed(e: EventView): e is Extract<EventView, { title: string }> {
  return 'title' in e
}

function dotColor(e: EventView, members: Map<string, Member>): string {
  if (!isDetailed(e) || !e.ownerMemberId) return BUSY_COLOR
  return members.get(e.ownerMemberId)?.color ?? BUSY_COLOR
}

function todayYmd(): Ymd {
  return ymdOf(Math.floor(Date.now() / 1000))
}

export function SchedulePage({ today = todayYmd() }: { today?: Ymd }) {
  const [month, setMonth] = useState({ y: today.y, m: today.m })
  const [selected, setSelected] = useState<Ymd>(today)
  const [data, setData] = useState<Data>({ status: 'loading' })
  const [reload, setReload] = useState(0)
  const grid = monthGrid(month.y, month.m)

  useEffect(() => {
    void reload
    let alive = true
    setData({ status: 'loading' })
    Promise.all([
      api<{ events: EventView[] }>(`/events?from=${grid.from}&to=${grid.to}`),
      api<{ members: Member[] }>('/family'),
    ])
      .then(([ev, fam]) => {
        if (!alive) return
        setData({
          status: 'ok',
          events: ev.events,
          members: new Map(fam.members.map((m) => [m.id, m])),
        })
      })
      .catch((e: unknown) => {
        if (!alive) return
        setData({
          status: 'error',
          message: e instanceof ApiError ? e.message : 'うまくいきませんでした',
        })
      })
    return () => {
      alive = false
    }
  }, [grid.from, grid.to, reload])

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

  return (
    <>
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
                      key={e.id}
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
        <h2 id="day-title" className="text-lg">
          {dayLabel(selected)}
        </h2>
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
              <li key={e.id}>
                <EventRow event={e} day={selected} members={members} />
              </li>
            ))}
          </ul>
        )}
      </section>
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
}: {
  event: EventView
  day: Ymd
  members: Map<string, Member>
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
    <div
      className="flex items-start gap-3 rounded-2xl bg-white p-4 shadow-sm"
      style={{ borderLeft: `4px solid ${owner?.color ?? BUSY_COLOR}` }}
    >
      <div className="min-w-0 flex-1">
        {/* 長い件名は2行で省く（全文は 2-3 の詳細で見る） */}
        <p className="line-clamp-2 break-words font-bold">{e.title}</p>
        <p className="text-ink/70 text-sm">
          {time}
          {e.location ? ` ・ ${e.location}` : ''}
        </p>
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
    </div>
  )
}
