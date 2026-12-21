import { CarFront, Check, ChevronRight, House, TriangleAlert } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { jstLabels } from '@/app/Layout'
import type { Navigate } from '@/app/usePath'
import type { DayForecast } from '@/prep/weather'
import { type CarConflict, isDetailed, type Member } from '@/schedule/types'
import { HeroReservation } from './HeroReservation'
import type { SheetTarget } from './HomeSheets'
import { HomeTonight } from './HomeTonight'
import { type HeroCarState, type HeroTarget, pickHero, tomorrowEvent } from './heroPick'
import { MemberAvatar } from './MemberAvatar'
import { SeasonAccent } from './SeasonAccent'
import { useFresh } from './useHomeData'
import { WeatherCanvas } from './WeatherCanvas'
import {
  homeScene,
  iconOf,
  iconSrc,
  isNightHour,
  jstHour,
  sceneLabel,
  sceneOf,
  skyOf,
} from './weatherScene'

/*
 * ホームの上部（段階U2 の U2-1。docs/plans/home-u2.md の 3章・4章）。
 * 背景は時刻・天気と車の予約で切り替える。絵に文字は入れず、実際の情報と操作を手前に重ねる。
 * - 主役は heroPick で1つだけ選ぶ。補足カードは事実があるときだけ。押せるときだけ ›（U2-3：車・予定は下から開くシート、
 *   車の重なりは予定のタブ、アレルギーはこんだての欄へ）
 * - 予定・車はホーム全体の応答、重なり・こんだては useFresh で取り直す（U2-0）。取得中・失敗では「空いています」と言わない
 */

import type { HomeFeed } from './useHomeFeed'

// 文字を拡大したときに上に広がる空を、絵の上端の色につなぐ。
const horizon = {
  day: '#93caff',
  night: '#011f3c',
  cloudy: '#adbcd4',
  overcast: '#102846',
  sunset: '#a6adea',
  'rain-day': '#97b6d6',
  rain: '#0f2539',
  'snow-day': '#88c7ff',
  snow: '#1b2f48',
} satisfies Record<ReturnType<typeof homeScene>, string>

export function HomeHero({
  onNavigate,
  onOpenSheet,
  children,
  feed,
}: {
  feed: HomeFeed
  children?: ReactNode
  onNavigate?: Navigate
  onOpenSheet?: (t: SheetTarget) => void
}) {
  const { now, tick, schedule, prep, tonightDate } = feed
  const [broken, setBroken] = useState<Record<string, boolean>>({})

  const hour = jstHour(now)
  const remaining =
    tonightDate && prep.status === 'ok' && prep.items.length
      ? Math.max(prep.pending ? 1 : 0, prep.items.filter((i) => !i.checked).length)
      : undefined
  const family = useFresh<{ members: Member[] }>('/family', 0)
  const weatherFresh = useFresh<{
    current: { code: number; isDay: boolean } | null
    days?: DayForecast[]
  }>('/weather', tick)
  const conflictsFresh = useFresh<{ conflicts: CarConflict[] }>('/car/conflicts', tick)
  // 主役 5（次の予定）とシートの中身。見る人の権限で API が削った後の値だけ
  const { cars, events } = schedule
  const members = family.status === 'ok' ? family.value.members : []
  const nameOf = (id: string | null) => members.find((m) => m.id === id)?.displayName ?? ''
  const car: HeroCarState =
    schedule.status === 'ok'
      ? { kind: 'ok', list: cars }
      : schedule.status === 'error'
        ? { kind: 'error', current: undefined, lastAt: schedule.lastAt }
        : { kind: 'checking', current: undefined }
  const conflicts =
    conflictsFresh.status === 'ok'
      ? conflictsFresh.value.conflicts.length
      : (conflictsFresh.last?.value.conflicts.length ?? null)
  const allergy = feed.meals.status === 'ok' && feed.meals.allergy
  const visibleEvents = events.map((e) => ({
    id: e.id,
    startAt: e.startAt,
    endAt: e.endAt,
    allDay: e.allDay,
    title: isDetailed(e) ? e.title : null,
  }))
  const wasPrep = useRef(false)
  const hero = pickHero({
    now,
    car,
    conflicts,
    allergy,
    nameOf,
    events: visibleEvents,
    prepRemaining: remaining,
    prepPending: prep.pending !== null && wasPrep.current,
  })
  useLayoutEffect(() => {
    wasPrep.current = hero.kind === '4'
  }, [hero.kind])
  const driverOf = (target?: HeroTarget) => {
    if (target?.kind !== 'car') return
    const id = cars.find((c) => c.id === target.id)?.reservedBy
    return id ? members.find((m) => m.id === id) : undefined
  }
  const driverMember = driverOf(hero.target)
  const current = hero.kind === '2'
  const available = hero.kind === '6' && !!hero.support
  const nextCar =
    hero.kind !== '3' && hero.support?.target?.kind === 'car' ? hero.support : undefined
  const eventWithCar = hero.kind === '5' && !!nextCar
  /** 押した先を開く。開けない（見つからない・つなぐ先が無い）ときは押せない見た目にする */
  const opener = (t: HeroTarget | undefined): (() => void) | undefined => {
    if (!t) return undefined
    if (t.kind === 'conflicts') return onNavigate && (() => onNavigate('/schedule'))
    if (t.kind === 'kondate')
      return () =>
        document
          .getElementById('home-kondate')
          ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    if (!onOpenSheet) return undefined
    if (t.kind === 'car') {
      const c = cars.find((r) => r.id === t.id)
      return c && (() => onOpenSheet({ kind: 'car', car: c, cars, events, members, now }))
    }
    const e = events.find((x) => x.id === t.id && x.startAt === t.startAt)
    return e && (() => onOpenSheet({ kind: 'event', event: e, members, now }))
  }
  const openHero = opener(hero.target)
  const openSupport = opener(hero.support?.target)

  const weather = weatherFresh.status === 'ok' ? weatherFresh.value.current : null
  const night = isNightHour(hour)
  const scene = useMemo(() => sceneOf(weather?.code, night), [weather?.code, night])
  const state = hero.away ? 'away' : 'home'
  const picture = homeScene(scene, hour)
  const src = `/api/assets/home-image?state=${state}&scene=${picture}`
  // 読み込み中や通信失敗で、空き・利用中を絵から誤認させない。
  const ready = schedule.status === 'ok' && weatherFresh.status !== 'checking'
  const fallback = broken[src]
  const imageSrc = fallback ? `/api/assets/home-image?state=${state}` : src
  const alt = hero.away ? '家の絵（車を利用中）' : '家と車の絵'
  const { date, time } = jstLabels(now * 1000)
  const sub = night ? 'text-white' : 'text-[#10293a]'

  const forecast =
    weatherFresh.status === 'ok'
      ? weatherFresh.value.days?.find((d) => d.date === tonightDate)
      : undefined
  return (
    <>
      <section
        aria-labelledby="home-hero-title"
        className={`hero-sky -mx-5 -mt-1 relative isolate overflow-hidden rounded-b-[1.9rem] ${
          night ? 'is-night text-white' : 'text-[#081f32]'
        }`}
        style={{ background: ready && !fallback ? horizon[picture] : skyOf(scene, hour) }}
      >
        <div className="hero-landscape">
          {ready && !broken[imageSrc] && (
            <>
              {fallback && <SeasonAccent now={now} night={night} />}
              <img
                key={imageSrc}
                src={imageSrc}
                alt={alt}
                className={fallback ? 'hero-legacy' : 'hero-picture'}
                onError={() => setBroken((b) => ({ ...b, [imageSrc]: true }))}
              />
            </>
          )}
        </div>
        <WeatherCanvas scene={scene} />
        <div className="hero-copy">
          <div className="hero-header flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="flex items-center gap-2 font-bold font-heading text-[1.3rem] tracking-[0.07em]">
              <span
                aria-hidden
                className="grid size-[1.9rem] place-items-center rounded-[0.6rem] bg-linear-135 from-[#287b61] to-[#164c42] shadow-[0_2px_4px_#18483320]"
              >
                <House className="size-[1.15rem] text-[#fffcf2]" strokeWidth={2.2} />
              </span>
              おうち
            </span>
            <h1 id="home-hero-title" className={`font-semibold text-[0.875rem] ${sub}`}>
              <span className="sr-only">ホーム　</span>
              {date}
            </h1>
            <span className={`ml-auto flex items-center gap-1 font-semibold text-sm ${sub}`}>
              {weather && (
                <>
                  <img
                    src={iconSrc(iconOf(scene))}
                    alt=""
                    aria-hidden
                    className="ui-art size-8"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none'
                    }}
                  />
                  {sceneLabel(scene)}
                </>
              )}
              {!weather && <span className="tabular-nums">{time}</span>}
            </span>
          </div>

          <div
            className={`hero-main flex flex-col items-start ${current || available ? 'hero-car' : eventWithCar ? 'hero-upcoming' : ''} ${current && nextCar ? 'hero-car-pair' : ''}`}
          >
            <HeroAction onClick={openHero} night={night} current={current} secondary={eventWithCar}>
              <span
                aria-live="polite"
                className={`hero-head mt-1.5 block font-bold font-heading ${
                  hero.tone === 'warn' ? (night ? 'text-[#ffd2b8]' : 'text-[#782d10]') : ''
                }`}
              >
                {hero.kind === '4' && remaining === 0 && (
                  <Check aria-hidden className="tonight-done size-9" />
                )}
                {hero.tone === 'warn' && <TriangleAlert aria-hidden className="mb-1 size-5" />}

                {current || available ? (
                  <span className="hero-car-label">
                    <CarFront aria-hidden className="size-[1.1em]" />
                    <span className="sr-only">{current ? '車を利用中' : '車は空いています'}</span>
                    <span aria-hidden>{hero.lines[0]}</span>
                  </span>
                ) : (
                  hero.lines.map((l) => (
                    <span key={l} className="hero-line">
                      {l}
                    </span>
                  ))
                )}
                {!current && hero.day && (
                  <span className="hero-line hero-day mt-0.5">{hero.day}</span>
                )}
                {hero.big && (
                  <span className="hero-line hero-line-big mt-0.5">
                    {current && hero.day && <>{hero.day} </>}
                    {hero.lead && <>{hero.lead} </>}
                    <b
                      key={hero.big}
                      className={hero.kind === '4' ? 'hero-num tonight-count' : 'hero-num'}
                    >
                      {hero.big}
                    </b>
                    {hero.after && <> {hero.after}</>}
                    {eventWithCar && openHero && (
                      <ChevronRight aria-hidden className="inline size-4" />
                    )}
                  </span>
                )}
              </span>
              {/* 60分以内は残り時間と予約枠を1つのボタンにまとめる。 */}
              {hero.kind === '3' && (
                <b className="block text-sm tabular-nums">{hero.support?.value}</b>
              )}
              {hero.by && (
                <span
                  className={`hero-by mt-1 flex max-w-full items-center gap-1.5 font-semibold text-sm ${sub}`}
                >
                  {driverMember && (
                    <MemberAvatar member={driverMember} size={current ? 'medium' : 'small'} />
                  )}
                  <span className="line-clamp-2 min-w-0 wrap-anywhere">
                    {current && <span className="sr-only">予約者 </span>}
                    {hero.kind === '3' && '予約者 '}
                    {hero.by}
                  </span>
                  {current && openHero && <ChevronRight aria-hidden className="size-4 shrink-0" />}
                </span>
              )}
              {hero.note && (
                <span className={`mt-1 block font-semibold text-[0.8125rem] ${sub}`}>
                  {hero.note.map((n) => (
                    <span key={n} className="inline-block max-w-full">
                      {n}
                    </span>
                  ))}
                </span>
              )}
            </HeroAction>
            {hero.support && !nextCar && hero.kind !== '3' && (
              <HeroAction onClick={openSupport} night={night} secondary={!!openHero}>
                <span
                  className={
                    hero.kind === '2' && !hero.support.target
                      ? 'sr-only'
                      : 'mt-1 block font-semibold text-[0.8125rem]'
                  }
                >
                  {hero.support.label}
                  {openHero && openSupport && (
                    <ChevronRight aria-hidden className="inline size-4" />
                  )}
                </span>
                <b className="block text-sm tabular-nums wrap-anywhere">{hero.support.value}</b>
              </HeroAction>
            )}
          </div>
          {nextCar && (
            <HeroReservation
              showCar={eventWithCar}
              time={nextCar.value}
              by={nextCar.by}
              member={driverOf(nextCar.target)}
              onClick={openSupport}
            />
          )}
        </div>
      </section>
      {children}
      {allergy && hero.kind !== '1b' && (
        <button
          type="button"
          className="min-h-11 rounded-xl border border-destructive p-3 text-left font-bold text-destructive"
          onClick={opener({ kind: 'kondate' })}
        >
          <TriangleAlert aria-hidden className="mr-1 inline size-4 align-text-bottom" />
          アレルギーに注意の料理があります。今日のこんだてを見る
        </button>
      )}
      {feed.meals.status === 'error' && (
        <p role="alert" className="text-sm text-destructive">
          <TriangleAlert aria-hidden className="mr-1 inline size-4 align-text-bottom" />
          アレルギーの注意を確認できません。
          <button type="button" className="min-h-11 px-2 underline" onClick={feed.meals.retry}>
            献立を再確認
          </button>
        </p>
      )}
      {tonightDate && (
        <HomeTonight
          state={prep}
          forecast={forecast}
          nameOf={nameOf}
          firstEvent={hero.kind !== '4' ? tomorrowEvent(visibleEvents, now)?.value : undefined}
          onOpen={onNavigate && (() => onNavigate('/prep'))}
        />
      )}
    </>
  )
}

/** 利用中や補足に操作の矢印があるときは「詳しく」を重ねない。 */
function HeroAction({
  current = false,
  secondary = false,
  onClick,
  night,
  children,
}: {
  current?: boolean
  secondary?: boolean
  onClick?: () => void
  night: boolean
  children: React.ReactNode
}) {
  if (!onClick)
    return <div className={`max-w-full ${current ? 'hero-current' : ''}`}>{children}</div>
  return (
    <button
      type="button"
      onClick={onClick}
      className={`hero-press relative min-h-11 max-w-full rounded-xl text-left ${current ? 'hero-current' : ''}`}
    >
      {children}
      {!secondary && !current && (
        <span
          className={`mt-2 inline-flex items-center gap-0.5 rounded-full px-3 py-1.5 font-semibold text-sm text-white shadow-sm backdrop-blur-sm [text-shadow:none] ${
            night ? 'bg-[#32485fc9]' : 'bg-[#154c59df]'
          }`}
        >
          詳しく
          <ChevronRight aria-hidden className="size-3.5" strokeWidth={2.6} />
        </span>
      )}
    </button>
  )
}
