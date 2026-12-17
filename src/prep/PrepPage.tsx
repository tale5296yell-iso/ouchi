import { useCallback, useEffect, useId, useState } from 'react'

import type { GarbageData } from '@/garbage/types'
import { api } from '@/lib/api'
import { DAY, dayLabel, hhmm, startOfDay, timeLabel, ymdOf } from '@/schedule/date'
import { type CarView, type EventView, isDetailed, type Member } from '@/schedule/types'
import type { Todo } from '@/todo/types'
import { type DayForecast, needsUmbrella, weatherText } from './weather'

/*
 * 明日の準備（4-4。requirements.md の 4.6）。9項目を1つの画面に。
 * 上に「早く見たい4項目」（起床の目安・傘・ゴミ・車）、その下に明日の予定・学校の3項目・やること・天気。
 * 予定・車・やることは、それぞれの API が見る人に合わせて削った物だけを使う。
 * 起床の目安は本人だけ（サーバーも本人の分しか返さない）。未設定なら例の時刻を出さず、設定を促す。
 */

type Item = {
  id: string
  memberId: string | null
  kind: 'item' | 'submit' | 'lunch'
  title: string
  checked: boolean
}
type Wake = {
  settings: { travelMin: number; prepMin: number; bufferMin: number } | null
  candidates: { eventId: string; occurrenceKey: number; title: string; startAt: number }[]
  chosen: { eventId: string; occurrenceKey: number; title: string; startAt: number } | null
  stale: boolean
  wakeAt: number | null
}
type Weather = { area: string | null; areaName?: string; days: DayForecast[] | null }

const card = 'flex flex-col gap-2 ui-card p-4'
const field = 'min-h-11 rounded-xl border border-ink/20 bg-white px-3'
const button = 'min-h-11 rounded-xl border border-ink/20 px-4 font-bold disabled:opacity-50'

/** 明日の日本時間の日付（YYYY-MM-DD） */
export function tomorrowOf(nowSec: number): string {
  const t = ymdOf(nowSec + DAY)
  return `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`
}

function useJson<T>(path: string, reload: number) {
  const [v, setV] = useState<{ ok: true; value: T } | { ok: false } | null>(null)
  useEffect(() => {
    void reload
    let live = true
    api<T>(path)
      .then((value) => live && setV({ ok: true, value }))
      .catch(() => live && setV({ ok: false }))
    return () => {
      live = false
    }
  }, [path, reload])
  return v
}

export function PrepPage({
  canEdit,
  now = Math.floor(Date.now() / 1000),
}: {
  canEdit: boolean
  now?: number
}) {
  const date = tomorrowOf(now)
  const day = ymdOf(now + DAY)
  const from = startOfDay(day)
  const [reload, setReload] = useState(0)
  const again = useCallback(() => setReload((n) => n + 1), [])
  const events = useJson<{ events: EventView[] }>(`/events?from=${from}&to=${from + DAY}`, reload)
  const cars = useJson<{ reservations: CarView[] }>(`/car?from=${from}&to=${from + DAY}`, reload)
  const todos = useJson<{ todos: Todo[] }>('/todos', reload)
  const garbage = useJson<GarbageData>('/garbage?days=2', reload)
  const weather = useJson<Weather>('/weather', reload)
  const items = useJson<{ items: Item[] }>(`/prep/items?date=${date}`, reload)
  const wake = useJson<Wake>(`/prep/wake?date=${date}`, reload)
  const family = useJson<{ members: Member[] }>('/family', reload)
  const members = family?.ok ? family.value.members : []
  /** 車の予約者は家族の人の ID で来るので、名前にする（ID は出さない） */
  const nameOfMember = (id: string | null) => members.find((m) => m.id === id)?.displayName

  const forecast = weather?.ok ? weather.value.days?.find((d) => d.date === date) : undefined
  const garbageNames = garbage?.ok
    ? (garbage.value.days.find((d) => d.date === date)?.names ?? [])
    : []
  const carList = cars?.ok ? cars.value.reservations : []
  const end = from + DAY
  const openTodos = todos?.ok
    ? todos.value.todos.filter(
        (t) => !t.done && ((t.dueAt !== null && t.dueAt < end) || t.repeat === 'daily'),
      )
    : []

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl">明日の準備（{dayLabel(day)}）</h1>

      <section aria-label="早く見たい4項目" className="grid grid-cols-2 gap-2">
        <Quick title="起床の目安">
          {!wake ? '…' : !wake.ok ? '読めませんでした' : wakeText(wake.value)}
        </Quick>
        <Quick title="傘">
          {!weather
            ? '…'
            : !forecast
              ? '天気を取得できませんでした'
              : needsUmbrella(forecast)
                ? '傘を持って'
                : '要らなさそう'}
        </Quick>
        <Quick title="ゴミ">
          {!garbage ? '…' : garbageNames.length > 0 ? garbageNames.join('、') : 'なし'}
        </Quick>
        <Quick title="車">
          {!cars
            ? '…'
            : carList.length === 0
              ? '予約なし'
              : carList.map((c) => `${hhmm(c.startAt)}〜${hhmm(c.endAt)}`).join('、')}
        </Quick>
      </section>

      <section aria-labelledby="prep-events" className={card}>
        <h2 id="prep-events" className="text-lg">
          明日の予定
        </h2>
        {events?.ok === false && <Retry onRetry={again} />}
        {events?.ok && events.value.events.length === 0 && (
          <p className="text-ink/70">明日の予定はありません。</p>
        )}
        {events?.ok && events.value.events.length > 0 && (
          <ul className="flex flex-col gap-1">
            {events.value.events.map((e) => (
              <li key={`${e.id}:${e.startAt}`}>
                <span className="text-ink/70">{timeLabel(e, day)}</span>{' '}
                {isDetailed(e) ? e.title : '予定あり'}
              </li>
            ))}
          </ul>
        )}
        {carList.length > 0 && (
          <p className="text-sm">
            車の予約：
            {carList
              .map(
                (c) =>
                  `${hhmm(c.startAt)}〜${hhmm(c.endAt)}${nameOfMember(c.reservedBy) ? `（${nameOfMember(c.reservedBy)}）` : ''}`,
              )
              .join('、')}
          </p>
        )}
      </section>

      <SchoolItems
        date={date}
        items={items?.ok ? items.value.items : null}
        members={members}
        canEdit={canEdit}
        onChanged={again}
      />

      <section aria-labelledby="prep-todos" className={card}>
        <h2 id="prep-todos" className="text-lg">
          まだのやること
        </h2>
        {todos?.ok === false && <Retry onRetry={again} />}
        {todos?.ok && openTodos.length === 0 && <p className="text-ink/70">ありません。</p>}
        {openTodos.length > 0 && (
          <ul className="flex flex-col gap-1">
            {openTodos.slice(0, 10).map((t) => (
              <li key={t.id}>{t.title}</li>
            ))}
          </ul>
        )}
      </section>

      <WeatherCard
        weather={weather?.ok ? weather.value : null}
        forecast={forecast}
        canEdit={canEdit}
        onChanged={again}
      />

      {wake?.ok && <WakeCard date={date} wake={wake.value} onChanged={again} />}
    </div>
  )
}

function wakeText(w: Wake): string {
  if (w.wakeAt !== null) return hhmm(w.wakeAt)
  if (w.stale) return '基準の予定を選び直してください'
  return '下で、朝の予定と時間を設定すると出ます'
}

function Quick({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-20 flex-col gap-1 ui-card p-3">
      <h2 className="text-ink/70 text-sm">{title}</h2>
      <p className="break-words font-bold">{children}</p>
    </div>
  )
}

function Retry({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <p role="alert">読み込めませんでした。</p>
      <button type="button" className={`${button} self-start`} onClick={onRetry}>
        もう一度
      </button>
    </div>
  )
}

const KIND_LABEL = { item: '持ち物', submit: '提出物', lunch: 'お弁当' } as const

function SchoolItems({
  date,
  items,
  members,
  canEdit,
  onChanged,
}: {
  date: string
  items: Item[] | null
  members: Member[]
  canEdit: boolean
  onChanged: () => void
}) {
  const [kind, setKind] = useState<Item['kind']>('item')
  const [title, setTitle] = useState('')
  const [memberId, setMemberId] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true)
    setMessage(null)
    try {
      await f()
      onChanged()
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const nameOf = (mid: string | null) => members.find((m) => m.id === mid)?.displayName
  const list = items ?? []
  const done = list.filter((i) => i.checked).length
  return (
    <section aria-labelledby={`${id}-school`} className={card}>
      <h2 id={`${id}-school`} className="text-lg">
        学校の持ち物・提出物・お弁当
        {list.length > 0 && (
          <span className="ml-2 text-base text-ink/70">
            {done}/{list.length}
          </span>
        )}
      </h2>
      {items && list.length === 0 && <p className="text-ink/70">ありません。</p>}
      {list.length > 0 && (
        <ul className="flex flex-col">
          {list.map((i) => (
            <li key={i.id} className="flex items-center gap-2">
              <label className="flex min-h-11 flex-1 items-center gap-2">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={i.checked}
                  disabled={busy}
                  onChange={(e) =>
                    run(() =>
                      api(`/prep/items/${i.id}`, {
                        method: 'PATCH',
                        body: { checked: e.target.checked },
                      }),
                    )
                  }
                />
                <span className={i.checked ? 'text-ink/50 line-through' : ''}>
                  <span className="text-ink/70 text-sm">{KIND_LABEL[i.kind]}</span> {i.title}
                  {nameOf(i.memberId) && (
                    <span className="text-ink/70 text-sm">（{nameOf(i.memberId)}）</span>
                  )}
                </span>
              </label>
              {canEdit && (
                <button
                  type="button"
                  className="min-h-11 px-2 text-ink/70"
                  disabled={busy}
                  aria-label={`${i.title}を消す`}
                  onClick={() => run(() => api(`/prep/items/${i.id}`, { method: 'DELETE' }))}
                >
                  消す
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              await api('/prep/items', {
                method: 'POST',
                body: { date, kind, title, memberId: memberId || null },
              })
              setTitle('')
            })
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-sm">種類</span>
            <select
              className={field}
              value={kind}
              onChange={(e) => setKind(e.target.value as Item['kind'])}
            >
              <option value="item">持ち物</option>
              <option value="submit">提出物</option>
              <option value="lunch">お弁当</option>
            </select>
          </label>
          {kind !== 'lunch' && (
            <label className="flex min-w-32 flex-1 flex-col gap-1">
              <span className="text-sm">中身</span>
              <input
                className={field}
                value={title}
                maxLength={60}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-sm">だれの</span>
            <select
              className={field}
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
            >
              <option value="">家族</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={button} disabled={busy}>
            足す
          </button>
        </form>
      )}
      {message && (
        <p role="alert" className="text-sm">
          {message}
        </p>
      )}
    </section>
  )
}

function WeatherCard({
  weather,
  forecast,
  canEdit,
  onChanged,
}: {
  weather: Weather | null
  forecast: DayForecast | undefined
  canEdit: boolean
  onChanged: () => void
}) {
  const [areas, setAreas] = useState<{ code: string; name: string }[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const id = useId()
  return (
    <section aria-labelledby={`${id}-weather`} className={card}>
      <h2 id={`${id}-weather`} className="text-lg">
        天気{weather?.areaName ? `（${weather.areaName}）` : ''}
      </h2>
      {weather && weather.area === null && (
        <p className="text-ink/70">地域を選ぶと、明日の天気と傘の要否が出ます。</p>
      )}
      {weather?.area && !forecast && <p>天気を取得できませんでした</p>}
      {forecast && (
        <p>
          {weatherText(forecast.code)}
          {forecast.max !== null && forecast.min !== null && (
            <>
              {' '}
              {Math.round(forecast.max)}℃ / {Math.round(forecast.min)}℃
            </>
          )}
          {forecast.pop !== null && <> 降水確率 {forecast.pop}%</>}
        </p>
      )}
      {canEdit &&
        (areas ? (
          <label className="flex flex-col gap-1">
            <span className="text-sm">地域（都道府県庁の所在地の予報を使います）</span>
            <select
              className={field}
              value={weather?.area ?? ''}
              onChange={async (e) => {
                setMessage(null)
                try {
                  await api('/weather/area', { method: 'PUT', body: { area: e.target.value } })
                  onChanged()
                } catch (err) {
                  setMessage((err as Error).message)
                }
              }}
            >
              <option value="" disabled>
                選んでください
              </option>
              {areas.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <button
            type="button"
            className={`${button} self-start`}
            onClick={() =>
              api<{ areas: { code: string; name: string }[] }>('/weather/areas')
                .then((r) => setAreas(r.areas))
                .catch((e) => setMessage((e as Error).message))
            }
          >
            地域を選ぶ
          </button>
        ))}
      {message && <p className="text-sm">{message}</p>}
      <p className="text-ink/60 text-xs">
        天気：
        <a href="https://open-meteo.com/" className="underline" target="_blank" rel="noreferrer">
          Open-Meteo.com
        </a>
        （CC BY 4.0）
      </p>
    </section>
  )
}

function WakeCard({ date, wake, onChanged }: { date: string; wake: Wake; onChanged: () => void }) {
  const s = wake.settings
  const [travel, setTravel] = useState(String(s?.travelMin ?? ''))
  const [prepMin, setPrepMin] = useState(String(s?.prepMin ?? ''))
  const [buffer, setBuffer] = useState(String(s?.bufferMin ?? ''))
  const [message, setMessage] = useState<string | null>(null)
  const id = useId()
  const save = async (f: () => Promise<unknown>) => {
    setMessage(null)
    try {
      await f()
      onChanged()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  const chosenKey = wake.chosen ? `${wake.chosen.eventId}:${wake.chosen.occurrenceKey}` : ''
  return (
    <section aria-labelledby={`${id}-wake`} className={card}>
      <h2 id={`${id}-wake`} className="text-lg">
        起床の目安（自分だけに出ます）
      </h2>
      {wake.stale && (
        <p role="alert">選んでいた予定が無くなったか、時刻が変わりました。選び直してください。</p>
      )}
      <label className="flex flex-col gap-1">
        <span className="font-bold">基準にする朝の予定</span>
        <select
          className={field}
          value={chosenKey}
          onChange={(e) => {
            const v = e.target.value
            if (!v) {
              void save(() => api(`/prep/wake/choice?date=${date}`, { method: 'DELETE' }))
              return
            }
            const [eventId, key] = v.split(':')
            void save(() =>
              api('/prep/wake/choice', {
                method: 'PUT',
                body: { date, eventId, occurrenceKey: Number(key) },
              }),
            )
          }}
        >
          <option value="">選ばない</option>
          {wake.candidates.map((c) => (
            <option
              key={`${c.eventId}:${c.occurrenceKey}`}
              value={`${c.eventId}:${c.occurrenceKey}`}
            >
              {hhmm(c.startAt)} {c.title}
            </option>
          ))}
        </select>
      </label>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void save(() =>
            api('/prep/wake/settings', {
              method: 'PUT',
              body: {
                travelMin: Number(travel || 0),
                prepMin: Number(prepMin || 0),
                bufferMin: Number(buffer || 0),
              },
            }),
          )
        }}
      >
        {(
          [
            ['移動（分）', travel, setTravel],
            ['身支度（分）', prepMin, setPrepMin],
            ['余裕（分）', buffer, setBuffer],
          ] as const
        ).map(([label, value, set]) => (
          <label key={label} className="flex w-24 flex-col gap-1">
            <span className="text-sm">{label}</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={600}
              className={field}
              value={value}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        ))}
        <button type="submit" className={button}>
          時間を保存
        </button>
      </form>
      {message && <p className="text-sm">{message}</p>}
    </section>
  )
}
