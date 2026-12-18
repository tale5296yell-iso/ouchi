import { CalendarDays, CarFront, ChevronRight, Link2 } from 'lucide-react'
import { Fragment, useLayoutEffect, useRef } from 'react'

import { DAY, hhmm, startOfDay, ymdOf } from '@/schedule/date'
import {
  type CarView,
  type DetailedEvent,
  type EventView,
  isDetailed,
  type Member,
} from '@/schedule/types'
import { relationText, type SheetTarget } from './HomeSheets'
import { MemberAvatar } from './MemberAvatar'
import './timeline.css'

type Pair = { event: EventView; car: CarView }
type Span = { startAt: number; endAt: number }
type Props = {
  pairs: Pair[]
  cars: CarView[]
  members: Member[]
  now: number
  onOpenSheet?: (target: SheetTarget) => void
}

// 同じ応答で許可された組だけを使う。時刻・予定IDから対応を補わない。
function pick(pairs: Pair[], now: number, day: number) {
  const today = (x: Span) => x.startAt < day + DAY && x.endAt > day
  const choices = pairs.flatMap(({ event, car }) => {
    if (!isDetailed(event) || (!event.mine && event.visibility !== 'full')) return []
    const e = today(event) ? event : null
    const c = today(car) ? car : null
    const slots = [e, c].filter((x) => x !== null)
    if (!slots.length) return []
    // 日をまたぐ組で片方しか今日にかからないときは、その側だけを独立して残す。
    const active = slots.some((x) => x.startAt <= now && now < x.endAt)
    const next = Math.min(...slots.filter((x) => x.startAt > now).map((x) => x.startAt))
    const last = Math.max(...slots.map((x) => x.endAt))
    return [
      {
        event: e,
        car: c,
        rank: active ? 0 : Number.isFinite(next) ? 1 : 2,
        time: Number.isFinite(next) ? next : -last,
        count: slots.length,
      },
    ]
  })
  return choices.sort((a, b) => b.count - a.count || a.rank - b.rank || a.time - b.time)[0]
}

function scale(slots: Span[], day: number) {
  const start = Math.max(day, Math.min(...slots.map((x) => x.startAt)))
  const end = Math.min(day + DAY, Math.max(...slots.map((x) => x.endAt)))
  // 30分から始め、時刻の文字が重ならないよう最長でも4区間にする。
  const step =
    [1800, 3600, 7200, 10800, 21600].find(
      (s) => Math.ceil((end - day) / s) - Math.floor((start - day) / s) <= 4,
    ) ?? 21600
  const from = day + Math.floor((start - day) / step) * step
  const to = day + Math.ceil((end - day) / step) * step
  const position = (t: number) => (100 * (t - from)) / (to - from)
  const label = (t: number) => (t === day + DAY ? '24:00' : hhmm(t))
  return { from, to, position, label, step }
}

type Row = {
  slot: DetailedEvent | CarView
  title: string
  member?: Member
  label: string
  open: () => void
}

export function HomeTimeline({ pairs, cars, members, now, onOpenSheet }: Props) {
  const day = startOfDay(ymdOf(now))
  const selected = pick(pairs, now, day)
  if (!selected) return null
  const { event, car } = selected
  const rows: Row[] = []
  if (event)
    rows.push({
      slot: event,
      title: event.title,
      label: '予定',
      open: () => onOpenSheet?.({ kind: 'event', event, members, now }),
    })
  function addCar(slot: CarView, label: string) {
    const member = members.find((m) => m.id === slot.reservedBy)
    rows.push({
      slot,
      member,
      title: slot.mine ? '自分' : (member?.displayName ?? '家族'),
      label,
      open: () => onOpenSheet?.({ kind: 'car', car: slot, cars, events: [], members, now }),
    })
  }
  if (car) {
    addCar(car, '車')
    // 続く予約から予定を推測せず、車の枠だけを同じ目盛りで表示する。
    const next = cars.find((c) => c.startAt === car.endAt && c.startAt < day + DAY)
    if (next) addCar(next, '次の予約')
  }
  return (
    <Timeline
      rows={rows}
      day={day}
      now={now}
      interactive={!!onOpenSheet}
      relation={event && car ? relationText(car, event) : null}
    />
  )
}

function Timeline({
  rows,
  day,
  now,
  interactive,
  relation,
}: {
  rows: Row[]
  day: number
  now: number
  interactive: boolean
  relation: string | null
}) {
  const panel = useRef<HTMLElement>(null)
  // 余白も rem なので端末の文字サイズの変化を検知できる。1.3倍からは正確な時刻の行だけにする。
  useLayoutEffect(() => {
    const el = panel.current
    if (!el) return
    const update = () =>
      el.toggleAttribute(
        'data-text-only',
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize) >= 16 * 1.3,
      )
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { from, to, position, label, step } = scale(
    rows.map((r) => r.slot),
    day,
  )
  const intervals = (to - from) / step
  return (
    <section ref={panel} className="ui-card home-timeline" aria-label="今日の時間軸">
      <div className="timeline-scale" aria-hidden>
        <span>{label(from)}</span>
        {intervals >= 3 && (
          <span className="timeline-wide" style={{ left: `${position(from + step)}%` }}>
            {label(from + step)}
          </span>
        )}
        <span className={intervals === 3 ? 'timeline-narrow' : ''}>{label((from + to) / 2)}</span>
        {intervals >= 3 && (
          <span className="timeline-wide" style={{ left: `${position(to - step)}%` }}>
            {label(to - step)}
          </span>
        )}
        <span>{label(to)}</span>
        {now >= from && now < to && (
          <span className="timeline-now" style={{ left: `${position(now)}%` }} />
        )}
      </div>
      {rows.map(({ slot, title, member, label: kind, open }) => {
        const event = 'title' in slot
        const Icon = event ? CalendarDays : CarFront
        const start = Math.max(day, slot.startAt)
        const end = Math.min(day + DAY, slot.endAt)
        const short = end - start < 1800
        return (
          <Fragment key={kind}>
            <button
              className={`timeline-row ${event ? 'text-schedule-strong' : 'text-home-strong'}`}
              type="button"
              disabled={!interactive}
              onClick={open}
            >
              <span className="timeline-info font-semibold text-sm">
                <span className="flex items-center gap-1">
                  {member ? (
                    <MemberAvatar member={member} size="small" />
                  ) : (
                    <Icon aria-hidden className="size-4 shrink-0" />
                  )}
                  {kind}
                </span>
                <span className="min-w-0 truncate font-bold text-base text-ink">{title}</span>
                <span className="timeline-time text-ink/80 tabular-nums">
                  {label(start)}
                  {short ? <br /> : ' – '}
                  {label(end)}
                </span>
                {interactive && (
                  <ChevronRight
                    aria-hidden
                    className="timeline-arrow size-4 text-muted-foreground"
                  />
                )}
              </span>
              <span aria-hidden className="timeline-track">
                <span
                  style={{
                    left: `min(${position(start)}%, 100% - 6px)`,
                    width: `${position(end) - position(start)}%`,
                  }}
                />
              </span>
              {slot.startAt < day && <span className="block text-sm">前日から続く</span>}
              {slot.endAt > day + DAY && (
                <span className="block text-right text-sm">翌日へ続く</span>
              )}
            </button>
            {kind === '車' && relation && (
              <p className="timeline-relation">
                <Link2 aria-hidden className="size-4 shrink-0" />
                <span>{relation}</span>
              </p>
            )}
          </Fragment>
        )
      })}
    </section>
  )
}
