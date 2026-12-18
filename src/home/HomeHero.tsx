import { Check, ChevronRight, House, TriangleAlert } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { jstLabels } from '@/app/Layout'
import type { Navigate } from '@/app/usePath'
import type { DayForecast } from '@/prep/weather'
import { DAY, dateInput, startOfDay, type Ymd, ymdOf } from '@/schedule/date'
import { type CarConflict, isDetailed, type Member } from '@/schedule/types'
import type { SheetTarget } from './HomeSheets'
import { HomeTonight } from './HomeTonight'
import { type HeroCarState, type HeroTarget, pickHero, tomorrowEvent } from './heroPick'
import { MemberAvatar } from './MemberAvatar'
import { SeasonAccent } from './SeasonAccent'
import { useFresh } from './useHomeData'
import { useTonight } from './useTonight'
import { WeatherCanvas } from './WeatherCanvas'
import { iconOf, iconSrc, isNightHour, jstHour, sceneLabel, sceneOf, skyOf } from './weatherScene'

/*
 * ホームの上部（段階U2 の U2-1。docs/plans/home-u2.md の 3章・4章）。
 * 空と丘の背景が画面の端まで広がる1枚に、ロゴ・日付・天気、家と車の絵、主役（大きな数字）、補足カードを置く。
 * - 背景は今の天気の演出（skyOf・WeatherCanvas・天気のアイコン）をそのまま使う。丘は CSS の形（絵は増やさない）
 * - 家と車の画像は home（車あり）と away（予約中）の2枚だけを、比率（3:2）を保って切り替える。ログインの後だけ API から
 * - 主役は heroPick で1つだけ選ぶ。補足カードは事実があるときだけ。押せるときだけ ›（U2-3：車・予定は下から開くシート、
 *   車の重なりは予定のタブ、アレルギーはこんだての欄へ）
 * - 予定・車はホーム全体の応答、重なり・こんだては useFresh で取り直す（U2-0）。取得中・失敗では「空いています」と言わない
 */

import type { HomeFeed } from './useHomeFeed'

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
  const { now, tick, schedule } = feed
  const [broken, setBroken] = useState<Record<string, boolean>>({})
  const today: Ymd = ymdOf(now)
  const from = startOfDay(today)

  const hour = jstHour(now)
  const tomorrow = hour >= 20 ? dateInput(from + DAY) : null
  const prep = useTonight(tomorrow, tick)
  const remaining =
    prep.status === 'ok' && prep.items.length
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
  const target = hero.target
  const driver = target?.kind === 'car' ? cars.find((c) => c.id === target.id)?.reservedBy : null
  const driverMember = driver ? members.find((m) => m.id === driver) : undefined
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
  const { date, time } = jstLabels(now * 1000)
  const sub = night ? 'text-[#dfe3ea]' : 'text-[#334c42]'

  const forecast =
    weatherFresh.status === 'ok'
      ? weatherFresh.value.days?.find((d) => d.date === tomorrow)
      : undefined
  return (
    <>
      <section
        aria-labelledby="home-hero-title"
        className={`hero-sky -mx-5 -mt-1 relative isolate overflow-hidden rounded-b-[1.9rem] px-5 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 ${
          night ? 'text-[#f6f2e7]' : 'text-[#193c34]'
        }`}
        style={{ background: skyOf(scene, hour) }}
      >
        <WeatherCanvas scene={scene} />
        {/* 丘（CSS の形。絵は増やさない） */}
        <span aria-hidden className={`hero-hill hero-hill-back ${night ? 'is-night' : ''}`} />
        <span aria-hidden className={`hero-hill hero-hill-front ${night ? 'is-night' : ''}`} />

        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-bold font-heading text-[1.3rem] tracking-[0.07em]">
            <span
              aria-hidden
              className="grid size-[1.9rem] place-items-center rounded-[0.6rem] bg-linear-135 from-[#287b61] to-[#164c42] shadow-[0_2px_4px_#18483320]"
            >
              <House className="size-[1.15rem] text-[#fffcf2]" strokeWidth={2.2} />
            </span>
            おうち
          </span>
          <span className={`flex items-center gap-1 font-semibold text-sm ${sub}`}>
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

        {/* 左右のうち高い方に合わせて伸び、絵の下端は丘に接する。 */}
        <div className="hero-stage relative mt-1.5 grid items-end">
          <span aria-hidden className={`hero-mound ${night ? 'is-night' : ''}`} />
          <SeasonAccent now={now} night={night} />
          <div
            aria-hidden={broken[state] ? true : undefined}
            className="-mr-[15%] relative z-0 col-start-2 row-start-1 aspect-[3/2] w-[115%] max-w-56 justify-self-end"
          >
            {!broken[state] && (
              <img
                key={state}
                src={`/api/assets/home-image?state=${state}`}
                alt={state === 'away' ? '家の絵（車の予約中）' : '家と車の絵'}
                className="size-full object-contain object-bottom"
                onError={() => setBroken((b) => ({ ...b, [state]: true }))}
              />
            )}
          </div>
          <div className="hero-main relative z-10 col-start-1 row-start-1 flex min-w-0 flex-col gap-1 self-start pb-1">
            <h1 id="home-hero-title" className={`font-semibold text-[0.875rem] ${sub}`}>
              <span className="sr-only">ホーム　</span>
              {date}
            </h1>
            <HeroAction onClick={openHero} night={night}>
              <span
                aria-live="polite"
                className={`hero-head mt-2 block font-bold font-heading ${
                  hero.tone === 'warn' ? (night ? 'text-[#ffd2b8]' : 'text-[#782d10]') : ''
                }`}
              >
                {hero.kind === '4' && remaining === 0 && (
                  <Check aria-hidden className="tonight-done size-9" />
                )}
                {hero.tone === 'warn' && <TriangleAlert aria-hidden className="mb-1 size-5" />}
                {hero.lines.map((l) => (
                  <span key={l} className="hero-line">
                    {l}
                  </span>
                ))}
                {hero.day && <span className="hero-line hero-day mt-0.5">{hero.day}</span>}
                {hero.big && (
                  <span className="hero-line hero-line-big mt-0.5">
                    {hero.lead && <>{hero.lead} </>}
                    <b
                      key={hero.big}
                      className={hero.kind === '4' ? 'hero-num tonight-count' : 'hero-num'}
                    >
                      {hero.big}
                    </b>
                    {hero.after && <> {hero.after}</>}
                  </span>
                )}
              </span>
              {hero.by && (
                <span className={`mt-1 line-clamp-2 block font-semibold text-[0.875rem] ${sub}`}>
                  {driverMember && (
                    <span className="mr-1 inline-block">
                      <MemberAvatar member={driverMember} size="small" />
                    </span>
                  )}
                  {hero.by}
                </span>
              )}
              {hero.note && (
                <span className={`mt-1 block font-semibold text-[0.8125rem] ${sub}`}>
                  {hero.note.map((n) => (
                    <span key={n} className="inline-block">
                      {n}
                    </span>
                  ))}
                </span>
              )}
            </HeroAction>
          </div>
        </div>

        {hero.support &&
          (() => {
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block text-muted-foreground text-[0.8125rem]">
                    {hero.support.label}
                  </span>
                  <b className="block font-semibold text-[0.98rem] tabular-nums">
                    {/* 時刻と名前を、それぞれまとまりで折る（幅320px・文字1.3倍で名前が1文字ずつ折れない） */}
                    {hero.support.value.split('　').map((part, i, all) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: 文の並びは変わらない
                      <span key={i} className="inline-block max-w-full wrap-anywhere">
                        {part}
                        {i < all.length - 1 ? '　' : ''}
                      </span>
                    ))}
                  </b>
                </span>
                {openSupport && (
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-card/70 text-home-strong"
                  >
                    <ChevronRight className="size-[1.05rem]" strokeWidth={2.4} />
                  </span>
                )}
              </>
            )
            const cls =
              'hero-glass relative z-10 mt-2 flex min-h-[3.5rem] w-full items-center gap-3 rounded-[1.15rem] px-4 py-2 text-left text-ink'
            return openSupport ? (
              <button type="button" onClick={openSupport} className={`${cls} hero-press`}>
                {body}
              </button>
            ) : (
              <div className={cls}>{body}</div>
            )
          })()}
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
      {tomorrow && (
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

/** 主役の文。押せるときはボタンにし、「詳しく ›」を添える（押せない物には付けない） */
function HeroAction({
  onClick,
  night,
  children,
}: {
  onClick?: () => void
  night: boolean
  children: React.ReactNode
}) {
  if (!onClick) return <div>{children}</div>
  return (
    <button
      type="button"
      onClick={onClick}
      className="hero-press -mx-1.5 rounded-2xl px-1.5 pb-1 text-left"
    >
      {children}
      <span
        className={`mt-2 inline-flex items-center gap-0.5 rounded-full py-1 pr-2 pl-3 font-semibold text-[0.8125rem] ${
          night ? 'bg-white/14 text-[#eef0f3]' : 'bg-white/60 text-[#2c5a4b]'
        } shadow-[0_1px_2px_#2d4a3c14] backdrop-blur-sm`}
      >
        詳しく
        <ChevronRight aria-hidden className="size-3.5" strokeWidth={2.6} />
      </span>
    </button>
  )
}
