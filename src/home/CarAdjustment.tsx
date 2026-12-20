import {
  ArrowRight,
  CalendarDays,
  CarFront,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock3,
  ClockPlus,
  House,
  Link2,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { ApiError, api } from '@/lib/api'
import { CarEndSetting } from '@/notify/CarEndSetting'
import { clearEventCache } from '@/schedule/cache'
import { DAY, dateInput, fromInputs, hhmm, startOfDay, timeInput, ymdOf } from '@/schedule/date'
import type { CarView, DetailedEvent, Member } from '@/schedule/types'
import { MemberAvatar } from './MemberAvatar'

type Action = 'return' | 'extend'
type Response = { reservation: CarView; undoToken: string }
export type Receipt = Response & { original: CarView; message: string }

function stamp(t: number, now: number) {
  const d = (startOfDay(ymdOf(t)) - startOfDay(ymdOf(now))) / DAY
  const { m, d: date } = ymdOf(t)
  return (d === 0 ? '' : d === 1 ? '明日 ' : d === -1 ? '昨日 ' : `${m}/${date} `) + hhmm(t)
}
const endpoint = (car: CarView) => `/car/${encodeURIComponent(car.id)}/adjust`

export function CarReceipt({
  receipt,
  clear,
  reload,
}: {
  receipt: Receipt
  clear: () => void
  reload: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  useEffect(() => {
    const id = setTimeout(clear, result ? 6000 : 45000)
    return () => clearTimeout(id)
  }, [clear, result])
  const undo = async () => {
    setBusy(true)
    try {
      const { reservation, original, undoToken } = receipt
      await api(endpoint(reservation), {
        method: 'POST',
        body: { action: 'undo', version: reservation.version, endAt: original.endAt, undoToken },
      })
      setResult('元の予約時間に戻しました')
    } catch (error) {
      setResult(error instanceof ApiError ? error.message : '元に戻せませんでした')
    } finally {
      clearEventCache()
      reload()
      setBusy(false)
    }
  }
  return (
    <div
      role="status"
      className="mt-4 flex items-center gap-2 rounded-2xl bg-home/10 px-3 py-2 text-sm font-semibold text-home-strong"
    >
      <CircleCheck size={18} className="shrink-0" aria-hidden />
      {result || receipt.message}
      {!result && (
        <button
          type="button"
          className="ml-auto flex min-h-11 shrink-0 items-center gap-1 text-ink"
          disabled={busy}
          onClick={undo}
        >
          <Undo2 size={16} aria-hidden />
          元に戻す
        </button>
      )}
    </div>
  )
}

function Clock({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
}) {
  return (
    <label className="car-clock">
      {label}
      <span className="relative mx-auto mt-2 flex w-fit items-center gap-2 rounded-2xl border border-input bg-card px-5 py-1 text-3xl font-bold text-home-strong">
        <span aria-hidden>{value || '--:--'}</span>
        <Clock3 size={17} aria-hidden />
        <input
          className="absolute inset-0 h-full w-full min-w-0 opacity-0"
          type="time"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker?.()
            } catch {
              /* 端末標準の入力に任せる */
            }
          }}
        />
      </span>
    </label>
  )
}

type Props = {
  car: CarView
  linked?: DetailedEvent
  members: Member[]
  now: number
  action?: Action
  saved: (value: Receipt) => void
  reload: () => void
  children: ReactNode
}

export function CarAdjustment({
  car,
  linked,
  members,
  now,
  action,
  saved,
  reload,
  children,
}: Props) {
  const [page, go] = useState<Action | 'detail' | 'more'>(action ?? 'detail')
  const [rows, setRows] = useState<CarView[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const [custom, setCustom] = useState(false)
  const [day, setDay] = useState(dateInput(car.endAt + 1800))
  const [time, setTime] = useState(timeInput(car.endAt + 1800))
  const ended = car.endAt <= now
  const [returned, setReturned] = useState(timeInput(ended ? car.endAt : now))
  const [useNow, setUseNow] = useState(!ended)
  const [delta, setDelta] = useState(1800)
  const max = car.startAt + 7 * DAY
  const today = startOfDay(ymdOf(now))
  // ホームの一覧には版がない。最長の延長先まで読み、同じ予約・時刻を確認してから変更する。
  useEffect(() => {
    let active = true
    api<{ reservations: CarView[] }>(`/car?from=${car.startAt}&to=${max}`)
      .then(({ reservations }) => {
        if (!active) return
        const current = reservations.find((r) => r.id === car.id && r.mine)
        if (!current?.version || current.startAt !== car.startAt || current.endAt !== car.endAt) {
          setStale(true)
          setError('予約が変わりました。最新の時間を確認してください。')
          return
        }
        setRows(reservations)
      })
      .catch(() => {
        if (active) {
          setError('予約を確認できませんでした。')
          setStale(true)
        }
      })
    return () => {
      active = false
    }
  }, [car, max])
  const version = rows?.find((r) => r.id === car.id)?.version
  const following = rows?.find((r) => r.id !== car.id && r.startAt >= car.endAt)
  const person = members.find((m) => m.id === car.reservedBy)
  const name = following?.mine
    ? '自分'
    : (members.find((m) => m.id === following?.reservedBy)?.displayName ?? '家族')
  const limit = following?.startAt ?? max
  const isReturn = page === 'return'
  const when = isReturn
    ? useNow
      ? now - (now % 60)
      : fromInputs(dateInput(now), returned)
    : custom
      ? fromInputs(day, time)
      : car.endAt + delta
  const clash = when !== null && following && when > following.startAt
  const invalid =
    when === null
      ? '時刻を選んでください。'
      : when <= car.startAt
        ? '予約開始より後の時刻を選んでください。'
        : when > max
          ? '車の予約は最長7日間です。'
          : isReturn
            ? when > now || when < today
              ? '今日の現在時刻までを選んでください。'
              : when === car.endAt
                ? '別の時刻を選んでください。'
                : ''
            : when <= car.endAt
              ? '現在の終了より後の時刻を選んでください。'
              : ''
  const blocked = busy || stale || !version || !!invalid || clash || (!isReturn && ended)
  const change = (p: typeof page) => {
    if (!stale) setError('')
    go(p)
  }
  const submit = async () => {
    if (blocked || when === null) return
    setBusy(true)
    setError('')
    try {
      const result = await api<Response>(endpoint(car), {
        method: 'POST',
        body: { action: isReturn ? 'return' : 'extend', version, endAt: when },
      })
      clearEventCache()
      saved({
        ...result,
        original: car,
        message:
          stamp(when, now) +
          (isReturn ? (ended ? ' に修正しました' : ' に返却しました') : ' まで延長しました'),
      })
    } catch (e) {
      setBusy(false)
      if (
        e instanceof ApiError &&
        e.data.error &&
        e.status === 409 &&
        Array.isArray(e.data.conflicts) &&
        e.data.conflicts.length
      ) {
        setRows([{ ...car, version }, ...e.data.conflicts])
      } else {
        setError(e instanceof ApiError ? e.message : '保存できませんでした。')
        setStale(!(e instanceof ApiError) || e.status !== 400)
      }
    }
  }
  const info = linked && (
    <p className="my-4 flex items-center justify-center gap-1 break-all text-center text-[0.8125rem] text-muted-foreground">
      <Link2 className="shrink-0" size={16} aria-hidden />「{linked.title}」は
      {linked.allDay ? '終日' : '元の時間'}のままです
    </p>
  )
  const back = (
    <button
      type="button"
      className="flex min-h-10 items-center gap-1 text-sm font-semibold text-home-strong"
      disabled={busy}
      onClick={() => change('detail')}
    >
      <ChevronLeft size={16} aria-hidden />
      車の予約に戻る
    </button>
  )
  if (page === 'more')
    return (
      <>
        {back}
        {children}
      </>
    )
  const half = Math.floor((now - 1800) / 1800) * 1800
  const choices = [half, half - 1800].filter((t) => t >= today && t > car.startAt)
  return (
    <div className="sheet-car car-adjust tabular-nums">
      {page === 'detail' ? (
        <>
          <h2
            id="home-sheet-title"
            className="flex items-center gap-1.5 text-sm font-bold text-home-strong"
          >
            <CarFront size={17} aria-hidden />
            車の予約
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-home/10 px-3 py-1 text-sm font-semibold text-home-strong">
              {ended ? '終了済み' : '● 予約中'}
            </span>
            <strong className="text-[1.65rem]">
              {stamp(car.endAt, now)} <small className="text-base">まで</small>
            </strong>
          </div>
          <p className="mb-5 mt-2 flex flex-wrap items-center gap-2 text-sm">
            {person && <MemberAvatar member={person} />}自分{' '}
            <Clock3 size={16} aria-hidden className="ml-2 text-schedule-strong" />
            {stamp(car.startAt, now)} から
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="car-primary"
              disabled={stale}
              onClick={() => change('return')}
            >
              <House aria-hidden />
              {ended ? '返却時刻を直す' : '帰ってきた'}
            </button>
            {!ended && (
              <button
                type="button"
                className="car-primary car-delay"
                disabled={stale || limit <= car.endAt}
                onClick={() => change('extend')}
              >
                <ClockPlus aria-hidden />
                {limit <= car.endAt ? '延長不可' : '延長する'}
              </button>
            )}
          </div>
          {!ended && limit <= car.endAt && (
            <p className="mt-3 text-sm">
              {following
                ? `${stamp(limit, now)} から${name}の予約があります。`
                : '予約の上限は7日間です。'}
            </p>
          )}
          {info}
          <div className="mt-4 divide-y divide-ink/10 rounded-[1.25rem] border border-ink/10 bg-card px-4">
            <button
              type="button"
              className="flex min-h-14 w-full items-center gap-3 py-3 text-left text-sm font-semibold"
              onClick={() => change('more')}
            >
              <CalendarDays className="shrink-0 text-schedule-strong" size={19} aria-hidden />
              <span className="min-w-0 break-all">
                {linked ? '紐づく予定' : '予約の詳細'}
                {linked && (
                  <small className="mt-1 block text-muted-foreground">{linked.title}</small>
                )}
              </span>
              <ChevronRight size={17} className="ml-auto shrink-0" aria-hidden />
            </button>
            <CarEndSetting />
          </div>
        </>
      ) : (
        <>
          {back}
          <h2 id="home-sheet-title" className="mb-4 text-[1.35rem] font-bold">
            {isReturn
              ? ended
                ? '返却時刻を直す'
                : '何時に帰ってきましたか？'
              : 'どれくらい延長しますか？'}
          </h2>
          {isReturn ? (
            <>
              <Clock
                label="今日の返却時刻"
                value={useNow ? timeInput(now) : returned}
                onChange={(v) => {
                  setUseNow(false)
                  setReturned(v)
                }}
              />
              <div className="car-choices">
                <button type="button" aria-pressed={useNow} onClick={() => setUseNow(true)}>
                  今
                </button>
                {choices.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={!useNow && when === t}
                    onClick={() => {
                      setUseNow(false)
                      setReturned(timeInput(t))
                    }}
                  >
                    {hhmm(t)}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="car-shift">
                <div>
                  現在の終了<strong>{stamp(car.endAt, now)}</strong>
                </div>
                <ArrowRight aria-hidden size={18} />
                <div>
                  変更後
                  <strong className="text-kondate-strong">{when ? stamp(when, now) : '—'}</strong>
                </div>
              </div>
              <div className="car-choices car-plus">
                {[15, 30, 60, 120, 180].map((m) => (
                  <button
                    type="button"
                    key={m}
                    aria-pressed={!custom && delta === m * 60}
                    disabled={car.endAt + m * 60 > max}
                    onClick={() => {
                      setDelta(m * 60)
                      setCustom(false)
                      setDay(dateInput(car.endAt + m * 60))
                      setTime(timeInput(car.endAt + m * 60))
                    }}
                  >
                    ＋{m < 60 ? `${m}分` : `${m / 60}時間`}
                  </button>
                ))}
                <button type="button" aria-pressed={custom} onClick={() => setCustom(true)}>
                  時刻指定
                </button>
              </div>
              {custom && (
                <div className="mt-3">
                  <input
                    type="date"
                    className="mb-2 min-h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3"
                    aria-label="終了日"
                    min={dateInput(car.endAt)}
                    max={dateInput(max)}
                    value={day}
                    onChange={(e) => setDay(e.target.value)}
                  />
                  <Clock value={time} label="終了時刻" onChange={setTime} />
                </div>
              )}
            </>
          )}
          {ended && !isReturn ? (
            <p className="car-warning" role="alert">
              予約が終了しました。車の予約に戻ってください。
            </p>
          ) : clash && following ? (
            <div className="car-warning" role="alert">
              <b className="flex items-center gap-2">
                <TriangleAlert size={18} aria-hidden />
                {name}の予約と重なります
              </b>
              <p className="my-1">次の予約は{stamp(limit, now)} からです。</p>
              {limit > car.endAt && !isReturn && (
                <button
                  className="mt-2 flex min-h-11 w-full items-center justify-between border-t border-current/20 pt-2 font-semibold"
                  type="button"
                  onClick={() => {
                    setDelta(limit - car.endAt)
                    setCustom(false)
                  }}
                >
                  {stamp(limit, now)} までに調整する
                  <ChevronRight size={16} aria-hidden />
                </button>
              )}
            </div>
          ) : invalid || !when ? (
            <p className="car-warning">{invalid}</p>
          ) : (
            !error &&
            version && (
              <div
                className="mt-4 flex items-center gap-3 rounded-2xl bg-home/10 p-4 text-sm font-semibold text-home-strong"
                role="status"
              >
                <CircleCheck className="shrink-0" size={20} aria-hidden />
                {isReturn
                  ? stamp(when, now) + (ended ? ' に返却時刻を変更します' : ' から車が空きます')
                  : following
                    ? `次の予約は${stamp(limit, now)} からです`
                    : '次の予約と重なりません'}
              </div>
            )
          )}
          {info}
          <button
            type="button"
            className={`mt-4 w-full car-primary${isReturn ? '' : ' car-gold'}`}
            disabled={blocked}
            onClick={submit}
          >
            {isReturn ? <Check aria-hidden /> : <ClockPlus aria-hidden />}
            {busy
              ? '保存中…'
              : clash
                ? '時間を調整してください'
                : isReturn
                  ? ended
                    ? '返却時刻を保存'
                    : '返却を確定する'
                  : when
                    ? `${stamp(when, now)} まで延長する`
                    : '終了時刻を選択'}
          </button>
        </>
      )}
      {error && (
        <div className="car-warning" role="alert">
          {error}
          {stale && (
            <button className="block min-h-11 font-bold underline" type="button" onClick={reload}>
              読み直す
            </button>
          )}
        </div>
      )}
    </div>
  )
}
