import { useCallback, useEffect, useId, useState } from 'react'

import { api } from '@/lib/api'
import {
  dateLabel,
  type GarbageData,
  type GarbageRule,
  ruleLabel,
  todayYmd,
  WEEKDAYS,
} from './types'

/*
 * 暮らしのタブの「ゴミ出し」（4-2）。家族で1つの決まり（曜日・第何週）と、休み・振り替え。
 * 変えられるのは大人だけ。通知の時刻は「通知」の欄で人ごとに決める。
 */
const field = 'min-h-11 rounded-xl border border-input bg-card px-3'
const button = 'min-h-11 rounded-xl border border-input px-4 font-bold disabled:opacity-50'
const primary =
  'min-h-11 rounded-xl bg-(--tab-strong) px-4 font-bold text-on-strong disabled:opacity-50'

type Draft = { id?: string; name: string; weekdays: number[]; weeks: number[] | null }

export function GarbageSection() {
  const [data, setData] = useState<GarbageData | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [exceptionFor, setExceptionFor] = useState<GarbageRule | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await api<GarbageData>('/garbage?days=14'))
    } catch (e) {
      setMessage((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const run = async (f: () => Promise<unknown>, done?: () => void) => {
    setBusy(true)
    setMessage(null)
    try {
      await f()
      done?.()
      await load()
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <section className="flex flex-col gap-2">
        <h2 className="text-lg">ゴミ出し</h2>
        {message && <p className="text-sm">{message}</p>}
      </section>
    )
  }
  const nameOf = (id: string) => data.rules.find((r) => r.id === id)?.name ?? ''

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg">ゴミ出し</h2>
      {data.rules.length === 0 ? (
        <p className="text-sm text-ink/70">
          まだ収集日がありません。ゴミの種類と曜日を足すと、ホームと通知に出ます。
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="font-bold">{r.name}</span>
                <span className="block text-sm text-ink/70">{ruleLabel(r)}</span>
              </span>
              {data.canEdit && (
                <>
                  <button type="button" className={button} onClick={() => setDraft({ ...r })}>
                    変える
                  </button>
                  <button type="button" className={button} onClick={() => setExceptionFor(r)}>
                    休み・振替
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {data.exceptions.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="font-bold">休み・振り替え</h3>
          <ul className="flex flex-col gap-1">
            {data.exceptions.map((x) => (
              <li key={x.id} className="flex items-center gap-2 text-sm">
                <span className="flex-1">
                  {nameOf(x.ruleId)}：{dateLabel(x.date)}
                  {x.action === 'skip' ? 'は休み' : ` → ${dateLabel(x.movedTo ?? '')}`}
                </span>
                {data.canEdit && (
                  <button
                    type="button"
                    disabled={busy}
                    className="min-h-11 px-2 text-ink/70"
                    onClick={() =>
                      run(() => api(`/garbage/exceptions/${x.id}`, { method: 'DELETE' }))
                    }
                  >
                    やめる
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.canEdit && !draft && !exceptionFor && (
        <button
          type="button"
          className={`${button} self-start`}
          onClick={() => setDraft({ name: '', weekdays: [], weeks: null })}
        >
          ゴミの種類を足す
        </button>
      )}

      {draft && (
        <RuleForm
          draft={draft}
          setDraft={setDraft}
          busy={busy}
          onSave={() =>
            run(
              () =>
                api(draft.id ? `/garbage/rules/${draft.id}` : '/garbage/rules', {
                  method: draft.id ? 'PATCH' : 'POST',
                  body: { name: draft.name, weekdays: draft.weekdays, weeks: draft.weeks },
                }),
              () => setDraft(null),
            )
          }
          onDelete={
            draft.id
              ? () =>
                  window.confirm(`「${draft.name}」を消しますか？`) &&
                  run(
                    () => api(`/garbage/rules/${draft.id}`, { method: 'DELETE' }),
                    () => setDraft(null),
                  )
              : undefined
          }
          onCancel={() => setDraft(null)}
        />
      )}

      {exceptionFor && (
        <ExceptionForm
          rule={exceptionFor}
          busy={busy}
          onSave={(body) =>
            run(
              () =>
                api('/garbage/exceptions', {
                  method: 'POST',
                  body: { ruleId: exceptionFor.id, ...body },
                }),
              () => setExceptionFor(null),
            )
          }
          onCancel={() => setExceptionFor(null)}
        />
      )}

      {message && (
        <p role="alert" className="text-sm">
          {message}
        </p>
      )}
    </section>
  )
}

function Toggle({
  on,
  label,
  onChange,
}: {
  on: boolean
  label: string
  onChange: (on: boolean) => void
}) {
  return (
    <label
      className={`flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3 ${
        on ? 'border-transparent bg-(--tab-strong) text-on-strong' : 'border-input'
      }`}
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  )
}

function RuleForm({
  draft,
  setDraft,
  busy,
  onSave,
  onDelete,
  onCancel,
}: {
  draft: Draft
  setDraft: (d: Draft) => void
  busy: boolean
  onSave: () => void
  onDelete?: () => void
  onCancel: () => void
}) {
  const id = useId()
  const toggle = (xs: number[], x: number, on: boolean) =>
    on ? [...xs, x].sort() : xs.filter((v) => v !== x)
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-ink/5 p-3">
      <label className="flex flex-col gap-1">
        <span className="font-bold">ゴミの種類</span>
        <input
          className={field}
          value={draft.name}
          maxLength={30}
          placeholder="燃えるゴミ"
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </label>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-bold">曜日</legend>
        <div className="flex flex-wrap gap-1">
          {WEEKDAYS.map((w, i) => (
            <Toggle
              key={w}
              label={w}
              on={draft.weekdays.includes(i)}
              onChange={(on) => setDraft({ ...draft, weekdays: toggle(draft.weekdays, i, on) })}
            />
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-bold">週</legend>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="radio"
            name={`${id}-weeks`}
            className="size-5"
            checked={draft.weeks === null}
            onChange={() => setDraft({ ...draft, weeks: null })}
          />
          毎週
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="radio"
            name={`${id}-weeks`}
            className="size-5"
            checked={draft.weeks !== null}
            onChange={() => setDraft({ ...draft, weeks: draft.weeks ?? [] })}
          />
          第何週かを選ぶ
        </label>
        {draft.weeks !== null && (
          <div className="flex flex-wrap gap-1">
            {[1, 2, 3, 4, 5].map((w) => (
              <Toggle
                key={w}
                label={`第${w}`}
                on={draft.weeks?.includes(w) ?? false}
                onChange={(on) => setDraft({ ...draft, weeks: toggle(draft.weeks ?? [], w, on) })}
              />
            ))}
          </div>
        )}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={busy} onClick={onSave}>
          保存する
        </button>
        <button type="button" className={button} onClick={onCancel}>
          やめる
        </button>
        {onDelete && (
          <button type="button" className={button} disabled={busy} onClick={onDelete}>
            消す
          </button>
        )}
      </div>
    </div>
  )
}

function ExceptionForm({
  rule,
  busy,
  onSave,
  onCancel,
}: {
  rule: GarbageRule
  busy: boolean
  onSave: (body: { date: string; action: 'skip' | 'move'; movedTo?: string }) => void
  onCancel: () => void
}) {
  const id = useId()
  const [date, setDate] = useState(todayYmd())
  const [action, setAction] = useState<'skip' | 'move'>('skip')
  const [movedTo, setMovedTo] = useState('')
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-ink/5 p-3">
      <p className="font-bold">{rule.name}の休み・振り替え</p>
      <label className="flex flex-col gap-1">
        <span>もとの収集日</span>
        <input
          type="date"
          className={field}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <div className="flex flex-col">
        {(
          [
            ['skip', 'この日は休み'],
            ['move', 'ほかの日に振り替え'],
          ] as const
        ).map(([v, label]) => (
          <label key={v} className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name={`${id}-action`}
              className="size-5"
              checked={action === v}
              onChange={() => setAction(v)}
            />
            {label}
          </label>
        ))}
      </div>
      {action === 'move' && (
        <label className="flex flex-col gap-1">
          <span>振り替える日</span>
          <input
            type="date"
            className={field}
            value={movedTo}
            onChange={(e) => setMovedTo(e.target.value)}
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={primary}
          disabled={busy}
          onClick={() => onSave(action === 'skip' ? { date, action } : { date, action, movedTo })}
        >
          保存する
        </button>
        <button type="button" className={button} onClick={onCancel}>
          やめる
        </button>
      </div>
    </div>
  )
}
