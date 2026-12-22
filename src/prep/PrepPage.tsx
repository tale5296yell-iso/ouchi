import { TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useId, useState } from 'react'

import { inFamilyOrder } from '@/family/memberOrder'
import type { GarbageData } from '@/garbage/types'
import { iconOf, iconSrc, sceneOf } from '@/home/weatherScene'
import type { HomeData } from '@/kondate/api/schema'
import { hasAllergy } from '@/kondate/lib/allergen'
import { api } from '@/lib/api'
import { carTimeLabel, DAY, dayLabel, startOfDay, timeLabel, ymdOf } from '@/schedule/date'
import { type CarView, type EventView, isDetailed, type Member } from '@/schedule/types'
import type { Todo } from '@/todo/types'
import { Card, Note, Row, Section, SectionAction } from '@/ui/ui'
import type { PrepScope } from './formPrep'
import { usePackingScope } from './PackingScope'
import { LegacyItems, TomorrowItems, useTomorrowItems } from './TomorrowItems'
import { type DayForecast, needsUmbrella, weatherText } from './weather'

/*
 * 明日の準備（4-4。requirements.md の 4.6）。9項目を1つの画面に。
 * 上に「早く見たい4項目」（起床の目安・傘・ゴミ・車）、その下に明日の予定・学校の3項目・やること・天気。
 * 予定・車・やることは、それぞれの API が見る人に合わせて削った物だけを使う。
 * 起床の目安は本人だけ（サーバーも本人の分しか返さない）。未設定なら例の時刻を出さず、設定を促す。
 */

type Weather = { area: string | null; areaName?: string; days: DayForecast[] | null }
const field = 'min-h-11 rounded-xl border border-input bg-card px-3'
const button = 'min-h-11 rounded-xl border border-input px-4 font-bold disabled:opacity-50'

/** 明日の日本時間の日付（YYYY-MM-DD） */
export function tomorrowOf(nowSec: number): string {
  const t = ymdOf(nowSec + DAY)
  return `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`
}

function useJson<T>(path: string, reload: number) {
  const [v, setV] = useState<
    ({ path: string; reload: number } & ({ ok: true; value: T } | { ok: false })) | null
  >(null)
  useEffect(() => {
    let live = true
    api<T>(path)
      .then((value) => live && setV({ path, reload, ok: true, value }))
      .catch(() => live && setV({ path, reload, ok: false }))
    return () => {
      live = false
    }
  }, [path, reload])
  // 競合の直後に直前の予定から提案しない。
  return v?.path === path && v.reload === reload ? v : null
}

type Props = {
  canEdit: boolean
  onNavigate?: (path: string) => void
  now?: number
}

export function PrepPage(props: Props) {
  const scope = usePackingScope()
  const [offline, setOffline] = useState(() => !navigator.onLine)
  const [hidden, setHidden] = useState(document.hidden)
  const [revision, setRevision] = useState(0)
  const now = props.now ?? Math.floor(Date.now() / 1000)
  const tomorrow = startOfDay(ymdOf(now + DAY))

  // 圏外・別タブへの切替時は旧品や入力中の品名も破棄。復帰と日本時間の午前0時に取り直す。
  useEffect(() => {
    const resume = () => {
      setOffline(!navigator.onLine)
      setHidden(document.hidden)
      setRevision((n) => n + 1)
    }
    const lost = () => setOffline(true)
    const timer =
      props.now === undefined ? window.setTimeout(resume, tomorrow * 1000 - Date.now()) : undefined
    window.addEventListener('offline', lost)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('offline', lost)
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [props.now, tomorrow])

  if (!scope) return <p role="alert">ログイン状態を確認してください。</p>
  if (hidden) return null
  if (offline) return <p role="alert">通信が戻ると明日の準備を読み直します。</p>
  const key = JSON.stringify([
    scope.userId,
    scope.memberId,
    scope.familyId,
    props.canEdit,
    tomorrow,
    revision,
  ])
  return <PrepContent key={key} {...props} scope={scope} now={now} />
}

function PrepContent({
  canEdit,
  onNavigate,
  now,
  scope,
}: Props & { now: number; scope: PrepScope }) {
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
  const packing = useTomorrowItems(scope, date, again)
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

  if (packing.denied) return <p role="alert">ログイン状態を確認してください。</p>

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
                <li key={`${e.id}:${e.startAt}:${isDetailed(e) ? e.occurrenceKey : ''}`}>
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

      <TomorrowItems
        packing={packing}
        date={date}
        forecast={forecast}
        events={events?.ok ? events.value.events : []}
        members={members}
        canEdit={canEdit}
        onNavigate={onNavigate}
      />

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
      {canEdit && packing.data?.hasLegacy && <LegacyItems packing={packing} members={members} />}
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
