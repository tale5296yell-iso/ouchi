import { CarFront, ChevronRight, Lock, Repeat } from 'lucide-react'
import type { CSSProperties } from 'react'
import { MemberAvatar } from '@/home/MemberAvatar'
import { agendaClock, DAY, hhmm, startOfDay, type Ymd, ymdOf } from './date'
import { describeRule } from './repeat'
import { type dayTimeline, eventMembers } from './timeline'
import { type CarView, type EventView, isDetailed, type Member } from './types'
import './day-timeline.css'

function TimeColumn({
  item,
  day,
}: {
  item: { startAt: number; endAt: number; allDay?: boolean }
  day: Ymd
}) {
  const start = startOfDay(day)
  const end = start + DAY
  // 深夜をまたぐ場合も端点の属する日を曖昧にしない。
  return (
    <span className="agenda-time">
      {item.allDay ? (
        '終日'
      ) : (
        <>
          <span className="sr-only">
            {agendaClock(item.startAt, start)} – {agendaClock(item.endAt, start)}
          </span>
          <span aria-hidden>{item.startAt < start ? '前日から' : hhmm(item.startAt)}</span>
          <span aria-hidden>{item.endAt > end ? '翌日へ' : agendaClock(item.endAt, start)}</span>
        </>
      )}
    </span>
  )
}

function Person({ member }: { member: Member }) {
  return (
    <span className="agenda-person" style={{ '--who': member.color } as CSSProperties}>
      {member.avatarKey && <MemberAvatar member={member} size="small" />}
      <span>{member.displayName}</span>
    </span>
  )
}

function CarNote({
  car,
  day,
  members,
  targets,
}: {
  car: CarView
  day: Ymd
  members: Map<string, Member>
  targets?: Member[]
}) {
  const start = startOfDay(day)
  const driver = car.reservedBy ? members.get(car.reservedBy) : undefined
  const same = targets?.length === 1 && targets[0].id === car.reservedBy
  return (
    <>
      <CarFront aria-hidden className="size-4 shrink-0" />
      {targets ? <span className="sr-only">車の予約</span> : <h3>車の予約</h3>}
      <span>
        <span className="inline-block">{agendaClock(car.startAt, start)}</span>
        {' – '}
        <span className="inline-block">{agendaClock(car.endAt, start)}</span>
      </span>
      {driver && !same && (
        <span>
          {targets ? '予約者 ' : ''}
          {driver.displayName}
        </span>
      )}
    </>
  )
}

export function DayTimeline({
  entries,
  day,
  members,
  openEvent,
}: {
  entries: ReturnType<typeof dayTimeline>
  day: Ymd
  members: Map<string, Member>
  openEvent: (e: EventView) => (() => void) | undefined
}) {
  // 移動した回と通常の回が同じ時刻に重なっても、別の行として扱う。
  const counts = new Map<string, number>()
  return (
    <ul className="agenda-list flex flex-col gap-2">
      {entries.map((entry) => {
        if (entry.kind === 'car') {
          const car = entry.item
          return (
            <li key={`car:${car.id}`} className="agenda-car">
              <CarNote car={car} day={day} members={members} />
            </li>
          )
        }
        const e = entry.item
        const base = `event:${e.id}:${e.startAt}`
        const count = counts.get(base) ?? 0
        counts.set(base, count + 1)
        const key = `${base}:${count}`
        if (!isDetailed(e))
          return (
            <li key={key}>
              <div className="agenda-row text-muted-foreground">
                <TimeColumn item={e} day={day} />
                <span aria-hidden className="agenda-marker" />
                <div className="font-bold">予定あり</div>
              </div>
            </li>
          )
        const who = eventMembers(e, members)
        const onOpen = openEvent(e)
        return (
          <li key={key}>
            <button
              type="button"
              className={entry.car ? 'agenda-row agenda-with-car' : 'agenda-row'}
              onClick={onOpen}
              disabled={!onOpen}
            >
              <TimeColumn item={e} day={day} />
              <span
                aria-hidden
                className="agenda-marker"
                style={{ backgroundColor: who[0]?.color }}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="line-clamp-2 break-words font-bold">{e.title}</span>
                {entry.car && (
                  <span className="agenda-car">
                    <CarNote car={entry.car} day={day} members={members} targets={who} />
                  </span>
                )}
                {e.location && (
                  <span className="line-clamp-2 break-words text-muted-foreground text-xs">
                    {e.location}
                  </span>
                )}
                {e.rrule && (
                  <span className="flex items-center gap-1 text-muted-foreground text-xs">
                    <Repeat aria-hidden className="size-3 shrink-0" />
                    {describeRule(e.rrule, ymdOf(e.startAt))}
                  </span>
                )}
                {e.mine && e.visibility !== 'full' && (
                  <span className="flex items-center gap-1 text-muted-foreground text-xs">
                    <Lock aria-hidden className="size-3 shrink-0" />
                    {e.visibility === 'private' ? '自分だけ' : '家族には時間だけ'}
                  </span>
                )}
                {who.length > 1 && (
                  <span className="flex flex-wrap gap-1">
                    {who.map((m) => (
                      <Person member={m} key={m.id} />
                    ))}
                  </span>
                )}
              </span>
              {who.length === 1 && <Person member={who[0]} />}
              {onOpen && (
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
