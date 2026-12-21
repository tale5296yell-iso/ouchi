import { CarFront } from 'lucide-react'

import { MemberAvatar } from '@/home/MemberAvatar'
import {
  DAY,
  dayLabel,
  hhmm,
  overlapsDay,
  sameYmd,
  startOfDay,
  WEEKDAYS,
  type Ymd,
  ymdOf,
} from './date'
import { eventMembers } from './timeline'
import type { CarView, EventView, Member } from './types'

type Props = {
  from: number
  today: Ymd
  selected: Ymd
  events: EventView[]
  members: Map<string, Member>
  cars: CarView[]
  onSelect: (day: Ymd) => void
  offline: boolean
  hideDays?: boolean
}

type Span = { id: string; startAt: number; endAt: number }

function clock(t: number, start: number) {
  return t === start + DAY ? '24:00' : hhmm(t)
}

/** 日本時間の当日分だけ。隣り合う予約の境目に空きを作らない。 */
function freeTimes(reservations: CarView[], start: number) {
  const gaps: string[] = []
  let cursor = start
  for (const r of reservations) {
    if (cursor < r.startAt) gaps.push(`${hhmm(cursor)}〜${hhmm(r.startAt)}`)
    cursor = Math.max(cursor, r.endAt)
  }
  if (cursor < start + DAY) gaps.push(`${hhmm(cursor)}〜24:00`)
  return gaps
}

function Track({ slots, start, color }: { slots: Span[]; start: number; color: string }) {
  return (
    <div className="week-track" style={{ color }}>
      {slots.map((slot) => {
        const a = Math.max(start, slot.startAt)
        const b = Math.min(start + DAY, slot.endAt)
        return (
          <span
            key={`${slot.id}-${slot.startAt}`}
            style={{
              left: `min(${((a - start) / DAY) * 100}%, 100% - 3px)`,
              width: `${((b - a) / DAY) * 100}%`,
            }}
          >
            <span className="sr-only">
              {clock(a, start)}〜{clock(b, start)}
            </span>
          </span>
        )
      })}
    </div>
  )
}

export function WeekOverview({
  from,
  today,
  selected,
  events,
  members,
  cars,
  onSelect,
  offline,
  hideDays,
}: Props) {
  const start = startOfDay(selected)
  const reservations = cars
    .filter((r) => overlapsDay(r, selected))
    .sort((a, b) => a.startAt - b.startAt)
  // 車の情報は人別の予定には使わない。匿名の時間帯は一つの独立した行に載せる。
  const byMember = new Map<Member | null, EventView[]>(
    [...members.values(), null].map((who) => [who, []]),
  )
  for (const event of events) {
    if (!overlapsDay(event, selected)) continue
    const people = eventMembers(event, members)
    for (const who of people.length ? people : [null]) {
      byMember.get(who)?.push(event)
    }
  }

  // 繰り返しの予約を作る183日から、毎日の更新間隔と前日の出発分を引く。
  const tooFar = start >= startOfDay(today) + 181 * DAY
  const gaps = freeTimes(reservations, start)

  return (
    <section aria-label="家族の予定と車の予約" className="ui-card week-overview">
      {!hideDays && (
        <div className="week-days">
          {WEEKDAYS.map((label, i) => {
            const day = ymdOf(from + i * DAY)
            const count = events.filter((e) => overlapsDay(e, day)).length
            const car = cars.some((r) => overlapsDay(r, day))
            const current = sameYmd(day, today)
            return (
              <button
                key={label}
                type="button"
                aria-label={`${dayLabel(day)}${current ? '、今日' : ''}、予定${count}件${car ? '、車の予約あり' : ''}`}
                aria-pressed={sameYmd(day, selected)}
                aria-current={current ? 'date' : undefined}
                onClick={() => onSelect(day)}
              >
                <span>{label}</span>
                <strong>{day.d}</strong>
                <span aria-hidden className="week-mark">
                  {count > 0 && <span />}
                  {car && <CarFront size={14} />}
                </span>
              </button>
            )
          })}
        </div>
      )}

      <div className="week-summary" aria-live="polite">
        <div className="week-row">
          <strong className="text-schedule-strong">{selected.d}日</strong>
          <div className="week-axis" aria-hidden>
            <span>0</span>
            <span>6</span>
            <span>12</span>
            <span>18</span>
            <span>24</span>
          </div>
        </div>
        {[...byMember]
          .filter(([, slots]) => slots.length > 0)
          .map(([who, slots]) => (
            <div key={who?.id ?? 'anonymous'} className="week-row">
              <span className="week-person flex min-w-0 items-center gap-1">
                {who && <MemberAvatar member={who} size="small" />}
                <span className="truncate">{who?.displayName ?? '予定あり'}</span>
              </span>
              <Track start={start} slots={slots} color={who?.color ?? 'var(--muted-foreground)'} />
            </div>
          ))}
        <div className="week-row text-home-strong">
          <span className="flex items-center gap-1 font-bold">
            <CarFront aria-hidden className="size-5" />車
          </span>
          <Track start={start} slots={reservations} color="var(--color-home-strong)" />
        </div>
        <div className="week-free">
          {offline ? (
            '通信がないため、車の空きは確認できません。'
          ) : tooFar ? (
            '先の繰り返し予約が揃うまで、車の空きは未確定です。'
          ) : (
            <>
              <span>車の空き（読込時点）</span>
              {gaps.length === 0 ? (
                <strong>空きなし</strong>
              ) : reservations.length === 0 ? (
                <strong>終日</strong>
              ) : (
                gaps.map((time) => <strong key={time}>{time}</strong>)
              )}
            </>
          )}
        </div>
      </div>
    </section>
  )
}
