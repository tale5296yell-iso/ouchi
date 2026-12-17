import { Plus, X } from 'lucide-react'
import { useCallback, useEffect, useId, useState } from 'react'

import type { GarbageData } from '@/garbage/types'
import { api } from '@/lib/api'
import { DAY, dayLabel, hhmm, startOfDay, timeLabel, ymdOf } from '@/schedule/date'
import { type CarView, type EventView, isDetailed, type Member } from '@/schedule/types'
import type { Todo } from '@/todo/types'
import { Button, Card, Note, Row, Section, SectionAction } from '@/ui/ui'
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
  onNavigate,
  now = Math.floor(Date.now() / 1000),
}: {
  canEdit: boolean
  onNavigate?: (path: string) => void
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

  const list = items?.ok ? items.value.items : []
  const done = list.filter((i) => i.checked).length
  const rainy = forecast ? forecast.code >= 51 && forecast.code <= 99 : false

  return (
    <div className="flex flex-col gap-5">
      <p className="-mt-3 px-0.5 text-[#54695d] text-sm">{dayLabel(day)}のための準備</p>

      <section aria-label="明日の予定" className="flex flex-col gap-2">
        {events?.ok === false && <Retry onRetry={again} />}
        {events?.ok && events.value.events.length === 0 && (
          <Card padded>
            <p className="text-ink/70">明日の予定はありません。</p>
          </Card>
        )}
        {events?.ok && events.value.events.length > 0 && (
          <Card as="ul">
            {events.value.events.map((e) => {
              const who = isDetailed(e)
                ? (e.memberIds.length ? e.memberIds : [])
                    .map((id) => nameOfMember(id))
                    .filter(Boolean)
                    .join('・') || '家族'
                : undefined
              return (
                <li key={`${e.id}:${e.startAt}`}>
                  <Row aside={who}>
                    <span className="line-clamp-2 break-words font-bold">
                      {isDetailed(e) ? e.title : '予定あり'}
                    </span>
                    <span className="text-ink/65 text-sm">{timeLabel(e, day)}</span>
                  </Row>
                </li>
              )
            })}
          </Card>
        )}
      </section>

      <section
        aria-label="早く見たい4項目"
        className="grid grid-cols-2 rounded-[1.3rem] bg-linear-125 from-[#e9e4f1] via-[#efecf3] to-[#f4f1ea] p-4 shadow-[inset_0_1px_1px_#ffffff91,0_5px_10px_#514d2307]"
      >
        <Quick title="起床の目安" className="border-[#d8d0e4] border-r pr-3 pb-3">
          {!wake ? (
            '…'
          ) : !wake.ok ? (
            '読めませんでした'
          ) : wake.value.wakeAt !== null ? (
            <span className="font-semibold text-[2.3rem] text-(--tab-strong) leading-tight tracking-tight">
              {hhmm(wake.value.wakeAt)}
            </span>
          ) : (
            <span className="font-normal text-sm">{wakeText(wake.value)}</span>
          )}
        </Quick>
        <Quick
          title={
            forecast
              ? `${weatherText(forecast.code)}${forecast.max !== null ? `　${Math.round(forecast.max)}℃` : ''}`
              : '天気'
          }
          className="relative pb-3 pl-3"
        >
          {!weather ? (
            '…'
          ) : !forecast ? (
            <span className="font-normal text-sm">
              {weather.ok && weather.value.area === null
                ? '下で地域を選ぶと出ます'
                : '天気を取得できませんでした'}
            </span>
          ) : (
            <>
              <span className="block">
                {needsUmbrella(forecast) ? '折りたたみ傘' : '傘は要らなさそう'}
              </span>
              {forecast.pop !== null && (
                <span className="block font-normal text-ink/65 text-sm">
                  降水確率 {forecast.pop}%
                </span>
              )}
              {/* 天気の絵は「くもり時々雨」の1枚だけ。予報が雨・雪のときだけ出し、合わなければ隠す（README） */}
              {rainy && (
                <img
                  src="/api/assets/art/weather.png"
                  alt=""
                  aria-hidden
                  className="ui-art absolute top-0 right-0 w-14"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none'
                  }}
                />
              )}
            </>
          )}
        </Quick>
        <Quick title="ゴミ出し" className="border-[#d8d0e4] border-t border-r pt-3 pr-3">
          {!garbage ? '…' : garbageNames.length > 0 ? garbageNames.join('、') : 'なし'}
        </Quick>
        <Quick title="車" className="border-[#d8d0e4] border-t pt-3 pl-3">
          {!cars
            ? '…'
            : carList.length === 0
              ? '予約なし'
              : carList.map((c) => (
                  <span key={c.id} className="block">
                    {hhmm(c.startAt)}–{hhmm(c.endAt)}
                    {nameOfMember(c.reservedBy) && (
                      <span className="block font-normal text-ink/65 text-sm">
                        {nameOfMember(c.reservedBy)}
                      </span>
                    )}
                  </span>
                ))}
        </Quick>
      </section>

      <Section
        id="prep-items"
        title="持ち物チェック"
        action={
          list.length > 0 && (
            <span className="font-semibold text-(--tab-strong) text-sm">
              {done} / {list.length}
            </span>
          )
        }
      >
        {list.length > 0 && (
          <div
            role="progressbar"
            aria-label="持ち物の進み具合"
            aria-valuemin={0}
            aria-valuemax={list.length}
            aria-valuenow={done}
            className="h-1.5 overflow-hidden rounded-full bg-[#e3e1da]"
          >
            <div
              className="h-full rounded-full bg-(--tab-strong) transition-[width]"
              style={{ width: `${(done / list.length) * 100}%` }}
            />
          </div>
        )}
        <SchoolItems
          date={date}
          items={items?.ok ? items.value.items : null}
          members={members}
          canEdit={canEdit}
          onChanged={again}
        />
      </Section>

      <Section
        id="prep-todos"
        title="残っているやること"
        action={
          onNavigate && (
            <SectionAction icon="more" onClick={() => onNavigate('/todo')}>
              {openTodos.length}件
            </SectionAction>
          )
        }
      >
        {todos?.ok === false && <Retry onRetry={again} />}
        {todos?.ok && openTodos.length === 0 && <Note>ありません。</Note>}
        {openTodos.length > 0 && (
          <Card as="ul">
            {openTodos.slice(0, 5).map((t) => (
              <li key={t.id}>
                <Row>{t.title}</Row>
              </li>
            ))}
          </Card>
        )}
      </Section>

      <details className="ui-card group p-4">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between font-bold">
          起床の目安と天気の設定
          <span aria-hidden className="text-ink/50 transition group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="mt-3 flex flex-col gap-4">
          {wake?.ok && <WakeCard date={date} wake={wake.value} onChanged={again} />}
          <WeatherCard
            weather={weather?.ok ? weather.value : null}
            forecast={forecast}
            canEdit={canEdit}
            onChanged={again}
          />
        </div>
      </details>
    </div>
  )
}

function wakeText(w: Wake): string {
  if (w.wakeAt !== null) return hhmm(w.wakeAt)
  if (w.stale) return '基準の予定を選び直してください'
  return '下の設定で、朝の予定と時間を決めると出ます'
}

function Quick({
  title,
  children,
  className,
}: {
  title: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={`flex min-h-20 flex-col gap-1 ${className ?? ''}`}>
      <h2 className="font-sans text-ink/70 text-sm">{title}</h2>
      <div className="break-words font-bold text-[1.05rem]">{children}</div>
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
  const [adding, setAdding] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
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
  return (
    <div className="flex flex-col gap-3">
      {items && list.length === 0 && (
        <Card padded>
          <p className="text-ink/70">学校の持ち物・提出物・お弁当は、まだありません。</p>
        </Card>
      )}
      {list.length > 0 && (
        <Card as="ul">
          {list.map((i) => (
            <li key={i.id} className="ui-row flex items-center gap-2">
              <label className="flex min-h-[3.375rem] flex-1 items-center gap-3">
                <input
                  type="checkbox"
                  className="ui-check"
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
                <span className={`min-w-0 flex-1 ${i.checked ? 'text-ink/45 line-through' : ''}`}>
                  {i.title}
                  {i.kind === 'submit' && (
                    <span className="ml-1.5 rounded-full bg-(--tab-selected) px-2 py-0.5 text-(--tab-strong) text-xs">
                      {KIND_LABEL[i.kind]}
                    </span>
                  )}
                </span>
                {nameOf(i.memberId) && (
                  <span className="shrink-0 text-ink/65 text-sm">{nameOf(i.memberId)}</span>
                )}
              </label>
              {canEdit && (
                <button
                  type="button"
                  className="-mr-2 grid size-11 shrink-0 place-items-center text-ink/40"
                  disabled={busy}
                  aria-label={`${i.title}を消す`}
                  onClick={() => run(() => api(`/prep/items/${i.id}`, { method: 'DELETE' }))}
                >
                  <X aria-hidden className="size-4" />
                </button>
              )}
            </li>
          ))}
        </Card>
      )}
      {canEdit && !adding && (
        <Button variant="soft" onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          持ち物・提出物・お弁当を足す
        </Button>
      )}
      {canEdit && adding && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-2xl bg-white/60 p-3"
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
          <Button type="submit" variant="soft" disabled={busy}>
            足す
          </Button>
        </form>
      )}
      {message && (
        <p role="alert" className="text-sm">
          {message}
        </p>
      )}
    </div>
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
    <section aria-labelledby={`${id}-weather`} className="flex flex-col gap-2">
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
    <section aria-labelledby={`${id}-wake`} className="flex flex-col gap-2">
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
