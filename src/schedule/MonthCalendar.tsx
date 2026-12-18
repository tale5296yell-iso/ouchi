import { CarFront, ChevronLeft, ChevronRight } from 'lucide-react'
import { type CSSProperties, type Touch, type TouchEvent, useRef } from 'react'

import { dayLabel, overlapsDay, sameYmd, WEEKDAYS, type Ymd } from './date'
import { eventMembers } from './timeline'
import { type CarView, type EventView, isDetailed, type Member } from './types'
import './month-calendar.css'

type Props = {
  month: { y: number; m: number }
  cells: (Ymd | null)[]
  today: Ymd
  selected: Ymd
  events: EventView[]
  members: Map<string, Member>
  cars: CarView[]
  onSelect: (day: Ymd) => void
  onMove: (n: number) => void
  onToday: () => void
}

/** 端末の季節や時刻ではなく、開いた月に合わせる。 */
function Landscape({ month }: { month: number }) {
  const season = ['winter', 'spring', 'summer', 'autumn'][Math.floor((month % 12) / 3)]
  return (
    <svg
      aria-hidden
      className={`month-view ${season}`}
      viewBox="0 0 170 76"
      preserveAspectRatio="xMidYMax meet"
    >
      <circle cx="86" cy="21" r="12" fill="#ffd07c" />
      <path d="M7 74Q55 26 98 42T170 23V76H7" fill="currentColor" opacity=".25" />
      <path d="M0 76Q49 69 114 45T170 51V76" fill="currentColor" opacity=".45" />
      {season === 'winter' ? (
        <g fill="currentColor">
          <path d="M63 64l8-16h-4l7-14h-3l6-13 7 13h-3l7 14h-4l8 16Zm28-4 6-13h-3l8-16 8 16h-3l6 13Z" />
          <path d="M71 34l6-13 7 13-7-3Zm23 13 8-16 8 16-8-4Z" fill="var(--card)" />
        </g>
      ) : (
        <g fill="currentColor">
          <circle cx="73" cy="42" r="14" />
          <circle cx="95" cy="46" r="10" />
          <path
            d="M73 43v24m0-14-6-5m28 1v16"
            fill="none"
            stroke="var(--color-ink)"
            strokeWidth="2"
            opacity=".55"
          />
        </g>
      )}
      <path d="M0 76Q63 63 98 60T170 62V76" fill="var(--card)" opacity=".88" />
      <path d="M0 76Q38 59 88 68T170 64V76" fill="currentColor" opacity=".18" />
      <path d="M0 76Q72 62 120 69T170 67V76" fill="var(--card)" />
    </svg>
  )
}

// 省略の途中で絵文字を分割しない。予定の全文はその日を押して確認できる。
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja') : null
function shortName(event: EventView, limit: number) {
  if (!isDetailed(event)) return '予定'
  const name = event.title.trim()
  if (name === 'スイミング') return '水泳'
  return segmenter
    ? Array.from(segmenter.segment(name), (s) => s.segment)
        .slice(0, limit)
        .join('')
    : Array.from(name).slice(0, limit).join('')
}

export function MonthCalendar({
  month,
  today,
  selected,
  cells,
  events,
  members,
  cars,
  onSelect,
  onMove,
  onToday,
}: Props) {
  const start = useRef<Touch | null>(null)
  const suppressClickUntil = useRef(0)
  function endSwipe(e: TouchEvent) {
    const from = start.current
    start.current = null
    const to = e.changedTouches[0]
    if (!from || !to || from.identifier !== to.identifier) return
    const dx = to.clientX - from.clientX
    const dy = to.clientY - from.clientY
    if (Math.hypot(dx, dy) > 12) suppressClickUntil.current = e.timeStamp + 400
    if (Math.abs(dx) >= 54 && Math.abs(dx) > Math.abs(dy) * 2) onMove(dx < 0 ? 1 : -1)
  }

  return (
    <section
      aria-label="月の予定"
      className="month-calendar ui-card"
      onTouchStart={(e) => {
        suppressClickUntil.current = 0
        start.current = e.touches.length === 1 ? e.touches[0] : null
      }}
      onTouchEnd={endSwipe}
      onTouchCancel={() => {
        start.current = null
      }}
      onClickCapture={(e) => {
        // スワイプの直後に端末が同じ位置へ送ったクリックで、別の日を選ばない。
        if (e.timeStamp < suppressClickUntil.current && e.detail > 0) e.stopPropagation()
        suppressClickUntil.current = 0
      }}
    >
      <div className="month-heading">
        <Landscape month={month.m} />
        <button type="button" aria-label="前の月" onClick={() => onMove(-1)}>
          <span>
            <ChevronLeft size={20} aria-hidden />
          </span>
        </button>
        <h2 aria-live="polite" aria-label={`${month.y}年${month.m}月`}>
          <span>{month.y}年</span>
          {month.m}月
        </h2>
        <button type="button" aria-label="次の月" onClick={() => onMove(1)}>
          <span>
            <ChevronRight size={20} aria-hidden />
          </span>
        </button>
        <button type="button" className="ml-auto" onClick={onToday}>
          <span>今日</span>
        </button>
      </div>

      <div className="month-grid">
        {WEEKDAYS.map((w) => (
          <div key={w} className="month-weekday">
            {w}
          </div>
        ))}
        {cells.map((day, i) => {
          // biome-ignore lint/suspicious/noArrayIndexKey: 前後の月の空欄
          if (!day) return <div key={`blank-${i}`} />
          const list = events.filter((e) => overlapsDay(e, day))
          const first = list.find((e) => e.allDay) ?? list[0]
          const hasCar = cars.some((c) => overlapsDay(c, day))
          const now = sameYmd(day, today)
          const color = first && eventMembers(first, members)[0]?.color
          const label =
            dayLabel(day) +
            (now ? '、今日' : '') +
            (first ? `、予定${list.length}件` : '') +
            (hasCar ? '、車の予約あり' : '')
          return (
            <button
              key={day.d}
              type="button"
              className="month-day"
              aria-pressed={sameYmd(day, selected)}
              aria-current={now ? 'date' : undefined}
              aria-label={label}
              onClick={() => onSelect(day)}
            >
              <span className="month-date">
                <span className="month-number">{day.d}</span>
                {hasCar && <CarFront size={14} strokeWidth={2.3} aria-hidden />}
              </span>
              {first && (
                <span
                  className="month-tag"
                  aria-hidden
                  style={{ '--member': color } as CSSProperties}
                >
                  <span dir="auto">{shortName(first, list.length > 1 ? 2 : 3)}</span>
                  {list.length > 1 && <span>+{list.length - 1}</span>}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}
