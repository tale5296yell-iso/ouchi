import { TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useFresh, useRefreshTick } from '@/home/useHomeData'
import { ApiError, api } from '@/lib/api'
import { carTimeLabel, dateInput, dayLabel, fromInputs, timeInput, ymdOf } from './date'
import type { CarConflict } from './types'

/*
 * 繰り返しの車で、ほかの予約と重なって確定していない回（本人の物だけ）。
 * 予定のタブの上に出し、回ごとに「時間を変える」「この回は車なし」で解消する（PR 2-5c）。
 * 家族の画面には出さない（確定していない枠は、家族の一覧・ホームの車の切り替えに使わない）。
 */
export function CarConflicts({ onChanged }: { onChanged?: () => void }) {
  const [list, setList] = useState<CarConflict[]>([])
  const [reload, setReload] = useState(0)

  useEffect(() => {
    void reload
    let alive = true
    api<{ conflicts: CarConflict[] }>('/car/conflicts')
      .then((r) => alive && setList(r.conflicts))
      .catch(() => alive && setList([]))
    return () => {
      alive = false
    }
  }, [reload])

  if (list.length === 0) return null
  const done = () => {
    setReload((n) => n + 1)
    onChanged?.()
  }
  return (
    <section
      aria-labelledby="car-conflicts-title"
      className="flex flex-col gap-2 rounded-2xl bg-kondate/10 p-4"
    >
      <h2 id="car-conflicts-title" className="font-bold">
        <TriangleAlert aria-hidden className="mr-1 inline size-4 align-text-bottom" />
        車の予約が重なっている回があります
      </h2>
      <p className="text-sm">家族には、まだ予約として見えていません。回ごとに決めてください。</p>
      <ul className="flex flex-col gap-2">
        {list.map((r) => (
          <li key={r.id}>
            <ConflictRow r={r} onDone={done} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function ConflictRow({ r, onDone }: { r: CarConflict; onDone: () => void }) {
  const [editing, setEditing] = useState(false)
  const acrossDays = dateInput(r.startAt) !== dateInput(r.endAt)
  const [startDate, setStartDate] = useState(dateInput(r.startAt))
  const [endDate, setEndDate] = useState(dateInput(r.endAt))
  const [start, setStart] = useState(timeInput(r.startAt))
  const [end, setEnd] = useState(timeInput(r.endAt))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const send = async (body: Record<string, unknown>) => {
    setBusy(true)
    setError('')
    try {
      await api(`/car/${r.id}/resolve`, { method: 'POST', body: { version: r.version, ...body } })
      onDone()
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? 'その時間も、ほかの予約と重なっています。'
          : e instanceof ApiError
            ? e.message
            : 'うまくいきませんでした',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-card p-3">
      <p className="break-words font-bold">{r.title}</p>
      <p className="text-sm">
        {dateInput(r.startAt) === dateInput(r.endAt - 1) && dayLabel(ymdOf(r.startAt))} 車{' '}
        {carTimeLabel(r.startAt, r.endAt)}
      </p>
      {editing && (
        <div className="flex flex-wrap gap-2">
          {acrossDays && (
            <>
              <label className="flex min-w-0 flex-[1_1_10rem] flex-col gap-1">
                <span className="text-sm">出発日</span>
                <input
                  type="date"
                  className="ui-field min-w-0"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </label>
              <label className="flex min-w-0 flex-[1_1_10rem] flex-col gap-1">
                <span className="text-sm">返却日</span>
                <input
                  type="date"
                  className="ui-field min-w-0"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </label>
            </>
          )}
          <label className="flex min-w-0 flex-[1_1_8rem] flex-col gap-1">
            <span className="text-sm">出発</span>
            <input
              type="time"
              className="min-h-11 rounded-xl border border-input px-3"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label className="flex min-w-0 flex-[1_1_8rem] flex-col gap-1">
            <span className="text-sm">返却</span>
            <input
              type="time"
              className="min-h-11 rounded-xl border border-input px-3"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-todo-strong">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {editing ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              const s = fromInputs(startDate, start)
              const e = fromInputs(endDate, end)
              if (s === null || e === null || s >= e) {
                setError('返却は出発より後にしてください')
                return
              }
              void send({ startAt: s, endAt: e })
            }}
            className="min-h-11 rounded-xl bg-schedule-strong px-4 font-bold text-on-strong"
          >
            この時間で予約する
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-11 rounded-xl border border-input px-4 font-bold"
          >
            時間を変える
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void send({ off: true })}
          className="min-h-11 rounded-xl border border-input px-4 font-bold"
        >
          この回は車なし
        </button>
      </div>
    </div>
  )
}

/** ホームの短い知らせ（件数だけ。押すと予定のタブで解消する） */
export function CarConflictNotice({ onOpen }: { onOpen: () => void }) {
  // 画面に戻ったとき・通信が戻ったとき・3分ごとに取り直す（U2-0）。取り直しに失敗しても、
  // 前に分かっていた重なりの知らせは消さない（警告なしとは扱わない）
  const { tick } = useRefreshTick('car-conflicts')
  const fresh = useFresh<{ conflicts: CarConflict[] }>('/car/conflicts', tick)
  const n =
    fresh.status === 'ok' ? fresh.value.conflicts.length : (fresh.last?.value.conflicts.length ?? 0)
  if (n === 0) return null
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-11 flex-col gap-1 rounded-2xl bg-kondate/10 p-4 text-left"
    >
      <span className="font-bold">車の予約が重なっています（{n}件）</span>
      <span className="text-sm">予定のタブで、回ごとに決めてください。</span>
    </button>
  )
}
