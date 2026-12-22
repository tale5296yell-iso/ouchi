import {
  CarFront,
  Check,
  ChevronDown,
  Clock3,
  LockKeyhole,
  Sparkles,
  TriangleAlert,
  UsersRound,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { MemberAvatar } from '@/home/MemberAvatar'
import { ApiError, api } from '@/lib/api'
import { ReminderSelect } from '@/notify/ReminderPicker'
import { FormPreparation } from '@/prep/FormPreparation'
import {
  emptyPrep,
  type PendingPrep,
  type PrepScope,
  type PrepTarget,
  prepHeaders,
  savePrep,
} from '@/prep/formPrep'
import { PrepRecovery } from '@/prep/PrepRecovery'
import {
  carTimeLabel,
  DAY,
  dateInput,
  dayLabel,
  fromInputs,
  hhmm,
  parseDate,
  startOfDay,
  timeInput,
  timeLabel,
  type Ymd,
  ymdOf,
} from './date'
import type { QuickDraft } from './quickEntry'
import { buildRule, type RepeatKind, readRule, repeatOptions } from './repeat'
import { SentenceEntry } from './SentenceEntry'
import {
  type CarView,
  type DetailedEvent,
  type Member,
  VISIBILITY_LABELS,
  type Visibility,
} from './types'

/*
 * 予定の追加・編集のフォーム（PR 2-3）。
 * - 通信が無いときは保存しない。入力は残し「通信が戻ったら保存してください」（requirements.md の 6.4、決定 3-A）
 * - サーバーのエラーは、入力を保ったまま「もう一度」できる
 * - 版の不一致（409）は上書きしない。最新を見せ、「最新の内容で編集し直す」を選べる
 */

type Props = {
  prepScope?: PrepScope
  /** 編集のときの予定（本人の物）。無ければ追加 */
  event?: DetailedEvent
  /** 追加のときの日 */
  day: Ymd
  fromHome?: boolean
  members: Member[]
  /**
   * occurrence：繰り返しの「この回だけ」を変える（event はその回。件名・場所・メモ・時刻だけ）。
   * 共有範囲・だれの予定か・繰り返し・車は、予定の全体で1つなので出さない
   */
  mode?: 'event' | 'occurrence' | 'split'
  onSaved: (e: { startAt: number }) => void
  onDeleted: () => void
  onCancel: () => void
}

type Draft = {
  title: string
  allDay: boolean
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  location: string
  memo: string
  visibility: Visibility
  memberIds: string[]
  /** 車を使うか。車の時間は「予定の始まりの何秒前から、終わりの何秒後まで」で持つ */
  carOn: boolean
  carBefore: number
  carAfter: number
  /** 単発の終日に付いた車の時間。日付を変えない編集で、返却・延長を上書きしない */
  adjustedCar?: { startAt: number; endAt: number; car: { startAt: number; endAt: number } }
  /** この回だけの形で、この回に車を使うか（繰り返しの車があるときだけ） */
  carThisTime: boolean
  repeat: RepeatKind
  /** 繰り返しの終わりの日（YYYY-MM-DD。空なら終わり無し） */
  repeatUntil: string
  /** 画面で作れない形の規則（そのまま保つ） */
  customRule: string
}

/** 車の前後の既定（前後30分。requirements.md の 7章 1） */
const CAR_MARGIN = 30 * 60

function draftOf(e: DetailedEvent | undefined, day: Ymd): Draft {
  if (!e) {
    const s = startOfDay(day)
    return {
      title: '',
      allDay: false,
      startDate: dateInput(s),
      startTime: '10:00',
      endDate: dateInput(s),
      endTime: '11:00',
      location: '',
      memo: '',
      visibility: 'full',
      memberIds: [],
      carOn: false,
      carBefore: CAR_MARGIN,
      carAfter: CAR_MARGIN,
      carThisTime: true,
      repeat: 'none',
      repeatUntil: '',
      customRule: '',
    }
  }
  const rr = readRule(e.rrule)
  // 終日の終わりは「翌日の0時」で持つので、入力欄には前日（最後の日）を出す
  const lastDay = e.allDay ? e.endAt - DAY : e.endAt
  return {
    title: e.title,
    allDay: e.allDay,
    startDate: dateInput(e.startAt),
    startTime: e.allDay ? '10:00' : timeInput(e.startAt),
    endDate: dateInput(lastDay),
    endTime: e.allDay ? '11:00' : timeInput(e.endAt),
    location: e.location ?? '',
    memo: e.memo ?? '',
    visibility: e.visibility,
    memberIds: [...e.memberIds],
    carOn: Boolean(e.car || e.carRule),
    adjustedCar:
      e.allDay && e.car && !e.rrule && (e.car.startAt !== e.startAt || e.car.endAt !== e.endAt)
        ? {
            startAt: e.startAt,
            endAt: e.endAt,
            car: { startAt: e.car.startAt, endAt: e.car.endAt },
          }
        : undefined,
    carBefore: e.allDay
      ? CAR_MARGIN
      : e.car
        ? e.startAt - e.car.startAt
        : e.carRule
          ? e.carRule.beforeMin * 60
          : CAR_MARGIN,
    carAfter: e.allDay
      ? CAR_MARGIN
      : e.car
        ? e.car.endAt - e.endAt
        : e.carRule
          ? e.carRule.afterMin * 60
          : CAR_MARGIN,
    carThisTime: !e.carOff,
    repeat: rr.kind,
    repeatUntil: rr.until,
    customRule: rr.kind === 'custom' ? (e.rrule ?? '') : '',
  }
}

/** 文章で指定できる項目だけを置き換える。車の候補と確認フォームで同じ計算を使う。 */
function withSentence(d: Draft, q: QuickDraft): Draft {
  return {
    ...d,
    title: q.title,
    startDate: q.date,
    endDate: q.endDate,
    allDay: q.allDay,
    startTime: q.allDay ? '10:00' : q.start,
    endTime: q.allDay ? '11:00' : q.end,
    carOn: q.car,
    carBefore: CAR_MARGIN,
    carAfter: CAR_MARGIN,
  }
}

/** 入力の予定の時間。だめなら理由の文 */
function rangeOf(d: Draft): { startAt: number; endAt: number } | string {
  let startAt: number | null
  let endAt: number | null
  if (d.allDay) {
    const s = parseDate(d.startDate)
    const e = parseDate(d.endDate)
    startAt = s && startOfDay(s)
    endAt = e && startOfDay(e) + DAY
  } else {
    startAt = fromInputs(d.startDate, d.startTime)
    endAt = fromInputs(d.endDate, d.endTime)
  }
  if (startAt === null || endAt === null) return '日時を確かめてください'
  if (startAt >= endAt) return '終わりは始まりより後にしてください'
  return { startAt, endAt }
}

/** 終日は最後の日の翌日0時まで、前後の余裕なし。時刻指定の入力は切り替えても保つ。 */
function carOf(d: Draft): { startAt: number; endAt: number } | null {
  const r = rangeOf(d)
  if (!d.carOn || typeof r === 'string') return null
  if (d.allDay) {
    const saved = d.adjustedCar
    return saved && d.repeat === 'none' && saved.startAt === r.startAt && saved.endAt === r.endAt
      ? saved.car
      : r
  }
  return { startAt: r.startAt - d.carBefore, endAt: r.endAt + d.carAfter }
}

/** 入力から送る中身を作る。だめなら理由の文 */
function toBody(d: Draft, once: boolean): Record<string, unknown> | string {
  if (!d.title.trim()) return '件名を入れてください'
  const r = rangeOf(d)
  if (typeof r === 'string') return r
  const { startAt, endAt } = r
  const car = once && !d.carThisTime ? null : carOf(d)
  if (car && car.startAt >= car.endAt) return '車の返却は出発より後にしてください'
  if (car && car.endAt - car.startAt > 7 * DAY)
    return '車を予約できるのは一度に7日間までです。期間を短くするか、「車を使う」を外してください。'
  if (
    !once &&
    car &&
    d.allDay &&
    d.repeat === 'daily' &&
    endAt - startAt > DAY &&
    d.repeatUntil !== d.startDate
  )
    return '毎日繰り返すと車の予約が重なります。終日を1日分にするか、繰り返しを変えてください。'
  const startDay = parseDate(d.startDate)
  if (
    startDay &&
    d.repeat !== 'none' &&
    d.repeat !== 'custom' &&
    !repeatOptions(startDay).some((o) => o.kind === d.repeat)
  ) {
    return '始まりの日を変えたので、繰り返しを選び直してください'
  }
  if (d.repeatUntil && d.repeatUntil < d.startDate) {
    return '繰り返しの終わりは、始まりの日より後にしてください'
  }
  return {
    title: d.title.trim(),
    allDay: d.allDay,
    startAt,
    endAt,
    location: d.location.trim() || null,
    memo: d.memo.trim() || null,
    visibility: d.visibility,
    memberIds: d.memberIds,
    // 車を使わないときは null（付いていた車は外す。無ければ何も変わらない）
    car,
    rrule: startDay ? buildRule(d.repeat, startDay, d.repeatUntil, d.customRule) : null,
  }
}

type Status =
  | { kind: 'idle' }
  | { kind: 'denied' }
  | { kind: 'saving' }
  | { kind: 'error'; message: string }
  | { kind: 'conflict'; latest: DetailedEvent | null }
  | { kind: 'car'; conflicts: CarView[] }
  | { kind: 'split'; affected: number[] }
  | { kind: 'packing'; token: string; count: number; remove: boolean; confirmedExceptions: boolean }

function packingConfirmation(e: unknown) {
  if (!(e instanceof ApiError) || e.status !== 409) return
  const error = e.data.error as { code?: string } | undefined
  const value = e.data.packingConfirmation as { token?: string; count?: number } | undefined
  if (error?.code !== 'packing_confirmation' || typeof value?.token !== 'string' || !value.token)
    return
  if (typeof value.count !== 'number' || !Number.isSafeInteger(value.count) || value.count < 1)
    return
  return { token: value.token, count: value.count }
}

const field = 'ui-field min-w-0'
const presets = [
  { title: '送迎', minutes: 30 },
  { title: '習い事', minutes: 60 },
  { title: '通院', minutes: 60 },
]
const visibilityIcons = { full: UsersRound, busy: Clock3, private: LockKeyhole }

/** 所要時間を指定したときだけ、日をまたぐ場合も含めて終わりを合わせる。 */
function withDuration(d: Draft, minutes: number): Draft {
  const start = fromInputs(d.startDate, d.startTime)
  if (start === null) return d
  const end = start + minutes * 60
  return { ...d, allDay: false, endDate: dateInput(end), endTime: timeInput(end) }
}

export function EventForm({
  prepScope,
  event,
  day,
  fromHome = false,
  members,
  mode = 'event',
  onSaved,
  onDeleted,
  onCancel,
}: Props) {
  const once = mode === 'occurrence'
  /** この回以降（event は繰り返しの中身に、この回の時刻と識別子を入れた物） */
  const split = mode === 'split'
  const [draft, changeDraft] = useState(() => draftOf(event, day))
  const [prep, setPrep] = useState(emptyPrep)
  const [pending, setPending] = useState<PendingPrep | null>(null)
  const hasPrep = prep.packing.length > 0 || prep.shopping.length > 0
  const unfinished = prep.packingInput.trim()
    ? '持ち物'
    : prep.shoppingInput.trim()
      ? '買い物'
      : null
  const [writing, setWriting] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const previousMode = useRef(writing)
  useEffect(() => {
    if (previousMode.current === writing) return
    previousMode.current = writing
    // シートの取っ手ごと動かさず、入力部分だけを先頭に戻す。
    heading.current?.focus({ preventScroll: true })
    heading.current?.closest('.overflow-y-auto')?.scrollTo?.(0, 0)
  }, [writing])
  const switchInput = () => {
    setWriting(!writing)
  }
  const [duration, setDuration] = useState<number | null>(null)
  const alert = useRef<HTMLDivElement>(null)
  const sharing = useRef<HTMLFieldSetElement>(null)
  const VisibilityIcon = visibilityIcons[draft.visibility]
  const [source, setSource] = useState(event)
  const version = source?.version
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  // 確認した内容が変われば、消える回と品数をサーバーでもう一度確かめる。
  const resetConfirmation = () => {
    if (status.kind === 'packing' || status.kind === 'split') setStatus({ kind: 'idle' })
  }
  const setDraft: typeof changeDraft = (next) => {
    resetConfirmation()
    changeDraft(next)
  }
  useEffect(() => {
    if (status.kind === 'packing' || status.kind === 'split') {
      alert.current?.focus()
    } else if (status.kind === 'error' || (!event && status.kind === 'car')) {
      alert.current?.scrollIntoView?.({ block: 'start' })
    }
  }, [event, status])
  useEffect(() => {
    if (status.kind !== 'packing') return
    const clear = () => setStatus({ kind: 'idle' })
    if (document.hidden || !navigator.onLine) clear()
    document.addEventListener('visibilitychange', clear)
    window.addEventListener('offline', clear)
    return () => {
      document.removeEventListener('visibilitychange', clear)
      window.removeEventListener('offline', clear)
    }
  }, [status.kind])
  const [confirmDelete, setConfirmDelete] = useState(false)
  /** 自分への通知（予定の全体。この回だけ・この回以降の編集では出さない）。saved は保存済みの値 */
  const withReminder = mode === 'event'
  const [reminder, setReminder] = useState<{ saved: number | null; value: number | null } | null>(
    event ? null : { saved: null, value: null },
  )
  useEffect(() => {
    if (!event || !withReminder) return
    let live = true
    api<{ minutesBefore: number | null }>(`/notify/reminders/${event.id}`)
      .then((r) => live && setReminder({ saved: r.minutesBefore, value: r.minutesBefore }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [event, withReminder])
  const id = useId()
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))

  /** 失敗を、入力を残したまま知らせる */
  const fail = (e: unknown, remove = false, confirmedExceptions = false) => {
    const confirmation = packingConfirmation(e)
    const code = e instanceof ApiError && (e.data.error as { code?: string } | undefined)?.code
    if (e instanceof ApiError && (e.status === 401 || code === 'scope_changed')) {
      setPrep(emptyPrep)
      setStatus({ kind: 'denied' })
      prepScope?.onMismatch?.()
    } else if (confirmation) {
      setConfirmDelete(false)
      setStatus({ kind: 'packing', ...confirmation, remove, confirmedExceptions })
    } else if (e instanceof ApiError && e.status === 409 && Array.isArray(e.data.affected)) {
      setStatus({ kind: 'split', affected: e.data.affected as number[] })
    } else if (e instanceof ApiError && e.status === 409 && Array.isArray(e.data.conflicts)) {
      setStatus({ kind: 'car', conflicts: e.data.conflicts as CarView[] })
    } else if (e instanceof ApiError && e.status === 409) {
      setStatus({ kind: 'conflict', latest: (e.data.event as DetailedEvent | undefined) ?? null })
    } else if (e instanceof ApiError && e.status === 0) {
      setStatus({
        kind: 'error',
        message: '通信がありません。入力は残してあります。通信が戻ったら保存してください。',
      })
    } else if (e instanceof ApiError && e.status === 404) {
      setStatus({ kind: 'error', message: 'この予定は、ほかの端末で消されました。' })
    } else {
      const why = e instanceof ApiError ? e.message : 'うまくいきませんでした'
      setStatus({
        kind: 'error',
        message: `保存できませんでした（${why}）。もう一度押してください。`,
      })
    }
  }

  const save = async (d: Draft = draft, confirm = false, packingToken?: string) => {
    if (
      status.kind === 'saving' ||
      status.kind === 'conflict' ||
      (status.kind === 'packing' && !packingToken) ||
      (status.kind === 'split' && !confirm)
    )
      return
    const body = toBody(d, once)
    if (typeof body === 'string') {
      setStatus({ kind: 'error', message: body })
      return
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      fail(new ApiError(0, ''))
      return
    }
    const scope = d.visibility === 'full' ? prepScope : undefined
    if (scope && unfinished) {
      setStatus({
        kind: 'error',
        message: `${unfinished}に入力中の品があります。「追加」を押すか、入力欄を空にしてください。`,
      })
      return
    }
    const scopeHeaders = scope && hasPrep ? prepHeaders(scope) : undefined
    const headers = packingToken
      ? { ...scopeHeaders, 'X-Packing-Confirmation': packingToken }
      : scopeHeaders
    type Receipt = { prepTarget?: PrepTarget }
    const finish = async (receipt: Receipt) => {
      const startAt = body.startAt as number
      if (scope && hasPrep) {
        const rest = await savePrep({
          scope,
          startAt,
          target: receipt.prepTarget,
          packing: prep.packing,
          shopping: prep.shopping,
        })
        if (rest) {
          setPending(rest)
          return
        }
      }
      // 送信中に閉じたシートから、次に開いた予定を閉じない。
      if (heading.current) onSaved({ startAt })
    }
    setStatus({ kind: 'saving' })
    try {
      if (split && event) {
        const r = await api<Receipt>(`/events/${event.id}/split`, {
          method: 'POST',
          headers,
          body: { ...body, version, key: event.occurrenceKey, confirm },
        })
        await finish(r)
        return
      }
      if (once && event) {
        const r = await api<Receipt>(`/events/${event.id}/occurrences/${event.occurrenceKey}`, {
          method: 'PUT',
          headers,
          body: {
            version,
            title: body.title,
            location: body.location,
            memo: body.memo,
            startAt: body.startAt,
            endAt: body.endAt,
            // 繰り返しの車があるときだけ：この回に車を使うか
            ...(event.carRule ? { car: d.carThisTime } : {}),
          },
        })
        await finish(r)
        return
      }
      const r = event
        ? await api<Receipt & { event: DetailedEvent }>(`/events/${event.id}`, {
            method: 'PATCH',
            headers,
            body: { ...body, version, confirm },
          })
        : await api<Receipt & { event: DetailedEvent }>('/events', {
            method: 'POST',
            headers,
            body,
          })
      if (r.event && reminder && reminder.value !== reminder.saved) {
        // 通知は予定とは別に保存する。失敗しても予定の保存は取り消さない（後で選び直せる）
        await api(`/notify/reminders/${r.event.id}`, {
          method: 'PUT',
          body: { minutesBefore: reminder.value },
        }).catch(() => {})
      }
      await finish(r)
    } catch (e) {
      fail(e, false, confirm)
    }
  }

  const remove = async (packingToken?: string) => {
    if (!event || status.kind === 'saving' || status.kind === 'conflict') return
    const headers = packingToken ? { 'X-Packing-Confirmation': packingToken } : undefined
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      fail(new ApiError(0, ''))
      return
    }
    setStatus({ kind: 'saving' })
    try {
      if (once) {
        await api(`/events/${event.id}/occurrences/${event.occurrenceKey}`, {
          method: 'PUT',
          headers,
          body: { version, cancelled: true },
        })
      } else {
        await api(`/events/${event.id}?version=${version}`, { method: 'DELETE', headers })
      }
      onDeleted()
    } catch (e) {
      fail(e, true)
    }
  }

  if (status.kind === 'denied')
    return (
      <section>
        <h2 id="event-form-title" role="alert">
          ログイン状態を確認してください。
        </h2>
        <button type="button" className="min-h-11 text-schedule-strong" onClick={onCancel}>
          一覧に戻って読み直す
        </button>
      </section>
    )
  if (pending)
    return <PrepRecovery pending={pending} onDone={() => onSaved({ startAt: pending.startAt })} />

  const carSection = (
    <div className="ui-card px-3 py-1">
      <CarSection draft={draft} setDraft={setDraft} />
    </div>
  )
  const canSetDuration = fromInputs(draft.startDate, draft.startTime) !== null
  const chooseDuration = (minutes: number, title = draft.title) => {
    setDuration(minutes)
    setDraft(withDuration({ ...draft, title }, minutes))
  }
  const canWrite = !event && mode === 'event'
  const repeating = draft.repeat !== 'none'
  if (writing && canWrite && !repeating) {
    const original = draftOf(undefined, day)
    const changed =
      duration !== null ||
      (
        [
          'title',
          'allDay',
          'startDate',
          'endDate',
          'startTime',
          'endTime',
          'carOn',
          'carBefore',
          'carAfter',
        ] as const
      ).some((k) => draft[k] !== original[k])
    return (
      <SentenceEntry
        heading={heading}
        selected={fromHome ? undefined : original.startDate}
        changed={changed}
        carRange={(q) => carOf(withSentence(draft, q))}
        onBack={switchInput}
        onApply={(q) => {
          setDuration(null)
          setDraft(withSentence(draft, q))
          setStatus({ kind: 'idle' })
          switchInput()
        }}
      />
    )
  }
  return (
    <form
      inert={status.kind === 'saving'}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          ref={heading}
          tabIndex={-1}
          id="event-form-title"
          className="text-xl text-schedule-strong"
        >
          {once
            ? 'この回を変える'
            : split
              ? 'この回以降を変える'
              : event
                ? '予定を変える'
                : '予定を追加'}
        </h2>
        {canWrite && (
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-schedule/15 px-3 font-bold text-sm text-schedule-strong disabled:opacity-50"
            onClick={switchInput}
            disabled={repeating || status.kind === 'saving'}
          >
            <Sparkles aria-hidden className="size-4" />
            文章で入力
          </button>
        )}
        {canWrite && repeating && (
          <p className="w-full text-ink/75 text-sm">
            繰り返す予定は文章で入力できません。手入力で続けてください。
          </p>
        )}
      </div>

      <div className={event ? 'ui-card flex flex-col gap-4 p-4' : 'flex flex-col gap-2'}>
        <label className="flex flex-col gap-1">
          <span className="font-bold">件名</span>
          <input
            className={field}
            placeholder="どんな予定？"
            value={draft.title}
            maxLength={100}
            onChange={(e) => set('title', e.target.value)}
          />
        </label>

        {!event && !draft.title && !draft.allDay && (
          <fieldset className="grid min-w-0 grid-cols-3 gap-2" aria-label="よく使う予定">
            {presets.map(({ title, minutes }) => (
              <button
                key={title}
                type="button"
                disabled={!canSetDuration}
                className="min-h-11 rounded-xl bg-schedule/10 font-bold text-schedule-strong text-sm disabled:opacity-50"
                onClick={() => chooseDuration(minutes, title)}
              >
                {title}
                <span className="block text-xs">{minutes === 60 ? '1時間' : '30分'}</span>
              </button>
            ))}
          </fieldset>
        )}
        {!once && (
          <div className="flex flex-wrap gap-1 rounded-2xl bg-muted p-1">
            {!event &&
              [30, 60].map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  disabled={!canSetDuration}
                  aria-pressed={duration === minutes && canSetDuration}
                  className="min-h-11 flex-1 rounded-xl px-2 font-bold aria-pressed:bg-schedule-strong aria-pressed:text-on-strong disabled:opacity-50"
                  onClick={() => chooseDuration(minutes)}
                >
                  {minutes === 30 ? '30分' : '1時間'}
                </button>
              ))}
            <label
              className={`flex min-h-11 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-1 font-bold ${draft.allDay ? 'bg-schedule-strong text-on-strong' : ''}`}
            >
              <input
                type="checkbox"
                className="size-4"
                checked={draft.allDay}
                onChange={(e) => {
                  setDuration(null)
                  set('allDay', e.target.checked)
                }}
              />
              終日
            </label>
          </div>
        )}
        <fieldset className="flex min-w-0 flex-wrap gap-2">
          <legend className="mb-1 font-bold">始まり</legend>
          <input
            type="date"
            id="event-start-date"
            aria-label="始まりの日"
            className={`${field} flex-[1.45_1_10em]`}
            value={draft.startDate}
            onChange={(e) => {
              const v = e.target.value
              // 始まりの日を動かしたら、終わりの日も同じだけ動かす（前の日に取り残さない）
              setDraft((d) => {
                const before = parseDate(d.startDate)
                const after = parseDate(v)
                const end = parseDate(d.endDate)
                if (duration) return withDuration({ ...d, startDate: v }, duration)
                if (!before || !after || !end) return { ...d, startDate: v }
                const shift = startOfDay(after) - startOfDay(before)
                return { ...d, startDate: v, endDate: dateInput(startOfDay(end) + shift) }
              })
            }}
          />
          {!draft.allDay && (
            <input
              type="time"
              aria-label="始まりの時刻"
              className={`${field} flex-[1_1_8em]`}
              value={draft.startTime}
              onChange={(e) => {
                const next = { ...draft, startTime: e.target.value }
                setDraft(duration ? withDuration(next, duration) : next)
              }}
            />
          )}
        </fieldset>

        <fieldset className="flex min-w-0 flex-wrap gap-2">
          <legend className="mb-1 font-bold">終わり</legend>
          <input
            type="date"
            aria-label="終わりの日"
            className={`${field} flex-[1.45_1_10em]`}
            value={draft.endDate}
            onChange={(e) => {
              setDuration(null)
              set('endDate', e.target.value)
            }}
          />
          {!draft.allDay && (
            <input
              type="time"
              aria-label="終わりの時刻"
              className={`${field} flex-[1_1_8em]`}
              value={draft.endTime}
              onChange={(e) => {
                setDuration(null)
                set('endTime', e.target.value)
              }}
            />
          )}
        </fieldset>
      </div>

      {!once && draft.allDay && carSection}
      {!once && (
        <div className="flex flex-col gap-3">
          {members.length > 0 && (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 font-bold">だれの予定か</legend>
              <div className="flex flex-wrap gap-2">
                {members.map((m) => {
                  const on = draft.memberIds.includes(m.id)
                  return (
                    <label
                      key={m.id}
                      className={`flex min-h-11 max-w-full items-center gap-1.5 rounded-full border py-1 pr-2 pl-1 font-bold text-sm focus-within:outline-2 ${on ? 'border-schedule-strong bg-schedule/15 text-schedule-strong' : 'border-input bg-card'}`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        aria-label={m.displayName}
                        checked={on}
                        onChange={(e) =>
                          set(
                            'memberIds',
                            e.target.checked
                              ? [...draft.memberIds, m.id]
                              : draft.memberIds.filter((x) => x !== m.id),
                          )
                        }
                      />
                      <MemberAvatar member={m} size="large" />
                      <span className="wrap-anywhere">{m.displayName}</span>
                      {on && <Check aria-hidden className="size-4 shrink-0" />}
                    </label>
                  )
                })}
              </div>
            </fieldset>
          )}

          <fieldset className="min-w-0" ref={sharing}>
            <legend className="mb-1 font-bold">共有の範囲</legend>
            <div className="grid grid-cols-3 gap-1">
              {(['full', 'busy', 'private'] as const).map((v) => {
                const Icon = visibilityIcons[v]
                return (
                  <label
                    key={v}
                    className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border py-2 text-center font-bold text-sm focus-within:outline-2 ${draft.visibility === v ? 'border-schedule-strong bg-schedule-strong text-on-strong' : 'border-input bg-card'}`}
                  >
                    <input
                      type="radio"
                      className="sr-only"
                      name={`${id}-visibility`}
                      checked={draft.visibility === v}
                      onChange={() => set('visibility', v)}
                    />
                    <Icon aria-hidden className="size-5" />
                    {VISIBILITY_LABELS[v].label}
                  </label>
                )
              })}
            </div>
            <p className="mt-2 text-ink/75 text-sm" aria-live="polite">
              {VISIBILITY_LABELS[draft.visibility].note}
            </p>
            {source?.visibility === 'full' && draft.visibility !== 'full' && (
              <p role="status" className="mt-2 rounded-xl bg-kondate/10 p-3 text-sm">
                保存すると、この予定の持ち物は家族の一覧と件数から外れ、チェックや変更もできなくなります。「内容まで共有」に戻すと再び表示されます。
              </p>
            )}
          </fieldset>
        </div>
      )}

      {!once && !draft.allDay && carSection}
      {once && event?.carRule && (
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            className="size-5"
            checked={draft.carThisTime}
            onChange={(e) => set('carThisTime', e.target.checked)}
          />
          <span className="font-bold">この回は車を使う</span>
        </label>
      )}

      {prepScope && draft.visibility === 'full' && (
        <FormPreparation
          draft={prep}
          onChange={(next) => {
            resetConfirmation()
            setPrep(next)
          }}
          day={draft.startDate}
          repeat={repeating && !once}
          scope={prepScope}
          existing={
            source?.visibility === 'full'
              ? { eventId: source.id, startAt: source.startAt }
              : undefined
          }
          disabled={status.kind === 'saving'}
        />
      )}
      {draft.visibility !== 'full' && (hasPrep || unfinished) && (
        <p role="status" className="rounded-xl bg-kondate/10 p-3 text-sm">
          「内容まで共有」に戻すと準備の入力を続けられます。今の共有範囲では持ち物・買い物の変更は保存されません。
        </p>
      )}

      <details className="ui-card group px-3 py-1" open={event ? true : undefined}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-bold">
          {once
            ? '場所・メモ'
            : withReminder
              ? '場所・メモ・繰り返し・通知'
              : '場所・メモ・繰り返し'}
          <ChevronDown aria-hidden className="size-5 shrink-0 group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-3 py-3">
          <label className="flex flex-col gap-1">
            <span className="font-bold">場所</span>
            <input
              className={field}
              value={draft.location}
              maxLength={100}
              onChange={(e) => set('location', e.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-bold">メモ</span>
            <textarea
              className={`${field} min-h-24 py-2`}
              value={draft.memo}
              maxLength={1000}
              onChange={(e) => set('memo', e.target.value)}
            />
          </label>

          {!once && <RepeatSection draft={draft} setDraft={setDraft} />}
          {withReminder && reminder && (
            <div>
              <ReminderSelect
                allDay={draft.allDay}
                value={reminder.value}
                onChange={(v) => {
                  resetConfirmation()
                  setReminder({ ...reminder, value: v })
                }}
              />
            </div>
          )}
        </div>
      </details>

      {(status.kind === 'error' || status.kind === 'car') && <div ref={alert} />}
      {status.kind === 'error' && (
        <p role="alert" className="rounded-xl bg-todo/10 p-3">
          {status.message}
        </p>
      )}
      {status.kind === 'conflict' && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl bg-kondate/10 p-3">
          <p className="font-bold">ほかの端末で先に変わりました。上書きしていません。</p>
          {(once || !status.latest) && (
            // 競合時に返る予定は繰り返しの初回。この回の時刻や車の有無で編集し直すには一覧を読み直す。
            <button
              type="button"
              className="min-h-11 self-start rounded-xl border border-input bg-card px-4 font-bold"
              onClick={onCancel}
            >
              一覧に戻って読み直す
            </button>
          )}
          {!once && status.latest && (
            <>
              <p className="text-sm">
                今の内容：{status.latest.title}（{dateInput(status.latest.startAt)}{' '}
                {timeLabel(status.latest, ymdOf(status.latest.startAt))}）
              </p>
              <button
                type="button"
                className="min-h-11 self-start rounded-xl border border-input bg-card px-4 font-bold"
                onClick={() => {
                  const latest = status.latest as DetailedEvent
                  // この回以降のときは、最新の内容でも選んだ回の日時に合わせる（系列の初日に戻さない）
                  const key = event?.occurrenceKey
                  const base =
                    split && typeof key === 'number'
                      ? {
                          ...latest,
                          startAt: key,
                          endAt: key + (latest.endAt - latest.startAt),
                        }
                      : latest
                  setDraft(draftOf(base, day))
                  setPrep(emptyPrep)
                  setSource(base)
                  setStatus({ kind: 'idle' })
                }}
              >
                最新の内容で編集し直す
              </button>
            </>
          )}
        </div>
      )}

      {status.kind === 'car' && (
        <div role="alert" className="flex flex-col gap-3">
          <div className="rounded-[1.1rem] bg-caution px-4 py-3.5 text-caution-foreground">
            <p className="font-bold font-heading">
              <TriangleAlert aria-hidden className="mr-1 inline size-4 align-text-bottom" />
              車の予約が重なっています
            </p>
            {overlapText(status.conflicts, carOf(draft)) && (
              <p className="text-sm">{overlapText(status.conflicts, carOf(draft))}</p>
            )}
          </div>
          <CarTimeline
            mine={carOf(draft)}
            others={status.conflicts}
            nameOf={(id) => members.find((m) => m.id === id)?.displayName ?? ''}
          />
          <p className="text-ink/70 text-sm">
            {draft.allDay
              ? '日付を変えるか、「終日」を外して時間を指定できます。'
              : '車を使う時間だけ変えるか、車を予約せずに予定だけ保存できます（入力はそのままです）。'}
          </p>
          <button
            type="button"
            className="min-h-12 rounded-[0.9375rem] bg-schedule-strong font-bold text-on-strong shadow-sm"
            onClick={() => {
              setStatus({ kind: 'idle' })
              document.getElementById(draft.allDay ? 'event-start-date' : 'car-start')?.focus()
            }}
          >
            {draft.allDay ? '日付を見直す' : '車の時間を変える'}
          </button>
          <button
            type="button"
            className="min-h-12 rounded-[0.9375rem] bg-(--tab-selected) font-bold text-schedule-strong"
            onClick={() => {
              const d = { ...draft, carOn: false, carThisTime: false }
              setDraft(d)
              void save(d)
            }}
          >
            {hasPrep && draft.visibility === 'full'
              ? '車を予約せず予定と準備を保存'
              : '車を予約せず予定だけ保存'}
          </button>
        </div>
      )}

      <div
        className={
          event
            ? 'grid gap-3'
            : 'sticky bottom-0 z-10 -mx-5 border-input border-t bg-paper px-5 pb-[max(0.5rem,env(safe-area-inset-bottom))]'
        }
      >
        {!event && (
          <button
            type="button"
            className="flex min-h-11 w-full items-center justify-center gap-2 font-bold text-sm"
            onClick={() => {
              sharing.current
                ?.querySelector<HTMLInputElement>('input:checked')
                ?.focus({ preventScroll: true })
              sharing.current?.scrollIntoView?.({ block: 'center' })
            }}
          >
            <VisibilityIcon aria-hidden className="size-4" />
            {VISIBILITY_LABELS[draft.visibility].label}
            {draft.visibility !== 'full' && carOf(draft) && '（車の時間と名前は共有）'}
            <ChevronDown aria-hidden className="size-4 rotate-180" />
          </button>
        )}
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <button
            type="submit"
            disabled={
              status.kind === 'saving' ||
              status.kind === 'conflict' ||
              status.kind === 'split' ||
              status.kind === 'packing'
            }
            className="min-h-12 rounded-xl bg-schedule-strong font-bold text-on-strong disabled:opacity-50"
          >
            {status.kind === 'saving' ? '保存しています…' : '保存する'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={status.kind === 'saving'}
            className="col-start-1 row-start-1 min-h-11 rounded-xl border border-input font-bold"
          >
            やめる
          </button>
        </div>
      </div>

      {status.kind === 'packing' && (
        <div
          ref={alert}
          role="alert"
          tabIndex={-1}
          className="flex flex-col gap-3 rounded-xl bg-kondate/10 p-3"
        >
          <p className="font-bold">
            {status.remove
              ? once
                ? 'この回を取り消すと'
                : source?.rrule
                  ? 'すべての回を消すと'
                  : 'この予定を消すと'
              : 'この変更でなくなる回と一緒に'}
            、持ち物も{status.count}点消えます。
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="min-h-11 rounded-xl bg-todo-strong px-4 font-bold text-on-strong"
              onClick={() =>
                status.remove
                  ? void remove(status.token)
                  : void save(draft, status.confirmedExceptions, status.token)
              }
            >
              {status.remove ? '持ち物も消す' : '持ち物を消して保存する'}
            </button>
            <button
              type="button"
              className="min-h-11 rounded-xl border border-input bg-card px-4 font-bold"
              onClick={() => setStatus({ kind: 'idle' })}
            >
              中止する
            </button>
          </div>
        </div>
      )}
      {status.kind === 'split' && (
        <div
          ref={alert}
          role="alert"
          tabIndex={-1}
          className="flex flex-col gap-2 rounded-xl bg-kondate/10 p-3"
        >
          <p className="font-bold">新しい繰り返しに当てはまらない回があります</p>
          <p className="text-sm">
            次の回の「この回だけ」の変更・取消は、保存すると消えます：
            {status.affected.map((k) => dayLabel(ymdOf(k))).join('、')}
          </p>
          <button
            type="button"
            className="min-h-11 self-start rounded-xl border border-input bg-card px-4 font-bold"
            onClick={() => void save(draft, true)}
          >
            消して保存する
          </button>
        </div>
      )}

      {event &&
        !split &&
        status.kind !== 'packing' &&
        status.kind !== 'conflict' &&
        (confirmDelete ? (
          <div className="flex flex-col gap-2 rounded-xl border border-todo/40 p-3">
            <p>
              {once
                ? 'この回だけを取り消しますか？（ほかの回は残ります）'
                : source?.rrule
                  ? 'すべての回を消しますか？'
                  : 'この予定を消しますか？'}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void remove()}
                disabled={status.kind === 'saving'}
                className="min-h-11 rounded-xl bg-todo-strong px-4 font-bold text-on-strong"
              >
                消す
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-11 rounded-xl border border-input px-4"
              >
                消さない
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="min-h-11 self-start px-1 text-todo-strong underline"
          >
            {once ? 'この回を取り消す' : source?.rrule ? 'すべての回を消す' : 'この予定を消す'}
          </button>
        ))}
    </form>
  )
}

/** 「車を使う」の欄。時間は予定の前後の差で持ち、予定を動かすと同じだけ動く */
function CarSection({
  draft,
  setDraft,
}: {
  draft: Draft
  setDraft: (f: (d: Draft) => Draft) => void
}) {
  const range = rangeOf(draft)
  const car = carOf(draft)
  const adjusted =
    car &&
    draft.allDay &&
    typeof range !== 'string' &&
    (range.startAt !== car.startAt || range.endAt !== car.endAt)
  const days = car && draft.allDay ? (car.endAt - car.startAt) / DAY : 0
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">車</legend>
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="size-5"
          checked={draft.carOn}
          onChange={(e) => setDraft((d) => ({ ...d, carOn: e.target.checked }))}
        />
        <span className="font-bold">車を使う</span>
        {draft.allDay && <CarFront aria-hidden className="ml-auto size-5 text-home-strong" />}
      </label>
      {draft.carOn && typeof range !== 'string' && car && (
        <>
          {draft.allDay ? (
            <div className="mb-2 rounded-xl bg-home/10 p-3 text-home-strong" aria-live="polite">
              {adjusted ? (
                <>
                  <p className="font-bold">車の時間は調整済みです</p>
                  <p className="mt-1 font-bold text-ink tabular-nums">
                    {carTimeLabel(car.startAt, car.endAt)}
                  </p>
                  <button
                    type="button"
                    className="min-h-11 text-sm underline"
                    onClick={() => setDraft((d) => ({ ...d, adjustedCar: undefined }))}
                  >
                    終日予約に戻す
                  </button>
                </>
              ) : days > 7 ? (
                <p className="font-bold">車の予約は一度に7日間までです</p>
              ) : (
                <>
                  <p className="flex flex-wrap items-center justify-between gap-1 font-bold">
                    <span>終日予約</span>
                    <span className="rounded-full bg-home/15 px-2 py-0.5 text-sm">
                      {days}日{days > 1 && '間'}（{days * 24}時間）
                    </span>
                  </p>
                  <p className="mt-1 font-bold text-ink tabular-nums">
                    {carTimeLabel(car.startAt, car.endAt)}
                  </p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2 rounded-xl bg-schedule/10 p-3">
                <label className="flex min-w-0 flex-[1_1_8em] flex-col gap-1">
                  <span className="text-sm">出発</span>
                  <input
                    id="car-start"
                    type="time"
                    className={field}
                    value={timeInput(car.startAt)}
                    onChange={(e) => {
                      const t = fromInputs(dateInput(car.startAt), e.target.value)
                      if (t !== null) setDraft((d) => ({ ...d, carBefore: range.startAt - t }))
                    }}
                  />
                </label>
                <label className="flex min-w-0 flex-[1_1_8em] flex-col gap-1">
                  <span className="text-sm">返却</span>
                  <input
                    type="time"
                    className={field}
                    value={timeInput(car.endAt)}
                    onChange={(e) => {
                      const t = fromInputs(dateInput(car.endAt), e.target.value)
                      if (t !== null) setDraft((d) => ({ ...d, carAfter: t - range.endAt }))
                    }}
                  />
                </label>
              </div>
              <p className="text-ink/70 text-sm">
                はじめは前後30分を含めています。時間は変えられます。
              </p>
            </>
          )}
          {draft.repeat !== 'none' && (
            <p className="text-ink/70 text-sm">
              毎回、車を予約します（6か月先まで。先の回は毎日足します）。ほかの予約と重なった回は、予定のタブでお知らせします。
            </p>
          )}
          {draft.visibility !== 'full' && (
            <p role="note" className="rounded-xl bg-kondate/10 p-3 text-sm">
              車の予約（
              {adjusted
                ? carTimeLabel(car.startAt, car.endAt)
                : draft.allDay
                  ? '終日'
                  : `${hhmm(car.startAt)}〜${hhmm(car.endAt)}`}
              ）と、あなたの名前は家族に見えます。
            </p>
          )}
        </>
      )}
    </fieldset>
  )
}

/** 「繰り返し」の欄。選択肢は始まりの日（曜日・第何週）に合わせる */
function RepeatSection({
  draft,
  setDraft,
}: {
  draft: Draft
  setDraft: (f: (d: Draft) => Draft) => void
}) {
  const startDay = parseDate(draft.startDate)
  if (!startDay) return null
  const opts = repeatOptions(startDay)
  // 始まりの日を動かして、選んでいた形（第n曜日など）が無くなったら「なし」に見せない
  const known = opts.some((o) => o.kind === draft.repeat)
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1">
        <span className="font-bold">繰り返し</span>
        <select
          className={field}
          value={known ? draft.repeat : draft.repeat === 'custom' ? 'custom' : 'none'}
          onChange={(e) => setDraft((d) => ({ ...d, repeat: e.target.value as RepeatKind }))}
        >
          {opts.map((o) => (
            <option key={o.kind} value={o.kind}>
              {o.label}
            </option>
          ))}
          {draft.repeat === 'custom' && <option value="custom">今の決まりのまま</option>}
        </select>
      </label>
      {draft.repeat !== 'none' && draft.repeat !== 'custom' && (
        <label className="flex flex-col gap-1">
          <span className="text-sm">終わりの日（空なら、ずっと）</span>
          <input
            type="date"
            className={field}
            value={draft.repeatUntil}
            onChange={(e) => setDraft((d) => ({ ...d, repeatUntil: e.target.value }))}
          />
        </label>
      )}
    </div>
  )
}

/** 重なっている時間の文（例：14:30 – 15:30 の1時間） */
export function overlapText(
  others: CarView[],
  mine: { startAt: number; endAt: number } | null,
): string | null {
  if (!mine || others.length === 0) return null
  if (others.length > 1) return `${others.length}件の予約と重なっています`
  const from = Math.max(mine.startAt, Math.min(...others.map((o) => o.startAt)))
  const to = Math.min(mine.endAt, Math.max(...others.map((o) => o.endAt)))
  if (to <= from) return null
  const min = Math.round((to - from) / 60)
  const len =
    min % 60 === 0
      ? `${min / 60}時間`
      : min > 60
        ? `${Math.floor(min / 60)}時間${min % 60}分`
        : `${min}分`
  return `${carTimeLabel(from, to)} の${len}`
}

/** 重なりの帯（見本 02 の右）：家族の予約と、この予定の車を同じ時間の軸に並べる */
function CarTimeline({
  mine,
  others,
  nameOf,
}: {
  mine: { startAt: number; endAt: number } | null
  others: CarView[]
  nameOf: (memberId: string | null) => string
}) {
  const rows = [
    ...others.map((o) => ({ key: o.id, who: nameOf(o.reservedBy) || '家族', at: o, mine: false })),
    ...(mine ? [{ key: 'mine', who: 'この予定', at: mine, mine: true }] : []),
  ]
  if (rows.length === 0) return null
  const from = Math.min(...rows.map((r) => r.at.startAt))
  const to = Math.max(...rows.map((r) => r.at.endAt))
  const span = Math.max(to - from, 1)
  return (
    <ul className="ui-card flex flex-col gap-3 p-4">
      {rows.map((r) => (
        <li key={r.key} className="flex flex-col gap-1.5">
          <span>
            <b className="mr-3">{r.who}</b>
            {dateInput(from) !== dateInput(to - 1) &&
              dateInput(r.at.startAt) === dateInput(r.at.endAt - 1) &&
              `${dayLabel(ymdOf(r.at.startAt))} `}
            {carTimeLabel(r.at.startAt, r.at.endAt)}
          </span>
          <span aria-hidden className="relative h-3.5 rounded-md bg-muted">
            <span
              className={`absolute inset-y-0 rounded-md ${r.mine ? 'bg-kondate-strong' : 'bg-home-strong'}`}
              style={{
                left: `${((r.at.startAt - from) / span) * 100}%`,
                width: `${((r.at.endAt - r.at.startAt) / span) * 100}%`,
              }}
            />
          </span>
        </li>
      ))}
    </ul>
  )
}
