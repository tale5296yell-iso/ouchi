import { useId, useState } from 'react'

import { ApiError, api } from '@/lib/api'
import {
  DAY,
  dateInput,
  fromInputs,
  parseDate,
  startOfDay,
  timeInput,
  timeLabel,
  type Ymd,
  ymdOf,
} from './date'
import { type DetailedEvent, type Member, VISIBILITY_LABELS, type Visibility } from './types'

/*
 * 予定の追加・編集のフォーム（PR 2-3）。
 * - 通信が無いときは保存しない。入力は残し「通信が戻ったら保存してください」（requirements.md の 6.4、決定 3-A）
 * - サーバーのエラーは、入力を保ったまま「もう一度」できる
 * - 版の不一致（409）は上書きしない。最新を見せ、「最新の内容で編集し直す」を選べる
 */

type Props = {
  /** 編集のときの予定（本人の物）。無ければ追加 */
  event?: DetailedEvent
  /** 追加のときの日 */
  day: Ymd
  members: Member[]
  onSaved: (e: DetailedEvent) => void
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
}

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
    }
  }
  // 終日の終わりは「翌日の0時」で持つので、入力欄には前日（最後の日）を出す
  const lastDay = e.allDay ? e.endAt - DAY : e.endAt
  return {
    title: e.title,
    allDay: e.allDay,
    startDate: dateInput(e.startAt),
    startTime: timeInput(e.startAt),
    endDate: dateInput(lastDay),
    endTime: timeInput(e.endAt),
    location: e.location ?? '',
    memo: e.memo ?? '',
    visibility: e.visibility,
    memberIds: [...e.memberIds],
  }
}

/** 入力から送る中身を作る。だめなら理由の文 */
function toBody(d: Draft): Record<string, unknown> | string {
  if (!d.title.trim()) return '件名を入れてください'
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
  return {
    title: d.title.trim(),
    allDay: d.allDay,
    startAt,
    endAt,
    location: d.location.trim() || null,
    memo: d.memo.trim() || null,
    visibility: d.visibility,
    memberIds: d.memberIds,
  }
}

type Status =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'error'; message: string }
  | { kind: 'conflict'; latest: DetailedEvent | null }

const field = 'min-h-11 w-full rounded-xl border border-ink/20 bg-white px-3'

export function EventForm({ event, day, members, onSaved, onDeleted, onCancel }: Props) {
  const [draft, setDraft] = useState(() => draftOf(event, day))
  const [version, setVersion] = useState(event?.version)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const id = useId()
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))

  /** 失敗を、入力を残したまま知らせる */
  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.status === 409) {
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

  const save = async () => {
    const body = toBody(draft)
    if (typeof body === 'string') {
      setStatus({ kind: 'error', message: body })
      return
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      fail(new ApiError(0, ''))
      return
    }
    setStatus({ kind: 'saving' })
    try {
      const r = event
        ? await api<{ event: DetailedEvent }>(`/events/${event.id}`, {
            method: 'PATCH',
            body: { ...body, version },
          })
        : await api<{ event: DetailedEvent }>('/events', { method: 'POST', body })
      onSaved(r.event)
    } catch (e) {
      fail(e)
    }
  }

  const remove = async () => {
    if (!event) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      fail(new ApiError(0, ''))
      return
    }
    setStatus({ kind: 'saving' })
    try {
      await api(`/events/${event.id}?version=${version}`, { method: 'DELETE' })
      onDeleted()
    } catch (e) {
      fail(e)
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <h2 className="text-xl text-schedule-strong">{event ? '予定を変える' : '予定を追加'}</h2>

      <label className="flex flex-col gap-1">
        <span className="font-bold">件名</span>
        <input
          className={field}
          value={draft.title}
          maxLength={100}
          onChange={(e) => set('title', e.target.value)}
        />
      </label>

      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="size-5"
          checked={draft.allDay}
          onChange={(e) => set('allDay', e.target.checked)}
        />
        <span>終日</span>
      </label>

      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-1 font-bold">始まり</legend>
        <input
          type="date"
          aria-label="始まりの日"
          className={field}
          value={draft.startDate}
          onChange={(e) => {
            const v = e.target.value
            // 始まりの日を動かしたら、終わりの日も同じだけ動かす（前の日に取り残さない）
            setDraft((d) => {
              const before = parseDate(d.startDate)
              const after = parseDate(v)
              const end = parseDate(d.endDate)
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
            className={field}
            value={draft.startTime}
            onChange={(e) => set('startTime', e.target.value)}
          />
        )}
      </fieldset>

      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-1 font-bold">終わり</legend>
        <input
          type="date"
          aria-label="終わりの日"
          className={field}
          value={draft.endDate}
          onChange={(e) => set('endDate', e.target.value)}
        />
        {!draft.allDay && (
          <input
            type="time"
            aria-label="終わりの時刻"
            className={field}
            value={draft.endTime}
            onChange={(e) => set('endTime', e.target.value)}
          />
        )}
      </fieldset>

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

      {members.length > 0 && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 font-bold">だれの予定か</legend>
          <div className="flex flex-wrap gap-2">
            {members.map((m) => {
              const on = draft.memberIds.includes(m.id)
              return (
                <label
                  key={m.id}
                  className={`flex min-h-11 items-center gap-2 rounded-full border px-3 ${
                    on ? 'border-transparent text-white' : 'border-ink/20'
                  }`}
                  style={on ? { backgroundColor: m.color } : undefined}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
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
                  {m.displayName}
                </label>
              )
            })}
          </div>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-bold">共有の範囲</legend>
        {(['full', 'busy', 'private'] as const).map((v) => (
          <label key={v} className="flex min-h-11 items-start gap-2 py-1">
            <input
              type="radio"
              name={`${id}-visibility`}
              className="mt-1 size-5"
              checked={draft.visibility === v}
              onChange={() => set('visibility', v)}
            />
            <span>
              <span className="font-bold">{VISIBILITY_LABELS[v].label}</span>
              <span className="block text-ink/70 text-sm">{VISIBILITY_LABELS[v].note}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {status.kind === 'error' && (
        <p role="alert" className="rounded-xl bg-todo/10 p-3">
          {status.message}
        </p>
      )}
      {status.kind === 'conflict' && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl bg-kondate/10 p-3">
          <p className="font-bold">ほかの端末で先に変わりました。上書きしていません。</p>
          {status.latest && (
            <>
              <p className="text-sm">
                今の内容：{status.latest.title}（{dateInput(status.latest.startAt)}{' '}
                {timeLabel(status.latest, ymdOf(status.latest.startAt))}）
              </p>
              <button
                type="button"
                className="min-h-11 self-start rounded-xl border border-ink/20 bg-white px-4 font-bold"
                onClick={() => {
                  const latest = status.latest as DetailedEvent
                  setDraft(draftOf(latest, day))
                  setVersion(latest.version)
                  setStatus({ kind: 'idle' })
                }}
              >
                最新の内容で編集し直す
              </button>
            </>
          )}
        </div>
      )}

      <button
        type="submit"
        disabled={status.kind === 'saving' || status.kind === 'conflict'}
        className="min-h-12 rounded-xl bg-schedule-strong font-bold text-white disabled:opacity-50"
      >
        {status.kind === 'saving' ? '保存しています…' : '保存する'}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="min-h-11 rounded-xl border border-ink/20 font-bold"
      >
        やめる
      </button>

      {event &&
        (confirmDelete ? (
          <div className="flex flex-col gap-2 rounded-xl border border-todo/40 p-3">
            <p>この予定を消しますか？</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void remove()}
                disabled={status.kind === 'saving'}
                className="min-h-11 rounded-xl bg-todo-strong px-4 font-bold text-white"
              >
                消す
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-11 rounded-xl border border-ink/20 px-4"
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
            この予定を消す
          </button>
        ))}
    </form>
  )
}
