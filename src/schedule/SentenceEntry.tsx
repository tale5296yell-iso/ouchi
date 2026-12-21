import { ArrowRight, CalendarDays, CarFront, Pencil, ShieldCheck, Sparkles, X } from 'lucide-react'
import { type Ref, useState } from 'react'
import { DAY, dateInput, dayLabel, fromInputs, hhmm, startOfDay, ymdOf } from './date'
import { parseSentence, type QuickDraft } from './quickEntry'

type Range = { startAt: number; endAt: number }
type Props = {
  heading: Ref<HTMLHeadingElement>
  selected?: string
  changed: boolean
  carRange: (q: QuickDraft) => Range | null
  onApply: (q: QuickDraft) => void
  onBack: () => void
}
const examples = [
  ['買い物', '14-16時、買い物、車あり'],
  ['美容院', '美容院 土曜10時 車使う'],
  ['旅行', '明後日から3日間 旅行 車'],
  ['歯医者', '明日15時から歯医者'],
]
const todayJst = () => dateInput(Math.floor(Date.now() / 1000))
function carClock(t: number, first: number, allDay: boolean, until = false) {
  // 終日の返却は確認画面と同じく、最後に使う日の24時と表示する。
  const midnight = allDay && until
  const day = ymdOf(midnight ? t - 1 : t)
  const delta = (startOfDay(day) - first) / DAY
  const prefix = allDay ? day.m + '/' + day.d + ' ' : delta < 0 ? '前日 ' : delta > 0 ? '翌日 ' : ''
  return prefix + (midnight ? '24:00' : hhmm(t))
}

function Preview({
  q,
  car,
  today,
  source,
}: {
  q: QuickDraft
  car: Range | null
  today: string
  source: string
}) {
  const first = fromInputs(q.date, '00:00')
  const last = fromInputs(q.endDate, '00:00')
  if (first === null || last === null) return null
  const days = (last - first) / DAY + 1
  const year = today.slice(0, 4)
  const label = (t: number) => {
    const d = ymdOf(t)
    return (
      <span className="inline-block">
        {d.y !== Number(year) && d.y + '年'}
        <span className="inline-block">{dayLabel(d)}</span>
      </span>
    )
  }
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="wrap-anywhere font-bold text-lg">{q.title}</p>
      <div className="flex items-start gap-2">
        <CalendarDays aria-hidden className="mt-0.5 size-5 shrink-0 text-schedule-strong" />
        <div>
          <p className="font-bold">
            {label(first)}
            {days > 1 && (
              <>
                〜<wbr />
                {label(last)}
              </>
            )}{' '}
            {q.implicitDate && (
              <span className="inline-block rounded-md bg-schedule/15 px-1.5 text-schedule-strong text-xs">
                {source}
              </span>
            )}
          </p>
          <p className="tabular-nums">
            {q.allDay ? '終日・' + days + '日間' : q.start + ' 〜 ' + q.end}
          </p>
          {q.suggestedEnd && <p className="text-sm text-ink/75">終了は仮で1時間後にしています。</p>}
          {q.date.slice(0, 4) !== year && (
            <p className="font-bold text-schedule-strong">
              今年と違う年です。年を確認してください。
            </p>
          )}
        </div>
      </div>
      <div className="flex items-start gap-2 border-t pt-2">
        <CarFront aria-hidden className="mt-0.5 size-5 shrink-0 text-home-strong" />
        {car ? (
          <div>
            <p className="font-bold text-home-strong">
              車の予約 {q.allDay ? '・' + days * 24 + '時間' : '・前後30分'}
            </p>
            <p className="tabular-nums">
              <span className="inline-block">{carClock(car.startAt, first, q.allDay)} 〜</span>
              <span className="inline-block">{carClock(car.endAt, first, q.allDay, true)}</span>
            </p>
          </div>
        ) : (
          <p>車は使わない</p>
        )}
      </div>
    </div>
  )
}

/** 原文はこの画面だけで持ち、下書きの項目だけをフォームに渡す。 */
export function SentenceEntry({ heading, selected, changed, carRange, onApply, onBack }: Props) {
  const [text, setText] = useState('')
  const [today, setToday] = useState(todayJst)
  const [confirming, setConfirming] = useState(false)
  const [newDay, setNewDay] = useState(false)
  const source = selected ? '選択日' : '今日'
  const result = parseSentence(text, today, selected)
  function update(value: string) {
    setConfirming(false)
    setText(value)
  }
  function apply() {
    const now = todayJst()
    if (now !== today) {
      setToday(now)
      setNewDay(true)
      setConfirming(false)
      return
    }
    const latest = parseSentence(text, now, selected)
    if ('error' in latest) return
    if (changed && !confirming) setConfirming(true)
    else onApply(latest)
  }
  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          ref={heading}
          tabIndex={-1}
          id="event-form-title"
          className="flex items-center gap-2 font-bold text-xl text-schedule-strong"
        >
          <Sparkles aria-hidden className="size-5" />
          文章で入力
        </h2>
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-input px-3 text-sm"
          onClick={onBack}
        >
          <Pencil aria-hidden className="size-4" />
          手入力
        </button>
      </div>
      <div className="flex flex-col gap-2">
        <div className="relative">
          <label className="flex flex-col gap-2">
            <span className="font-bold">予定をひとことで</span>
            <textarea
              rows={2}
              className="ui-field resize-y pe-11!"
              autoComplete="off"
              spellCheck={false}
              placeholder="例　14-16時、買い物、車あり"
              value={text}
              onChange={(e) => update(e.target.value)}
            />
          </label>
          {text && (
            <button
              type="button"
              className="absolute top-9 right-0 flex size-11 items-center justify-center text-ink/70"
              aria-label="文章を消す"
              onClick={() => update('')}
            >
              <X aria-hidden className="size-5" />
            </button>
          )}
        </div>
        <fieldset className="grid min-w-0 grid-cols-2 gap-1.5 @min-[16rem]:grid-cols-4">
          <legend className="sr-only">例文を入力</legend>
          {examples.map(([name, value]) => (
            <button
              type="button"
              key={name}
              className="min-h-11 rounded-full bg-schedule/10 px-1 font-bold text-schedule-strong text-sm"
              onClick={() => update(value)}
            >
              {name}
            </button>
          ))}
        </fieldset>
        {'error' in result && (
          <p className="text-sm text-ink/75">日付を省くと{source}になります。</p>
        )}
      </div>
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
          <h3 className="font-bold">予定の下書き</h3>
          <span className="inline-flex items-center gap-1 text-xs text-ink/75">
            <ShieldCheck aria-hidden className="size-4" />
            端末内で処理
          </span>
        </div>
        {newDay && (
          <p role="alert" className="mb-2 font-bold">
            日付が変わりました。もう一度確認してください。
          </p>
        )}
        <div aria-live="polite" aria-atomic="true" className="ui-card p-4">
          {'error' in result ? (
            <p className="text-sm leading-relaxed">{result.error}</p>
          ) : (
            <Preview q={result} today={today} source={source} car={carRange(result)} />
          )}
        </div>
      </div>
      {confirming && (
        <p role="alert" className="text-sm">
          入力済みの件名・日時・車の設定を置き換えますか？ ほかの項目はそのまま残ります。
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {confirming && (
          <button
            type="button"
            className="min-h-12 rounded-xl border border-input px-4"
            onClick={onBack}
          >
            やめる
          </button>
        )}
        <button
          type="button"
          disabled={'error' in result}
          onClick={apply}
          className="flex min-h-12 flex-auto items-center justify-center gap-2 rounded-xl bg-schedule-strong px-3 font-bold text-on-strong disabled:opacity-50"
        >
          {confirming ? '置き換える' : '下書きを確認'}
          <ArrowRight aria-hidden className="size-5" />
        </button>
      </div>
      <p className="text-center text-xs text-ink/75">
        次の画面で直せます。保存するまで登録されません。
      </p>
    </div>
  )
}
