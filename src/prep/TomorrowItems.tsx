import { Plus, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { inFamilyOrder } from '@/family/memberOrder'
import { ApiError, api } from '@/lib/api'
import { hhmm } from '@/schedule/date'
import type { EventView, Member } from '@/schedule/types'
import { Button, Card, Note, Section } from '@/ui/ui'
import { type PrepScope, type PrepTarget, prepHeaders } from './formPrep'
import { type DayForecast, needsUmbrella } from './weather'

type Suggestion = {
  memberId: string | null
  kind: 'item' | 'submit' | 'lunch'
  title: string
}
type Item = Suggestion & { id: string; checked: boolean }
type Target = PrepTarget & { groupId: string; title: string; allDay: boolean; ambiguous: boolean }
type EventItem = Item & PrepTarget & { groupId: string; eventTitle: string; allDay: boolean }
type List = { items: EventItem[]; events: Target[]; hasLegacy: boolean }
type LegacyPage = { items: (Item & { date: string })[]; more: boolean }
type Packing = ReturnType<typeof useTomorrowItems>

const KIND_LABEL = { item: '持ち物', submit: '提出物', lunch: 'お弁当' } as const
const field = 'min-h-11 min-w-0 rounded-xl border border-input bg-card px-3'
const path = '/prep/event-items'

// PrepContent のキーが本人・所属・役割・日付ごとに変わる。古い画面の応答は引き継がない。
export function useTomorrowItems(scope: PrepScope, date: string, refreshEvents: () => void) {
  const [headers] = useState(() => prepHeaders(scope))
  const [data, setData] = useState<List | null>(null)
  const [denied, setDenied] = useState(false)
  const [failed, setFailed] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)
  const read = useCallback(() => api<List>(`${path}?date=${date}`, { headers }), [headers, date])

  const readFailure = useCallback((e: unknown) => {
    // 旧品の取得中に所属の変更・通信断が分かった場合も、遅れて届く保存結果を表示しない。
    generation.current++
    setBusy(false)
    setData(null)
    if (e instanceof ApiError && [401, 403].includes(e.status)) setDenied(true)
    else setFailed(true)
  }, [])
  useEffect(() => {
    if (denied) scope.onMismatch?.()
  }, [denied, scope.onMismatch])

  const retry = useCallback(async () => {
    const current = ++generation.current
    setData(null)
    setFailed(false)
    setBusy(false)
    try {
      const list = await read()
      if (current === generation.current) setData(list)
    } catch (e) {
      if (current === generation.current) readFailure(e)
    }
  }, [read, readFailure])
  useEffect(() => {
    void retry()
    return () => {
      generation.current++
    }
  }, [retry])

  async function run(save: () => Promise<List | undefined>) {
    if (!data || busy || denied) return
    const current = ++generation.current
    setBusy(true)
    setMessage('')
    try {
      const saved = await save()
      if (current !== generation.current) return
      const list = saved ?? (await read())
      if (current !== generation.current) return
      setData(list)
      return true
    } catch (e) {
      if (current !== generation.current) return
      if (e instanceof ApiError && [400, 404, 409].includes(e.status)) {
        setMessage('保存できませんでした。最新の予定と持ち物を確認してください。')
        refreshEvents()
        void retry()
      } else {
        readFailure(e)
      }
    } finally {
      if (current === generation.current) setBusy(false)
    }
  }
  function add(event: Target, item: Suggestion) {
    if (event.ambiguous || !event.token) return
    const { eventId, startAt, token } = event
    return run(() =>
      api<List>(path, {
        headers,
        method: 'POST',
        body: { date, ...item, target: { eventId, startAt, token } },
      }),
    )
  }
  function update(item: EventItem, method: 'PATCH' | 'DELETE') {
    const body =
      method === 'PATCH' ? { checked: !item.checked, token: item.token } : { token: item.token }
    return run(async () => {
      await api(`${path}/${item.id}`, { headers, method, body })
      return undefined
    })
  }
  return { data, denied, failed, message, busy, add, update, retry, headers, readFailure }
}

function suggestionsFor(
  target: Target,
  events: EventView[],
  items: Item[],
  members: Member[],
  forecast?: DayForecast,
) {
  const suggestions: Suggestion[] = []
  if (forecast && needsUmbrella(forecast)) {
    suggestions.push({ kind: 'item', title: '折りたたみ傘', memberId: null })
  }
  // 本人だけに見える予定や別の回の参加者から提案しない。
  const event = events.find((e) => e.id === target.eventId && e.startAt === target.startAt)
  if (
    event?.visibility === 'full' &&
    event.title === target.title &&
    event.title.includes('遠足') &&
    !/中止|延期|予備日|弁当は?(不要|なし)/.test(event.title)
  ) {
    const ids = event.memberIds.length
      ? inFamilyOrder(members, event.memberIds).map((m) => m.id)
      : [null]
    for (const memberId of ids) suggestions.push({ kind: 'lunch', title: 'お弁当', memberId })
  }
  return suggestions.filter(
    (s) =>
      !items.some((i) => i.memberId === s.memberId && i.kind !== 'submit' && i.title === s.title),
  )
}

export function TomorrowItems({
  date,
  packing,
  events,
  members,
  forecast,
  canEdit,
  onNavigate,
}: {
  date: string
  packing: Packing
  events: EventView[]
  members: Member[]
  forecast?: DayForecast
  canEdit: boolean
  onNavigate?: (path: string) => void
}) {
  const { data, failed, message, busy, retry, update } = packing
  const [selected, setSelected] = useState<Pick<Target, 'groupId' | 'token'>>()
  const list = data?.items ?? []
  const done = list.filter((i) => i.checked).length
  const groups = new Map<string, EventItem[]>()
  for (const item of list) {
    const group = groups.get(item.groupId) ?? []
    group.push(item)
    groups.set(item.groupId, group)
  }
  function eventLabel(event: Target) {
    const label = `${event.allDay ? '終日' : hhmm(event.startAt)}　${event.title}`
    const same = data?.events.filter(
      (e) => e.startAt === event.startAt && e.allDay === event.allDay && e.title === event.title,
    )
    if (!same || same.length < 2) return label
    // 同名・同時刻の予定には上の予定欄で見える参加者と順番を添える。
    const detail = events.find((e) => e.id === event.eventId && e.startAt === event.startAt)
    const names =
      detail?.visibility === 'full' && detail.title === event.title
        ? inFamilyOrder(members, detail.memberIds)
            .map((m) => m.displayName)
            .join('・')
        : ''
    return `${label}（${same.indexOf(event) + 1}${names && `・${names}`}）`
  }
  const choices = data?.events.filter((event) => !event.ambiguous && event.token) ?? []
  // 予定の版が変わった場合は、持ち物を足す前に選び直してもらう。
  const target = choices.find((e) => e.groupId === selected?.groupId && e.token === selected.token)
  const targetItems = target ? (groups.get(target.groupId) ?? []) : []
  return (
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
      {failed ? (
        <>
          <p role="alert">持ち物を確認できませんでした。</p>
          <Button variant="soft" onClick={retry}>
            もう一度読み込む
          </Button>
        </>
      ) : (
        !data && <Note>持ち物を読み込んでいます…</Note>
      )}
      {data && list.length === 0 && <Note>明日の持ち物はまだありません。</Note>}
      {data?.events.map((event) => {
        const items = groups.get(event.groupId) ?? []
        if (!items.length && !(event.ambiguous && canEdit)) return null
        const label = eventLabel(event)
        return (
          <Card key={event.groupId} as="section" aria-label={label}>
            <h3 className="break-words px-4 py-3 font-bold text-(--tab-strong)">{label}</h3>
            {event.ambiguous && canEdit && (
              <Note className="px-4 pb-3">
                繰り返しの開始時刻が重なっています。予定の時刻を調整してから追加してください。
              </Note>
            )}
            {items.length > 0 && (
              <ul className="divide-y divide-border px-4">
                {items.map((i) => (
                  <li key={i.id} className="ui-row flex items-center gap-2">
                    <label className="flex min-h-[3.375rem] min-w-0 flex-1 items-center gap-3">
                      <input
                        type="checkbox"
                        className="ui-check"
                        checked={i.checked}
                        disabled={busy}
                        onChange={() => update(i, 'PATCH')}
                      />
                      <span
                        className={`min-w-0 flex-1 break-words ${i.checked ? 'text-muted-foreground line-through' : ''}`}
                      >
                        {i.title}
                        {i.kind === 'submit' && (
                          <span className="ml-1.5 rounded-full bg-(--tab-selected) px-2 py-0.5 text-(--tab-strong) text-xs">
                            {KIND_LABEL[i.kind]}
                          </span>
                        )}
                      </span>
                      {i.memberId && (
                        <span className="max-w-1/3 break-words text-muted-foreground text-sm">
                          {members.find((m) => m.id === i.memberId)?.displayName}
                        </span>
                      )}
                    </label>
                    {canEdit && (
                      <button
                        type="button"
                        className="-mr-2 grid size-11 shrink-0 place-items-center text-muted-foreground"
                        disabled={busy}
                        aria-label={`${i.title}を消す`}
                        onClick={() => update(i, 'DELETE')}
                      >
                        <X aria-hidden className="size-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )
      })}
      {canEdit && data?.events.length === 0 && (
        <>
          <Note>持ち物は明日始まる「内容まで共有」の予定に追加できます。</Note>
          {onNavigate && (
            <Button variant="soft" onClick={() => onNavigate(`/schedule?d=${date}&new=1`)}>
              <Plus aria-hidden className="size-4" />
              明日の予定を追加
            </Button>
          )}
        </>
      )}
      {canEdit && choices.length > 0 && (
        <label className="flex min-w-0 flex-col gap-1 font-bold">
          追加する予定
          <select
            className={field}
            disabled={busy}
            value={target?.groupId ?? ''}
            onChange={(e) => {
              const next = choices.find((choice) => choice.groupId === e.target.value)
              setSelected(next && { groupId: next.groupId, token: next.token })
            }}
          >
            <option value="">予定を選んでください</option>
            {choices.map((event) => (
              <option key={event.groupId} value={event.groupId}>
                {eventLabel(event)}
              </option>
            ))}
          </select>
        </label>
      )}
      {canEdit &&
        target &&
        (targetItems.length >= 50 ? (
          <Note>この予定には持ち物が50件あります。追加するには先に不要な品を消してください。</Note>
        ) : (
          <AddItems
            key={target.groupId}
            packing={packing}
            target={target}
            members={members}
            suggestions={suggestionsFor(target, events, targetItems, members, forecast)}
          />
        ))}
      {message && (
        <p role="alert" className="text-sm">
          {message}
        </p>
      )}
    </Section>
  )
}

function AddItems({
  packing: { add, busy },
  target,
  members,
  suggestions,
}: {
  packing: Packing
  target: Target
  members: Member[]
  suggestions: Suggestion[]
}) {
  const [kind, setKind] = useState<Item['kind']>('item')
  const [title, setTitle] = useState('')
  const [memberId, setMemberId] = useState('')
  const itemTitle = kind === 'lunch' ? KIND_LABEL.lunch : title.trim()
  return (
    <>
      {suggestions.length > 0 && (
        <Card as="section" aria-label="持ち物の提案" padded className="flex flex-col gap-3">
          <h3 className="font-bold text-(--tab-strong)">持ち物の提案</h3>
          {suggestions.map((s) => {
            const label = `${members.find((m) => m.id === s.memberId)?.displayName ?? '家族'}の${s.title}`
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
                  onClick={() => add(target, s)}
                >
                  <Plus aria-hidden className="size-4" />
                  足す
                </Button>
              </div>
            )
          })}
        </Card>
      )}
      <form
        className="flex flex-wrap items-end gap-2 rounded-2xl bg-card/60 p-3"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!itemTitle) return
          const saved = await add(target, { kind, title: itemTitle, memberId: memberId || null })
          if (saved) setTitle('')
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="text-sm">種類</span>
          <select
            className={field}
            disabled={busy}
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
              disabled={busy}
              value={title}
              maxLength={60}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        )}
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm">だれの</span>
          <select
            className={field}
            disabled={busy}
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
        <Button type="submit" variant="soft" disabled={busy || !itemTitle}>
          足す
        </Button>
      </form>
    </>
  )
}

export function LegacyItems({
  packing: { headers, readFailure },
  members,
}: {
  packing: Packing
  members: Member[]
}) {
  const [offset, setOffset] = useState<number | null>(null)
  const [page, setPage] = useState<LegacyPage | null>(null)
  useEffect(() => {
    if (offset === null) return
    let live = true
    api<LegacyPage>(`/prep/legacy-items?offset=${offset}`, { headers })
      .then((data) => live && setPage(data))
      .catch((e) => live && readFailure(e))
    return () => {
      live = false
    }
  }, [headers, offset, readFailure])

  function show(value: number | null) {
    setPage(null)
    setOffset(value)
  }
  return (
    <Card as="section" aria-label="以前の登録内容" padded className="flex flex-col gap-2">
      <h2 className="font-bold">以前の登録内容</h2>
      <Note>以前の持ち物は閲覧専用です。必要なものは該当する予定に入れ直してください。</Note>
      <Button
        variant="plain"
        aria-expanded={offset !== null}
        onClick={() => show(offset === null ? 0 : null)}
      >
        {offset === null ? '以前の持ち物を見る' : '以前の持ち物を閉じる'}
      </Button>
      {offset !== null &&
        (!page ? (
          <Note>読み込んでいます…</Note>
        ) : (
          <>
            <ul className="divide-y divide-border">
              {page.items.map((item) => (
                <li key={item.id} className="break-words py-2">
                  <Note>
                    {item.date}　{KIND_LABEL[item.kind]}　
                    {item.memberId
                      ? members.find((m) => m.id === item.memberId)?.displayName
                      : '家族'}
                  </Note>
                  {item.title}（{item.checked ? '準備済み' : '未チェック'}）
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {offset > 0 && (
                <Button variant="plain" onClick={() => show(offset - 50)}>
                  新しい50件
                </Button>
              )}
              {page.more && (
                <Button variant="plain" onClick={() => show(offset + 50)}>
                  古い50件
                </Button>
              )}
            </div>
          </>
        ))}
    </Card>
  )
}
