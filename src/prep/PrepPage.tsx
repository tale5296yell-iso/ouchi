import { Plus, TriangleAlert, X } from 'lucide-react'
import { useCallback, useEffect, useId, useState } from 'react'

import { inFamilyOrder } from '@/family/memberOrder'
import type { GarbageData } from '@/garbage/types'
import { iconOf, iconSrc, sceneOf } from '@/home/weatherScene'
import type { HomeData } from '@/kondate/api/schema'
import { hasAllergy } from '@/kondate/lib/allergen'
import { ApiError, api } from '@/lib/api'
import { carTimeLabel, DAY, dayLabel, startOfDay, timeLabel, ymdOf } from '@/schedule/date'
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
type Weather = { area: string | null; areaName?: string; days: DayForecast[] | null }
type Suggestion = Pick<Item, 'memberId' | 'kind' | 'title'>

function suggestItems(forecast: DayForecast | undefined, events: EventView[], items: Item[]) {
  const suggestions: Suggestion[] = []
  if (forecast && needsUmbrella(forecast)) {
    suggestions.push({ kind: 'item', title: '折りたたみ傘', memberId: null })
  }
  const lunches = new Set<string | null>()
  for (const e of events) {
    // 本人には非公開の件名も届く。家族で共有する提案には使わない。
    if (e.visibility !== 'full' || !e.title.includes('遠足')) continue
    if (/中止|延期|予備日|弁当は?(不要|なし)/.test(e.title)) continue
    for (const id of e.memberIds.length ? e.memberIds : [null]) lunches.add(id)
  }
  for (const memberId of lunches) suggestions.push({ kind: 'lunch', title: 'お弁当', memberId })
  // チェック済みや、持ち物として手入力した「お弁当」も含める。
  return suggestions.filter(
    (s) =>
      !items.some((i) => i.memberId === s.memberId && i.kind !== 'submit' && i.title === s.title),
  )
}

const field = 'min-h-11 rounded-xl border border-input bg-card px-3'
const button = 'min-h-11 rounded-xl border border-input px-4 font-bold disabled:opacity-50'

/** 明日の日本時間の日付（YYYY-MM-DD） */
export function tomorrowOf(nowSec: number): string {
  const t = ymdOf(nowSec + DAY)
  return `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`
}

function useJson<T>(path: string, reload: number) {
  const [v, setV] = useState<
    { path: string; ok: true; value: T } | { path: string; ok: false } | null
  >(null)
  useEffect(() => {
    void reload
    let live = true
    api<T>(path)
      .then((value) => live && setV({ path, ok: true, value }))
      .catch(() => live && setV({ path, ok: false }))
    return () => {
      live = false
    }
  }, [path, reload])
  // 日付が変わった直後に前日の予定や持ち物から提案しない。
  return v?.path === path ? v : null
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
  const meals = useJson<HomeData>(`/kondate/home?date=${date}`, reload)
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

  return (
    <div className="flex flex-col gap-5">
      <p className="-mt-3 px-0.5 text-muted-foreground text-sm">{dayLabel(day)}のための準備</p>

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
                ? inFamilyOrder(members, e.memberIds)
                    .map((m) => m.displayName)
                    .join('・') || '家族'
                : undefined
              return (
                <li key={`${e.id}:${e.startAt}`}>
                  <Row aside={who}>
                    <span className="line-clamp-2 break-words font-bold">
                      {isDetailed(e) ? e.title : '予定あり'}
                    </span>
                    <span className="text-muted-foreground text-sm">{timeLabel(e, day)}</span>
                  </Row>
                </li>
              )
            })}
          </Card>
        )}
      </section>

      <section
        aria-label="早く見たい4項目"
        className="grid grid-cols-2 rounded-[1.3rem] ui-feature p-4"
      >
        <Quick title="明日のごはん" className="border-life/30 border-r pr-3 pb-3">
          <MealsQuick meals={meals} onNavigate={onNavigate} />
        </Quick>
        <Quick
          title={
            forecast
              ? `${weatherText(forecast.code)}${forecast.max !== null ? `　${Math.round(forecast.max)}℃` : ''}`
              : '天気'
          }
          className="relative pr-11 pb-3 pl-3"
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
                <span className="block font-normal text-muted-foreground text-sm">
                  降水確率 {forecast.pop}%
                </span>
              )}
              {/* 天気のアイコン（予報の天気の絵。昼の絵を使う） */}
              <img
                src={iconSrc(iconOf(sceneOf(forecast.code, false)))}
                alt=""
                aria-hidden
                className="ui-art absolute -top-1 -right-1 w-12"
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
            </>
          )}
        </Quick>
        <Quick title="ゴミ出し" className="border-life/30 border-t border-r pt-3 pr-3">
          {!garbage ? '…' : garbageNames.length > 0 ? garbageNames.join('、') : 'なし'}
        </Quick>
        <Quick title="車" className="border-life/30 border-t pt-3 pl-3">
          {!cars
            ? '…'
            : !cars.ok
              ? '予約を確認できません'
              : carList.length === 0
                ? '予約なし'
                : carList.map((c) => (
                    <span key={c.id} className="block">
                      {carTimeLabel(c.startAt, c.endAt)}
                      {nameOfMember(c.reservedBy) && (
                        <span className="block font-normal text-muted-foreground text-sm">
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
            className="h-1.5 overflow-hidden rounded-full bg-ink/15"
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
          suggestions={
            canEdit && items?.ok
              ? suggestItems(forecast, events?.ok ? events.value.events : [], list)
              : []
          }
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
          天気の設定
          <span aria-hidden className="text-muted-foreground transition group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="mt-3 flex flex-col gap-4">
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

/** 明日のごはん（こんだての献立。昼・夜）。献立が無い日は献立へ誘う。アレルギーは目立たせる */
function MealsQuick({
  meals,
  onNavigate,
}: {
  meals: { ok: true; value: HomeData } | { ok: false } | null
  onNavigate?: (path: string) => void
}) {
  if (!meals) return '…'
  if (!meals.ok) return <span className="font-normal text-sm">こんだてを使い始めると出ます</span>
  const slots = meals.value.meals.filter((m) => m.dishes.length > 0)
  const allergy = meals.value.meals.some((m) => m.dishes.some((d) => hasAllergy(d.ngMatches)))
  return (
    <button
      type="button"
      onClick={() => onNavigate?.('/kondate/plan')}
      className="flex min-h-11 w-full flex-col gap-1 text-left"
    >
      {slots.length === 0 ? (
        <span className="font-normal text-sm">献立はまだです（献立へ）</span>
      ) : (
        slots.map((m) => (
          <span key={m.slot} className="block">
            <span className="mr-1 font-normal text-muted-foreground text-sm">
              {SLOT_NAMES[m.slot]}
            </span>
            {m.dishes
              .map((d) => d.recipe?.name ?? d.entry.freeText ?? '')
              .filter(Boolean)
              .join('・')}
          </span>
        ))
      )}
      {allergy && (
        <span className="flex items-center gap-1 font-bold text-destructive text-sm">
          <TriangleAlert aria-hidden className="size-4" />
          アレルギーに注意
        </span>
      )}
    </button>
  )
}

const SLOT_NAMES: Record<string, string> = { lunch: '昼', dinner: '夜' }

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
      <h2 className="font-sans text-muted-foreground text-sm">{title}</h2>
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
  suggestions,
  members,
  canEdit,
  onChanged,
}: {
  date: string
  items: Item[] | null
  suggestions: Suggestion[]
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
      if (e instanceof ApiError && e.status === 409) onChanged()
    } finally {
      setBusy(false)
    }
  }
  const nameOf = (mid: string | null) => members.find((m) => m.id === mid)?.displayName
  const list = items ?? []
  // 家族共通の提案に続けて、複数の予定から集めた提案も登録順に並べる。
  const available = [
    ...suggestions.filter((s) => s.memberId === null),
    ...members.flatMap((m) => suggestions.filter((s) => s.memberId === m.id)),
  ]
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
                <span
                  className={`min-w-0 flex-1 ${i.checked ? 'text-muted-foreground line-through' : ''}`}
                >
                  {i.title}
                  {i.kind === 'submit' && (
                    <span className="ml-1.5 rounded-full bg-(--tab-selected) px-2 py-0.5 text-(--tab-strong) text-xs">
                      {KIND_LABEL[i.kind]}
                    </span>
                  )}
                </span>
                {nameOf(i.memberId) && (
                  <span className="shrink-0 text-muted-foreground text-sm">
                    {nameOf(i.memberId)}
                  </span>
                )}
              </label>
              {canEdit && (
                <button
                  type="button"
                  className="-mr-2 grid size-11 shrink-0 place-items-center text-muted-foreground"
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
      {canEdit && available.length > 0 && (
        <Card as="section" aria-label="持ち物の提案" padded className="flex flex-col gap-3">
          <h3 className="font-bold text-(--tab-strong)">持ち物の提案</h3>
          {available.map((s) => {
            const label = `${nameOf(s.memberId) ?? '家族'}の${s.title}`
            return (
              <div key={`${s.kind}:${s.memberId}`} className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 grow basis-40 break-words">
                  <p className="font-semibold">{label}</p>
                  <Note>{s.kind === 'lunch' ? '遠足に必要ですか？' : '雨や雪に備えて'}</Note>
                </div>
                <Button
                  variant="soft"
                  className="grow self-center"
                  aria-label={`${label}を足す`}
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      api('/prep/items', { method: 'POST', body: { date, ...s, suggested: true } }),
                    )
                  }
                >
                  <Plus aria-hidden className="size-4" />
                  足す
                </Button>
              </div>
            )
          })}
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
          className="flex flex-wrap items-end gap-2 rounded-2xl bg-card/60 p-3"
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
      <p className="text-muted-foreground text-xs">
        天気：
        <a href="https://open-meteo.com/" className="underline" target="_blank" rel="noreferrer">
          Open-Meteo.com
        </a>
        （CC BY 4.0）
      </p>
    </section>
  )
}
