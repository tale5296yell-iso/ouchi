import { ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '@/lib/api'
import { DAY, startOfDay, timeLabel, ymdOf } from '@/schedule/date'
import { type EventView, isDetailed, type Member } from '@/schedule/types'
import { dueLabel, groupTodos } from '@/todo/group'
import type { Todo } from '@/todo/types'

/*
 * ホームの「今日」（PR 3-4、requirements.md の 4.10・6.3・6.4）。
 * 今日の予定（だれの予定か）・今日のやること・こんだてへの入口。
 * 予定・Todo はサーバーが見る人に合わせて削った物だけ（時間帯のみは「予定あり」）。
 * 欄ごとに読み、読めなかった欄だけ「読み込めませんでした」と「もう一度」を出す。
 */

/** こんだて（別のアプリ。kondate-integration.md の段階①：リンクだけ） */
export const KONDATE_URL = 'https://kondate.kondate-home.workers.dev'
const MAX_TODOS = 5

type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'ok'; value: T }

function useLoad<T>(path: string, reload: number): Load<T> {
  const [s, setS] = useState<Load<T>>({ status: 'loading' })
  useEffect(() => {
    void reload
    let alive = true
    setS({ status: 'loading' })
    api<T>(path)
      .then((v) => alive && setS({ status: 'ok', value: v }))
      .catch(() => alive && setS({ status: 'error' }))
    return () => {
      alive = false
    }
  }, [path, reload])
  return s
}

function Failed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <p role="alert">{what}を読み込めませんでした。</p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 self-start rounded-xl border border-ink/20 px-4 font-bold"
      >
        もう一度
      </button>
    </div>
  )
}

const card = 'flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm'

export function HomeToday({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const now = Math.floor(Date.now() / 1000)
  const today = ymdOf(now)
  const from = startOfDay(today)
  const [reload, setReload] = useState(0)
  const retry = () => setReload((n) => n + 1)
  const events = useLoad<{ events: EventView[] }>(`/events?from=${from}&to=${from + DAY}`, reload)
  const todos = useLoad<{ todos: Todo[] }>('/todos', reload)
  const family = useLoad<{ members: Member[] }>('/family', reload)
  const members = family.status === 'ok' ? family.value.members : []
  const byId = (id: string | null) => members.find((m) => m.id === id)

  return (
    <>
      <section aria-labelledby="home-events" className={card}>
        <h2 id="home-events" className="text-lg">
          今日の予定
        </h2>
        {events.status === 'loading' && <p className="text-ink/70">読み込んでいます…</p>}
        {events.status === 'error' && <Failed what="今日の予定" onRetry={retry} />}
        {events.status === 'ok' && events.value.events.length === 0 && (
          <p className="text-ink/70">今日の予定はありません。</p>
        )}
        {events.status === 'ok' && events.value.events.length > 0 && (
          <ul className="flex flex-col gap-2">
            {[...events.value.events]
              .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startAt - b.startAt)
              .map((e) => {
                const who = isDetailed(e)
                  ? (e.memberIds.length ? e.memberIds : e.ownerMemberId ? [e.ownerMemberId] : [])
                      .map(byId)
                      .filter((m): m is Member => Boolean(m))
                  : []
                return (
                  <li key={`${e.id}:${e.startAt}`} className="flex items-start gap-3">
                    <span className="w-24 shrink-0 text-ink/70 text-sm">{timeLabel(e, today)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 break-words">
                        {isDetailed(e) ? e.title : '予定あり'}
                      </span>
                      {who.length > 0 && (
                        <span className="text-ink/60 text-xs">
                          {who.map((m) => m.displayName).join('・')}
                        </span>
                      )}
                    </span>
                  </li>
                )
              })}
          </ul>
        )}
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/schedule')}
            className="min-h-11 self-start text-schedule-strong underline"
          >
            予定のタブへ
          </button>
        )}
      </section>

      <section aria-labelledby="home-todos" className={card}>
        <h2 id="home-todos" className="text-lg">
          今日のやること
        </h2>
        {todos.status === 'loading' && <p className="text-ink/70">読み込んでいます…</p>}
        {todos.status === 'error' && <Failed what="やること" onRetry={retry} />}
        {todos.status === 'ok' &&
          (() => {
            const g = groupTodos(todos.value.todos, now)
            // 期限切れ・今日まで・毎日のくりかえし（今日の回が未完了）
            const list = [
              ...g.overdue,
              ...g.today,
              ...g.repeating.filter((t) => t.repeat === 'daily'),
            ]
            if (list.length === 0)
              return <p className="text-ink/70">今日のやることはありません。</p>
            return (
              <>
                <ul className="flex flex-col gap-1">
                  {list.slice(0, MAX_TODOS).map((t) => (
                    <li key={t.id} className="flex items-baseline justify-between gap-2">
                      <span className="line-clamp-2 min-w-0 break-words">
                        {t.priority === 3 && (
                          <span className="mr-1 rounded bg-todo-strong px-1.5 text-white text-xs">
                            緊急
                          </span>
                        )}
                        {t.title}
                        {t.assigneeMemberId && byId(t.assigneeMemberId) && (
                          <span className="text-ink/60 text-xs">
                            （{byId(t.assigneeMemberId)?.displayName}）
                          </span>
                        )}
                      </span>
                      <span
                        className={`shrink-0 text-xs ${
                          t.dueAt !== null && t.dueAt < now ? 'text-todo-strong' : 'text-ink/60'
                        }`}
                      >
                        {t.dueAt !== null ? dueLabel(t.dueAt) : '毎日'}
                      </span>
                    </li>
                  ))}
                </ul>
                {list.length > MAX_TODOS && (
                  <p className="text-ink/70 text-sm">ほか {list.length - MAX_TODOS} 件</p>
                )}
              </>
            )
          })()}
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/todo')}
            className="min-h-11 self-start text-todo-strong underline"
          >
            Todo のタブへ
          </button>
        )}
      </section>

      <section aria-labelledby="home-kondate" className={card}>
        <h2 id="home-kondate" className="text-lg">
          こんだて
        </h2>
        <a
          href={KONDATE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 self-start font-bold text-kondate-strong underline"
        >
          こんだてを開く
          <ExternalLink aria-hidden className="size-4" />
          <span className="sr-only">（別のアプリが開きます）</span>
        </a>
      </section>
    </>
  )
}
