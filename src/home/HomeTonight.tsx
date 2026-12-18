import { CalendarDays, Check, ChevronRight, MoonStar, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'

import type { Navigate } from '@/app/usePath'
import { type DayForecast, weatherText } from '@/prep/weather'
import { DAY, dayLabel, hhmm, startOfDay, ymdOf } from '@/schedule/date'
import { type EventView, isDetailed, type Member } from '@/schedule/types'
import { useFresh, useRefreshTick } from './useHomeData'
import type { PrepItem, Tonight } from './useTonight'
import { iconOf, iconSrc, sceneOf } from './weatherScene'

/*
 * 夜（20時から）の「明日の準備」の欄（段階U2 の U2-2。docs/plans/home-u2.md の 6章）。上部の直下に置く。
 * - 明日の最初の予定（件名は API が削った後の値。時間帯のみは「予定あり」）・明日の予報・進み具合の棒・チェックの行
 * - チェックの行は、まだの物を最大3件（この画面で押した行は、外せるように残す）。残りは「ほか n 件」で明日の準備の画面へ
 * - 押した瞬間に見た目を変え、失敗したら戻して知らせる（useTonight）。残数の変化は読み上げる
 */

const MAX_ROWS = 3

type Weather = { days: DayForecast[] | null }

const KIND_LABEL: Record<PrepItem['kind'], string | null> = {
  item: null,
  submit: '提出物',
  lunch: 'お弁当',
}

export function HomeTonight({ tonight, onNavigate }: { tonight: Tonight; onNavigate?: Navigate }) {
  const { items, total, remaining, status, date } = tonight
  const [y, m, d] = date.split('-').map(Number)
  const day = { y, m, d }
  const from = startOfDay(day)
  const { tick } = useRefreshTick(date)
  const members = useFresh<{ members: Member[] }>('/family', 0)
  const events = useFresh<{ events: EventView[] }>(`/events?from=${from}&to=${from + DAY}`, tick)
  const weather = useFresh<Weather>('/weather', tick)
  const nameOf = (id: string | null) =>
    members.status === 'ok'
      ? members.value.members.find((x) => x.id === id)?.displayName
      : undefined

  // この画面で押した行は、外せるように残す（行が急に消えない）。日付が変わったら忘れる
  const [touched, setTouched] = useState<Record<string, true>>({})
  useEffect(() => {
    void date
    setTouched({})
  }, [date])
  const kept = items.filter((i) => touched[i.id])
  const open = items.filter((i) => !i.checked && !touched[i.id])
  const shownOpen = open.slice(0, Math.max(1, MAX_ROWS - kept.length))
  const shownIds = new Set([...kept, ...shownOpen].map((i) => i.id))
  const rows = items.filter((i) => shownIds.has(i.id))
  const more = open.length - shownOpen.length

  const first =
    events.status === 'ok'
      ? [...events.value.events]
          .filter((e) => e.startAt < from + DAY && e.endAt > from)
          .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startAt - b.startAt)[0]
      : undefined
  const forecast =
    weather.status === 'ok' ? weather.value.days?.find((x) => x.date === date) : undefined
  const done = status !== 'error' && total > 0 && remaining === 0
  const ratio = total > 0 ? (total - remaining) / total : 0

  return (
    <section
      id="home-tonight"
      aria-labelledby="home-tonight-title"
      className="tonight-card relative overflow-hidden rounded-[1.5rem] px-4 pt-4 pb-4 text-[#eef0f6]"
    >
      <span aria-hidden className="tonight-stars" />
      <div className="relative flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="shrink-0">
          <h2
            id="home-tonight-title"
            className="flex items-center gap-1.5 whitespace-nowrap font-heading text-[1.1875rem] tracking-wide"
          >
            <MoonStar aria-hidden className="size-[1.15rem] text-[#f3d98b]" strokeWidth={2.2} />
            明日の準備
          </h2>
          <p className="text-[#b9c0d6] text-[0.8125rem]">{dayLabel(ymdOf(from))}</p>
        </div>
        {forecast && (
          <p className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 py-1 pr-3 pl-1.5 text-[0.8125rem]">
            <img
              src={iconSrc(iconOf(sceneOf(forecast.code, false)))}
              alt=""
              aria-hidden
              className="size-7"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
            <span>
              <span className="sr-only">明日の天気　</span>
              {weatherText(forecast.code)}
              {forecast.max !== null && forecast.min !== null && (
                <span className="ml-1 text-[#b9c0d6] tabular-nums">
                  {Math.round(forecast.max)}°/{Math.round(forecast.min)}°
                </span>
              )}
            </span>
          </p>
        )}
      </div>

      <p className="relative mt-3 flex items-center gap-2 rounded-2xl bg-white/[0.07] px-3 py-2.5 text-[0.9375rem]">
        <CalendarDays aria-hidden className="size-4 shrink-0 text-[#b9c0d6]" />
        {events.status !== 'ok' ? (
          <span className="text-[#b9c0d6]">明日の予定を確かめています</span>
        ) : first ? (
          <span className="min-w-0">
            <span className="sr-only">明日の最初の予定　</span>
            <span className="mr-2 font-semibold tabular-nums">
              {first.allDay ? '終日' : hhmm(first.startAt)}
            </span>
            <span className="inline-block [overflow-wrap:anywhere]">
              {isDetailed(first) ? first.title : '予定あり'}
            </span>
          </span>
        ) : (
          <span className="text-[#b9c0d6]">明日の予定はありません</span>
        )}
      </p>

      {status === 'error' && total === 0 && (
        <div className="relative mt-3 flex items-center justify-between gap-3 text-[0.9375rem]">
          <p role="alert">明日の持ち物を読み込めませんでした。</p>
          <button
            type="button"
            onClick={tonight.retry}
            className="min-h-11 shrink-0 rounded-xl bg-white/12 px-4 font-bold"
          >
            もう一度
          </button>
        </div>
      )}
      {status === 'checking' && total === 0 && (
        <p className="relative mt-3 text-[#b9c0d6] text-[0.9375rem]">持ち物を確かめています…</p>
      )}
      {status === 'ok' && total === 0 && (
        <p className="relative mt-3 text-[#b9c0d6] text-[0.9375rem]">
          明日の持ち物は、まだ登録されていません。
        </p>
      )}

      {total > 0 && (
        <div className="relative mt-3.5">
          <div className="flex items-baseline justify-between">
            <span className="font-semibold text-[0.875rem]">持ち物</span>
            <span aria-hidden className="font-semibold tabular-nums">
              {total - remaining}
              <span className="text-[#b9c0d6]"> / {total}</span>
            </span>
          </div>
          <p aria-live="polite" className="sr-only">
            {done
              ? '明日の持ち物は、すべてチェック済みです'
              : `明日の持ち物は、あと${remaining}つです`}
          </p>
          <div aria-hidden className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/12">
            <span
              className={`tonight-bar block h-full rounded-full ${done ? 'is-done' : ''}`}
              style={{ width: `${Math.round(ratio * 100)}%` }}
            />
          </div>

          {done ? (
            <p className="tonight-done mt-3 flex items-center gap-2.5 rounded-2xl px-3.5 py-3 font-bold">
              <span className="hero-done-pop grid size-8 shrink-0 place-items-center rounded-full bg-[#f3d98b] text-[#2b3350]">
                <Check aria-hidden className="size-[1.1rem]" strokeWidth={3} />
              </span>
              <span>
                準備できた！
                <span className="block font-normal text-[#d9deea] text-[0.8125rem]">
                  あとはゆっくり休みましょう
                </span>
              </span>
              <Sparkles aria-hidden className="ml-auto size-5 text-[#f3d98b]" />
            </p>
          ) : null}

          <ul className="mt-2.5 flex flex-col gap-1.5">
            {(done ? [] : rows).map((i) => {
              const who = nameOf(i.memberId)
              const kind = KIND_LABEL[i.kind]
              return (
                <li key={i.id}>
                  <label
                    className={`tonight-row flex min-h-12 items-center gap-3 rounded-2xl px-3 py-2 ${
                      i.checked ? 'is-checked' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="ui-check tonight-check"
                      checked={i.checked}
                      disabled={i.id in tonight.saving}
                      onChange={() => {
                        setTouched((t) => ({ ...t, [i.id]: true }))
                        void tonight.toggle(i)
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block break-words font-semibold ${i.checked ? 'text-[#9aa3bb] line-through' : ''}`}
                      >
                        {i.title}
                      </span>
                      {(who || kind) && (
                        <span className="text-[#b9c0d6] text-[0.8125rem]">
                          {[who, kind].filter(Boolean).join('・')}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
          {tonight.error && (
            <p role="alert" className="mt-2 text-[#ffd2b8] text-[0.875rem]">
              {tonight.error}
            </p>
          )}
        </div>
      )}

      {onNavigate && (
        <button
          type="button"
          onClick={() => onNavigate('/prep')}
          className="relative mt-3 flex min-h-11 w-full items-center justify-center gap-1 rounded-2xl bg-white/10 font-semibold text-[0.9375rem] active:bg-white/15"
        >
          {more > 0 ? `ほか ${more} 件・明日の準備を開く` : '明日の準備を開く'}
          <ChevronRight aria-hidden className="size-4" />
        </button>
      )}
    </section>
  )
}
