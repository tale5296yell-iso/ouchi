import { CarFront, ChevronLeft, ChevronRight, ListTodo, ShoppingBasket } from 'lucide-react'
import { MemberAvatar } from '@/home/MemberAvatar'
import type { Todo } from '@/todo/types'
import {
  carTimeLabel,
  DAY,
  dayLabel,
  hhmm,
  sameYmd,
  startOfDay,
  timeLabel,
  WEEKDAYS,
  weekdayOf,
  type Ymd,
  ymdOf,
} from './date'
import { MonthLandscape } from './MonthLandscape'
import { dayTimeline, eventMembers } from './timeline'
import { type CarView, type EventView, isDetailed, type Member } from './types'
import './week-dashboard.css'

type Sources = {
  todos: Todo[]
  events: EventView[]
  cars: CarView[]
  shopping?: ReadonlyMap<EventView, string[]>
  offline: boolean
}
type Props = Sources & {
  from: number
  today: Ymd
  selected: Ymd
  members: Map<string, Member>
  links?: ReadonlyMap<EventView, CarView>
  onDay: (day: Ymd) => void
  onMove: (n: number) => void
  onSelect: (day: Ymd) => void
}

const icons = { car: CarFront, todo: ListTodo, shopping: ShoppingBasket }
type Notice = { kind: keyof typeof icons; label: string; detail: string }

/** 件名、品名、期限は現在の応答で閲覧できるものだけ。手元の控えから催促しない。 */
function notices(day: Ymd, { cars, todos, events, shopping, offline }: Sources): Notice[] {
  if (offline) return []
  const start = startOfDay(day)
  const within = (t: number) => t >= start && t < start + DAY
  const notices: Notice[] = []
  // 0時ちょうどの受け渡しは後の予約の日に一度だけ表示する。
  const starts = new Set(cars.map((c) => c.startAt))
  const adjacent = cars
    .filter((c) => within(c.endAt) && starts.has(c.endAt))
    .map((c) => c.endAt)
    .sort((a, b) => a - b)
  if (adjacent.length)
    notices.push({
      kind: 'car',
      label: '受け渡し',
      detail: `${adjacent.map(hhmm).join('・')}の返却と次の出発が同時です。`,
    })
  const due = todos.filter(
    (t) => t.showOnCalendar && !t.done && t.dueAt !== null && within(t.dueAt),
  )
  if (due.length)
    notices.push({
      kind: 'todo',
      label: `期限 ${due.length}件`,
      detail: `期限のやること　${due.map((t) => t.title).join('、')}`,
    })
  if (shopping) {
    const names = events.flatMap((e) =>
      within(e.startAt) && isDetailed(e) && e.visibility === 'full' ? (shopping.get(e) ?? []) : [],
    )
    if (names.length)
      notices.push({
        kind: 'shopping',
        label: `未購入 ${names.length}品`,
        detail: `未購入　${names.join('、')}`,
      })
  }
  return notices
}

export function WeekNotices(props: Sources & { day: Ymd }) {
  return notices(props.day, props).map(({ kind, detail }) => {
    const Icon = icons[kind]
    return (
      <p key={kind} className={`wd-note wd-${kind}`}>
        <Icon aria-hidden size={18} />
        {detail}
      </p>
    )
  })
}

export function WeekHeader({
  from,
  today,
  onMove,
  onSelect,
}: Pick<Props, 'from' | 'today' | 'onMove' | 'onSelect'>) {
  const a = ymdOf(from)
  const b = ymdOf(from + 6 * DAY)
  const current = from <= startOfDay(today) && startOfDay(today) < from + 7 * DAY
  return (
    <div className="ui-card wd-header">
      <MonthLandscape month={a.m} />
      <button type="button" aria-label="前の週" onClick={() => onMove(-1)}>
        <ChevronLeft aria-hidden />
      </button>
      <div>
        <div className="wd-year">
          {a.y}年{current && '　今週'}
        </div>
        <h2 className={a.m !== b.m ? 'wd-cross' : undefined} aria-live="polite">
          {a.m}月{a.d}日〜{a.m !== b.m && `${b.m}月`}
          {b.d}日
        </h2>
      </div>
      {!current && (
        <button
          type="button"
          className="wd-reset"
          aria-label="今週に戻る"
          onClick={() => onSelect(today)}
        >
          今週
        </button>
      )}
      <button type="button" aria-label="次の週" onClick={() => onMove(1)}>
        <ChevronRight aria-hidden />
      </button>
    </div>
  )
}

function DayRow({ day, alerts, props }: { day: Ymd; alerts: Notice[]; props: Props }) {
  const { events, cars, members, today, selected, onDay, offline, links } = props
  const entries = dayTimeline(day, events, cars, offline ? undefined : links)
  const appointments = entries.filter((e) => e.kind === 'event')
  const first = appointments[0]
  const reservation = entries.find((e) => e.kind === 'car')
  const hasCar = !!reservation || appointments.some((e) => e.car)
  const current = sameYmd(day, today)
  const title = first
    ? isDetailed(first.item)
      ? first.item.title
      : '予定あり'
    : reservation
      ? '車の予約'
      : '予定なし'
  const moment = first?.item ?? reservation?.item
  const time = first
    ? !alerts.length && !hasCar
      ? timeLabel(first.item, day)
      : first.item.allDay
        ? '終日'
        : first.item.startAt < startOfDay(day)
          ? '前日から'
          : hhmm(first.item.startAt)
    : reservation
      ? carTimeLabel(reservation.item.startAt, reservation.item.endAt)
      : ''
  // 日の代表が匿名なら、ほかの予定の担当者を隣に載せて誤認させない。
  const ids = new Set(appointments.flatMap((e) => eventMembers(e.item, members).map((m) => m.id)))
  const people =
    first && isDetailed(first.item) ? Array.from(members.values()).filter((m) => ids.has(m.id)) : []
  return (
    <section aria-label={dayLabel(day)}>
      <button
        className="wd-row"
        type="button"
        aria-haspopup="dialog"
        aria-current={current ? 'date' : undefined}
        aria-pressed={sameYmd(day, selected)}
        onClick={() => onDay(day)}
      >
        <span className="sr-only">
          {dayLabel(day)}
          {current ? '、今日' : ''}、予定{appointments.length}件{hasCar ? '、車の予約あり' : ''}　
        </span>
        <span aria-hidden className="wd-date">
          <b>{day.d}</b>
          {WEEKDAYS[weekdayOf(day)]}
        </span>
        <span className="wd-summary">
          <span className="wd-title">
            <span className={moment ? '' : 'text-muted-foreground'}>{title}</span>
            {appointments.length > 1 && <small>ほか{appointments.length - 1}件</small>}
          </span>
          {(moment || alerts.length > 0) && (
            <span className="wd-meta">
              {moment && <span>{time}</span>}
              {hasCar && !alerts.some((n) => n.kind === 'car') && (
                <CarFront size={15} className="wd-car" aria-hidden />
              )}
              {alerts.map(({ kind, label }) => {
                const Icon = icons[kind]
                return (
                  <span key={kind} className={`wd-${kind}`}>
                    <Icon aria-hidden size={15} />
                    {label}
                  </span>
                )
              })}
            </span>
          )}
        </span>
        {people.length > 0 && (
          <span className="wd-people">
            <span className="sr-only">{people.map((m) => m.displayName).join('、')}</span>
            {people.slice(0, 4).map((m) => (
              <MemberAvatar key={m.id} member={m} />
            ))}
            {people.length > 4 && <small aria-hidden>+{people.length - 4}</small>}
          </span>
        )}
        <ChevronRight size={16} aria-hidden className="text-muted-foreground" />
      </button>
    </section>
  )
}

export function WeekDashboard(props: Props) {
  const { from, today, events, onDay } = props
  const days = WEEKDAYS.map((_, i) => {
    const day = ymdOf(from + i * DAY)
    return { day, alerts: notices(day, props) }
  })
  // 今日以降の日付が近い順。4件目以降も各日の行と明細に残る。
  const alerts = days
    .filter(({ day }) => startOfDay(day) >= startOfDay(today))
    .flatMap(({ day, alerts }) => alerts.map((alert) => ({ day, ...alert })))
  const count = events.filter((e) => e.startAt < from + 7 * DAY && e.endAt > from).length
  return (
    <div className="wd">
      <WeekHeader {...props} />
      {alerts.length > 0 && (
        <section aria-label="この週の確認事項">
          <div className="wd-heading">
            <h3>{days.some(({ day }) => sameYmd(day, today)) ? '今週' : 'この週'}の確認</h3>
            <span>
              {alerts.length > 3 && '直近3件 / 全'}
              {alerts.length}件
            </span>
          </div>
          <div className="wd-badges">
            {alerts.slice(0, 3).map(({ kind, label, day }) => {
              const Icon = icons[kind]
              return (
                <button
                  className={`wd-note wd-${kind}`}
                  type="button"
                  key={day.d + kind}
                  aria-haspopup="dialog"
                  aria-label={`${dayLabel(day)}、${label}`}
                  onClick={() => onDay(day)}
                >
                  <span>
                    <Icon aria-hidden size={16} />
                    {day.d}日 {WEEKDAYS[weekdayOf(day)]}
                    <ChevronRight aria-hidden size={14} />
                  </span>
                  <strong>{label}</strong>
                </button>
              )
            })}
          </div>
        </section>
      )}
      <div className="wd-heading">
        <h3>家族の予定</h3>
        <span>予定 {count}件</span>
      </div>
      <div className="ui-card wd-list">
        {days.map(({ day, alerts }) => (
          <DayRow key={day.d} day={day} alerts={alerts} props={props} />
        ))}
      </div>
    </div>
  )
}
