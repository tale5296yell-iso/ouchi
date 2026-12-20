import {
  CalendarDays,
  CarFront,
  ChevronRight,
  Clock3,
  Link2,
  Lock,
  MapPin,
  NotebookPen,
  Pencil,
  UserRound,
  Users,
} from 'lucide-react'
import { type ReactNode, useRef } from 'react'

import type { Navigate } from '@/app/usePath'
import { inFamilyOrder } from '@/family/memberOrder'
import { DAY, dateInput, dayLabel, hhmm, startOfDay, timeLabel, ymdOf } from '@/schedule/date'
import {
  type CarView,
  type DetailedEvent,
  type EventView,
  isDetailed,
  type Member,
} from '@/schedule/types'
import { Sheet } from '@/ui/Sheet'
import { CarAdjustment, type Receipt } from './CarAdjustment'
import { MemberAvatar } from './MemberAvatar'
import { isHomeRecurring } from './useHomeSchedule'

/*
 * ホームの詳細のシート（段階U2 の U2-4。docs/plans/home-u2.md の 9章・8.2）。
 * - 予定の回の詳細：ホームが一覧で持っている値（見る人の権限で API が削った後）だけで開く。取り直さない・URL に載せない
 *   時間帯のみの予定は「予定あり」と時刻だけ。編集は本人の予定だけ（単発はその予定、繰り返しはその日を開く）
 * - 車の予約の詳細：時刻・予約者・今日の予約の帯。紐づきはどちらの詳細でも、同じ応答で許可された組だけ（8.2）
 *   予約は位置情報ではない（車の所在・実際に使っているかは書かない。5.3）
 */

type Pair = { event: EventView; car: CarView }
export type SheetTarget = {
  pair?: Pair | null
  members: Member[]
  now: number
} & (
  | { kind: 'event'; event: EventView }
  | {
      kind: 'car'
      car: CarView
      cars: CarView[]
      events?: EventView[]
      action?: 'return' | 'extend'
    }
)

const ymdText = (t: number) => dateInput(t)

/** 「1時間30分」 */
function durationText(sec: number) {
  const min = Math.round(sec / 60)
  const h = Math.floor(min / 60)
  const m = min % 60
  return h === 0 ? `${m}分` : m === 0 ? `${h}時間` : `${h}時間${m}分`
}

/** 今日・明日・それ以外の日付の言い方 */
function dayWord(t: number, now: number) {
  const d = Math.round((startOfDay(ymdOf(t)) - startOfDay(ymdOf(now))) / DAY)
  return d === 0 ? '今日' : d === 1 ? '明日' : d === -1 ? '昨日' : dayLabel(ymdOf(t))
}

/** 予約と予定の時刻の関係（用途は推測しない。8.1） */
export function relationText(car: { startAt: number; endAt: number }, e: DetailedEvent) {
  const parts: string[] = []
  if (car.startAt < e.startAt) parts.push(`予定の${durationText(e.startAt - car.startAt)}前から`)
  else if (car.startAt > e.startAt)
    parts.push(`予定の${durationText(car.startAt - e.startAt)}後から`)
  if (car.endAt > e.endAt) parts.push(`予定の${durationText(car.endAt - e.endAt)}後まで`)
  else if (car.endAt < e.endAt) parts.push(`予定の${durationText(e.endAt - car.endAt)}前まで`)
  return parts.length === 0 ? '予定と同じ時間' : parts.join('・')
}

/** 「・」で区切ったかたまりごとに折る（狭い幅・文字の拡大でも、名前や時刻の途中で折らない） */
function Phrases({ text, sep = '・' }: { text: string; sep?: string }) {
  const parts = text.split('・')
  return (
    <>
      {parts.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 文の並びは変わらない
        <span key={i} className="inline-block tabular-nums">
          {p}
          {i < parts.length - 1 ? sep : ''}
        </span>
      ))}
    </>
  )
}

/** 詳細の1行：左に絵の丸、見出しと中身 */
function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-3">
      <span
        aria-hidden
        className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[0.8rem] bg-(--sheet-soft) text-(--sheet-strong)"
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
        <dd className="break-words font-semibold">{children}</dd>
      </div>
    </div>
  )
}

function Status({ children, live }: { children: ReactNode; live?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-(--sheet-soft) px-3 py-1 font-semibold text-(--sheet-strong) text-[0.8125rem]">
      {live && (
        <span aria-hidden className="relative flex size-2">
          <span className="sheet-pulse absolute inline-flex size-full rounded-full bg-(--sheet-strong) opacity-50" />
          <span className="relative inline-flex size-2 rounded-full bg-(--sheet-strong)" />
        </span>
      )}
      {children}
    </span>
  )
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col gap-2.5">{children}</div>
}

function PrimaryButton({
  onClick,
  icon,
  children,
}: {
  onClick: () => void
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-linear-135 from-(--sheet-strong) to-(--sheet-deep) px-5 font-bold text-on-strong shadow-[0_6px_14px_-6px_var(--sheet-strong)] active:scale-[0.99]"
    >
      {icon}
      {children}
    </button>
  )
}

function SecondaryButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 items-center justify-center gap-1 rounded-2xl border border-input bg-card px-5 font-semibold text-ink/80 active:bg-ink/[0.03]"
    >
      {children}
      <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
    </button>
  )
}

function eventStatus(e: EventView, now: number) {
  if (e.allDay) return { text: '終日の予定', live: false }
  if (now >= e.endAt) return { text: '終わりました', live: false }
  if (now >= e.startAt)
    return { text: `予定の最中・あと${durationText(e.endAt - now)}`, live: true }
  const min = Math.ceil((e.startAt - now) / 60)
  if (min <= 180) return { text: `あと${durationText(min * 60)}で始まります`, live: false }
  return { text: `${dayWord(e.startAt, now)} ${hhmm(e.startAt)}から`, live: false }
}

function EventSheetBody({
  event: e,
  car,
  members,
  now,
  onNavigate,
}: {
  event: EventView
  car?: CarView
  members: Member[]
  now: number
  onNavigate?: Navigate
}) {
  const byId = (id: string | null) => members.find((m) => m.id === id)
  const day = ymdOf(e.startAt)
  const status = eventStatus(e, now)
  const openDay = () =>
    onNavigate?.(`/schedule?d=${ymdText(e.startAt)}`, { fromHome: true, replace: true })

  if (!isDetailed(e)) {
    // 時間帯のみ：「予定あり」と時刻だけ（件名・人・車との紐づけは出さない。5.1）
    return (
      <div className="sheet-schedule">
        <p className="flex items-center gap-1.5 font-semibold text-[0.8125rem] text-muted-foreground">
          <CalendarDays aria-hidden className="size-4" />
          {dayWord(e.startAt, now)}の予定
        </p>
        <h2 id="home-sheet-title" className="mt-1 font-heading text-[1.5rem] leading-snug">
          予定あり
        </h2>
        <p className="mt-1 font-semibold text-[1.125rem] tabular-nums">{timeLabel(e, day)}</p>
        <div className="mt-3">
          <Status>{status.text}</Status>
        </div>
        <p className="mt-4 flex items-start gap-2 rounded-2xl bg-muted p-3.5 text-[0.875rem] text-ink/70">
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
          時間帯だけが共有されている予定です。
        </p>
        {onNavigate && (
          <Actions>
            <SecondaryButton onClick={openDay}>予定のタブでこの日を開く</SecondaryButton>
          </Actions>
        )}
      </div>
    )
  }

  const who = inFamilyOrder(
    members,
    e.memberIds.length ? e.memberIds : e.ownerMemberId ? [e.ownerMemberId] : [],
  )
  const owner = byId(e.ownerMemberId)
  const recurring = isHomeRecurring(e)
  const accent = owner?.color ?? 'var(--color-schedule)'
  const edit = () =>
    onNavigate?.(
      recurring
        ? `/schedule?d=${ymdText(e.startAt)}`
        : `/schedule?d=${ymdText(e.startAt)}&e=${e.id}`,
      { fromHome: true, replace: true },
    )
  return (
    <div className="sheet-schedule">
      <div className="flex items-center gap-2">
        <span aria-hidden className="h-4 w-1.5 rounded-full" style={{ background: accent }} />
        <p className="font-semibold text-[0.8125rem] text-muted-foreground">
          {dayWord(e.startAt, now)}の予定{e.category ? `・${e.category}` : ''}
        </p>
      </div>
      <h2
        id="home-sheet-title"
        className="mt-1.5 break-words font-heading text-[1.5rem] leading-snug tracking-[0.01em]"
      >
        {e.title}
      </h2>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2.5">
        <span className="sheet-time font-semibold text-[1.375rem] tabular-nums tracking-tight">
          {timeLabel(e, day)}
        </span>
        {!e.allDay && (
          <span className="text-[0.875rem] text-muted-foreground">
            {durationText(e.endAt - e.startAt)}
          </span>
        )}
      </div>
      <div className="mt-2.5">
        <Status live={status.live}>{status.text}</Status>
      </div>

      <dl className="mt-4 divide-y divide-ink/[0.07] rounded-[1.3rem] border border-ink/[0.06] bg-card px-4 shadow-[0_2px_10px_-4px_#33503f1f]">
        {e.location && (
          <Fact icon={<MapPin className="size-[1.05rem]" />} label="場所">
            {e.location}
          </Fact>
        )}
        {who.length > 0 && (
          <Fact icon={<Users className="size-[1.05rem]" />} label="だれの予定">
            <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {who.map((m) => (
                <span key={m.id} className="inline-flex items-center gap-1.5">
                  <MemberAvatar size="large" member={m} />
                  {m.displayName}
                </span>
              ))}
            </span>
          </Fact>
        )}
        {car && (
          <Fact icon={<CarFront className="size-[1.05rem]" />} label="紐づく車の予約">
            <span className="tabular-nums">
              {ymdText(car.startAt) !== ymdText(e.startAt) && `${dayWord(car.startAt, now)} `}
              {hhmm(car.startAt)} –{' '}
              {ymdText(car.endAt) !== ymdText(car.startAt) && `${dayWord(car.endAt, now)} `}
              {hhmm(car.endAt)}
            </span>
            <span className="block font-normal text-[0.8125rem] text-muted-foreground">
              <Phrases text={relationText(car, e)} />
            </span>
          </Fact>
        )}
        {e.memo && (
          <Fact icon={<NotebookPen className="size-[1.05rem]" />} label="メモ">
            <span className="whitespace-pre-wrap font-normal">{e.memo}</span>
          </Fact>
        )}
        {owner && (
          <Fact icon={<UserRound className="size-[1.05rem]" />} label="登録した人">
            {e.mine ? '自分' : owner.displayName}
          </Fact>
        )}
      </dl>

      {onNavigate && (
        <Actions>
          {e.mine ? (
            <PrimaryButton onClick={edit} icon={<Pencil aria-hidden className="size-[1.05rem]" />}>
              {recurring ? '予定のタブで、この日の回を開く' : 'この予定を編集する'}
            </PrimaryButton>
          ) : (
            <SecondaryButton onClick={openDay}>予定のタブでこの日を開く</SecondaryButton>
          )}
        </Actions>
      )}
      {!e.mine && (
        <p className="mt-3 text-center text-[0.8125rem] text-muted-foreground">
          変えられるのは、登録した人だけです。
        </p>
      )}
    </div>
  )
}

function carStatusText(c: { startAt: number; endAt: number }, now: number) {
  if (now >= c.endAt) return { text: '終わりました', live: false }
  if (now >= c.startAt)
    return { text: `予約中・あと${durationText(c.endAt - now)}で終わり`, live: true }
  const min = Math.ceil((c.startAt - now) / 60)
  if (min <= 60) return { text: `あと${min}分で始まります`, live: false }
  return { text: `${dayWord(c.startAt, now)} ${hhmm(c.startAt)}から`, live: false }
}

/** その日の車の予約の帯（車の枠は家族に見えるので、時刻と予約者だけ） */
function DayStrip({
  car,
  cars,
  now,
  members,
}: {
  car: CarView
  cars: CarView[]
  now: number
  members: Member[]
}) {
  const s = startOfDay(ymdOf(car.startAt))
  const dayCars = cars.filter((r) => r.startAt < s + DAY && r.endAt > s)
  const hour = (t: number) => (Math.min(Math.max(t, s), s + DAY) - s) / 3600
  const from = Math.max(
    0,
    Math.min(6, Math.floor(Math.min(...dayCars.map((r) => hour(r.startAt))))),
  )
  const to = Math.min(24, Math.max(22, Math.ceil(Math.max(...dayCars.map((r) => hour(r.endAt))))))
  const pos = (h: number) => `${((h - from) / (to - from)) * 100}%`
  const ticks = [from, Math.round((from + to) / 2), to]
  const nowH = hour(now)
  const showNow = now >= s && now < s + DAY
  return (
    <figure className="mt-4 rounded-[1.3rem] border border-ink/[0.06] bg-card p-4 shadow-[0_2px_10px_-4px_#33503f1f]">
      <figcaption className="font-semibold text-[0.8125rem] text-muted-foreground">
        {dayWord(car.startAt, now)}の車の予約
      </figcaption>
      <div className="relative mt-3 h-9 rounded-xl bg-muted">
        {dayCars.map((r) => {
          const self = r.id === car.id
          const m = members.find((x) => x.id === r.reservedBy)
          return (
            <span
              key={r.id}
              className={`absolute inset-y-1 rounded-lg ${self ? 'sheet-car-self' : 'sheet-car-other'}`}
              style={{
                left: pos(hour(r.startAt)),
                width: `max(0.5rem, calc(${pos(hour(r.endAt))} - ${pos(hour(r.startAt))}))`,
              }}
            >
              <span className="sr-only">
                {hhmm(r.startAt)}から{hhmm(r.endAt)}まで　
                {r.mine ? '自分' : (m?.displayName ?? '家族')}
              </span>
            </span>
          )
        })}
        {showNow && nowH >= from && nowH <= to && (
          <span
            aria-hidden
            className="absolute -inset-y-1 w-0.5 rounded-full bg-todo-strong"
            style={{ left: pos(nowH) }}
          />
        )}
      </div>
      <div
        aria-hidden
        className="mt-1.5 flex justify-between text-[0.75rem] text-muted-foreground tabular-nums"
      >
        {ticks.map((t) => (
          <span key={t}>{t}時</span>
        ))}
      </div>
    </figure>
  )
}

function CarSheetBody({
  car,
  cars,
  linked,
  members,
  now,
  onNavigate,
}: {
  car: CarView
  cars: CarView[]
  linked?: DetailedEvent
  members: Member[]
  now: number
  onNavigate?: Navigate
}) {
  const reserver = members.find((m) => m.id === car.reservedBy)
  const status = carStatusText(car, now)
  const following = cars.find((r) => r.id !== car.id && r.startAt === car.endAt)
  const before = cars.find((r) => r.id !== car.id && r.endAt === car.startAt)
  const name = (r: CarView) =>
    r.mine ? '自分' : (members.find((m) => m.id === r.reservedBy)?.displayName ?? '家族')
  const linkedDay = linked && ymdText(linked.startAt) !== ymdText(car.startAt)
  const endDay = startOfDay(ymdOf(car.endAt)) !== startOfDay(ymdOf(car.startAt))
  const openDay = () =>
    onNavigate?.(`/schedule?d=${ymdText(linked?.startAt ?? car.startAt)}`, {
      fromHome: true,
      replace: true,
    })
  return (
    <div className="sheet-car">
      <p className="flex items-center gap-1.5 font-semibold text-[0.8125rem] text-muted-foreground">
        <CarFront aria-hidden className="size-4" />
        {dayWord(car.startAt, now)}の車の予約
      </p>
      <h2 id="home-sheet-title" className="sr-only">
        車の予約の詳細
      </h2>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 tabular-nums">
        <span className="sheet-big">{hhmm(car.startAt)}</span>
        <span className="text-[1.25rem] text-muted-foreground">–</span>
        {endDay && (
          <span className="font-semibold text-[0.9375rem]">{dayWord(car.endAt, now)}</span>
        )}
        <span className="sheet-big">{hhmm(car.endAt)}</span>
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Status live={status.live}>{status.text}</Status>
        <span className="text-[0.875rem] text-muted-foreground">
          {durationText(car.endAt - car.startAt)}
        </span>
      </div>

      <dl className="mt-4 divide-y divide-ink/[0.07] rounded-[1.3rem] border border-ink/[0.06] bg-card px-4 shadow-[0_2px_10px_-4px_#33503f1f]">
        <Fact icon={<UserRound className="size-[1.05rem]" />} label="予約した人">
          <span className="mt-0.5 inline-flex items-center gap-1.5">
            {reserver && <MemberAvatar size="large" member={reserver} />}
            {car.mine ? '自分' : (reserver?.displayName ?? '家族')}
          </span>
        </Fact>
        {linked && (
          <Fact icon={<Link2 className="size-[1.05rem]" />} label="紐づく予定">
            {linked.title}
            <span className="block font-normal text-[0.8125rem] text-muted-foreground tabular-nums">
              <Phrases
                text={`${linkedDay ? `${dayWord(linked.startAt, now)} ` : ''}${timeLabel(linked, ymdOf(linked.startAt))}・${relationText(car, linked)}`}
              />
            </span>
          </Fact>
        )}
        {before && (
          <Fact icon={<Clock3 className="size-[1.05rem]" />} label="前の予約">
            <Phrases text={`${hhmm(before.startAt)}から・${name(before)}`} sep="　" />
          </Fact>
        )}
        {following && (
          <Fact icon={<Clock3 className="size-[1.05rem]" />} label="続く予約">
            <Phrases
              text={`${endDay ? `${dayWord(following.startAt, now)} ` : ''}${hhmm(following.startAt)}から・${name(following)}`}
              sep="　"
            />
          </Fact>
        )}
      </dl>

      <DayStrip car={car} cars={cars} now={now} members={members} />

      <p className="mt-3 text-center text-[0.8125rem] text-muted-foreground">
        予約の時間です。車の場所や、実際に使っているかはわかりません。
      </p>
      {onNavigate && (
        <Actions>
          {linked?.mine && !isHomeRecurring(linked) ? (
            <PrimaryButton
              onClick={() =>
                onNavigate(`/schedule?d=${ymdText(linked.startAt)}&e=${linked.id}`, {
                  fromHome: true,
                  replace: true,
                })
              }
              icon={<Pencil aria-hidden className="size-[1.05rem]" />}
            >
              紐づく予定を編集する
            </PrimaryButton>
          ) : null}
          <SecondaryButton onClick={openDay}>
            {linkedDay ? '予定のタブで紐づく予定の日を開く' : '予定のタブでこの日を開く'}
          </SecondaryButton>
        </Actions>
      )}
    </div>
  )
}

/** ホームのシート。閉じる動きの間も中身を残す */
export function HomeSheets({
  target,
  adjustment,
  discard,
  onClose,
  onNavigate,
}: {
  adjustment?: { now: number; saved: (receipt: Receipt) => void; reload: () => void }
  target: SheetTarget | null
  discard?: boolean
  onClose: () => void
  onNavigate?: Navigate
}) {
  const last = useRef(target)
  // 共有縮小や再取得時は、閉じる動きに使う控えごと、その描画で消す。
  if (discard) {
    last.current = null
    return null
  }
  if (target) last.current = target
  const shownTarget = target ?? last.current
  const pair = shownTarget?.pair
  let carBody: ReactNode = null
  if (shownTarget?.kind === 'car') {
    const { car, cars, members, now, action } = shownTarget
    const linked = pair?.car === car && isDetailed(pair.event) ? pair.event : undefined
    const detail = <CarSheetBody {...{ car, cars, linked, members, now, onNavigate }} />
    carBody =
      adjustment && car.mine && car.startAt <= now && car.endAt >= startOfDay(ymdOf(now)) ? (
        <CarAdjustment key={car.id} {...adjustment} {...{ car, linked, members, action }}>
          {detail}
        </CarAdjustment>
      ) : (
        detail
      )
  }
  return (
    <Sheet
      open={Boolean(target)}
      onClose={onClose}
      labelledBy="home-sheet-title"
      tone={shownTarget?.kind === 'car' ? 'sheet-tone-car' : 'sheet-tone-schedule'}
    >
      {shownTarget?.kind === 'event' && (
        <EventSheetBody
          event={shownTarget.event}
          car={pair?.event === shownTarget.event ? pair.car : undefined}
          members={shownTarget.members}
          now={shownTarget.now}
          onNavigate={onNavigate}
        />
      )}
      {carBody}
    </Sheet>
  )
}
