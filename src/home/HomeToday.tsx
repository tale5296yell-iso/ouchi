import { useEffect, useRef, useState } from 'react'

import type { Navigate } from '@/app/usePath'
import { inFamilyOrder } from '@/family/memberOrder'

import { api } from '@/lib/api'
import { DAY, dateInput, startOfDay, timeLabel, ymdOf } from '@/schedule/date'
import { isDetailed, type Member } from '@/schedule/types'
import { useDisplay } from '@/settings/display'
import { dueLabel, groupTodos } from '@/todo/group'
import type { Todo } from '@/todo/types'
import { Card, Note, Row, Section, SectionAction } from '@/ui/ui'
import { HomeKondate } from './HomeKondate'
import type { SheetTarget } from './HomeSheets'

/*
 * ホームの「今日」（PR 3-4、requirements.md の 4.10・6.3・6.4）。
 * 今日の予定（だれの予定か）・今日のやること・こんだてへの入口。
 * 予定・Todo はサーバーが見る人に合わせて削った物だけ（時間帯のみは「予定あり」）。
 * 欄ごとに読み、読めなかった欄だけ「読み込めませんでした」と「もう一度」を出す。
 * U2-3：予定の行を押すと、この一覧の値でその回の詳細のシートを開く（取り直さない）。追加はその日の入力へ。
 * 予定とやることが読み終わったら onSettled を呼ぶ（戻ったときの位置の復元は、一覧が描けた後に行う）
 */

export { KONDATE_URL } from './HomeKondate'

import { HomeTimeline } from './HomeTimeline'
import { MemberAvatar } from './MemberAvatar'
import type { HomeFeed } from './useHomeFeed'

function MemberName({ member }: { member: Member }) {
  return (
    <span className="flex max-w-[32vw] items-center gap-1.5">
      <MemberAvatar member={member} size="small" />
      <span className="min-w-0 wrap-anywhere">{member.displayName}</span>
    </span>
  )
}

const MAX_TODOS = 5

type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'ok'; value: T }

function useLoad<T>(path: string, reload: number): Load<T> {
  const [s, setS] = useState<Load<T>>({ status: 'loading' })
  const generation = useRef(0)
  const shown = useRef<string | null>(null)
  useEffect(() => {
    void reload
    const mine = ++generation.current
    // 同じ道筋の取り直し（3分ごと・画面に戻ったとき）は、読めている中身を出したまま裏で取り直す。
    // 道筋が変わったとき（日付が変わった）は読み込み中にする
    if (shown.current !== path) setS({ status: 'loading' })
    api<T>(path)
      .then((v) => {
        if (mine !== generation.current) return
        shown.current = path
        setS({ status: 'ok', value: v })
      })
      .catch(() => {
        if (mine !== generation.current) return
        shown.current = null
        setS({ status: 'error' })
      })
  }, [path, reload])
  return s
}

// 完了の表示は「回」ごとに持つ（翌日の回に前日のチェックを引き継がない）
const doneKey = (t: Todo) => `${t.id}:${t.occurrenceKey}`

function Failed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <p role="alert">{what}を読み込めませんでした。</p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 self-start rounded-xl border border-input px-4 font-bold"
      >
        もう一度
      </button>
    </div>
  )
}

export function HomeToday({
  onNavigate,
  onOpenSheet,
  onSettled,
  feed,
}: {
  onNavigate?: Navigate
  onOpenSheet?: (t: SheetTarget) => void
  onSettled?: () => void
  feed: HomeFeed
}) {
  const { now, tick, schedule, expanded, setExpanded } = feed
  const { first, size } = useDisplay()
  const today = ymdOf(now)
  const from = startOfDay(today)
  const [reload, setReload] = useState(0)
  const retry = () => setReload((n) => n + 1)
  // 画面に戻ったとき・通信が戻ったとき・日付が変わったとき・3分ごとに取り直す（U2-0）
  const events = schedule.events.filter((e) => e.startAt < from + DAY && e.endAt > from)
  const todos = useLoad<{ todos: Todo[] }>('/todos', reload + tick)
  const family = useLoad<{ members: Member[] }>('/family', reload)
  const members = family.status === 'ok' ? family.value.members : []
  const byId = (id: string | null) => members.find((m) => m.id === id)
  const settled =
    schedule.status !== 'checking' &&
    todos.status !== 'loading' &&
    family.status !== 'loading' &&
    (first !== 'dinner' || feed.meals.status !== 'loading')
  const onSettledRef = useRef(onSettled)
  onSettledRef.current = onSettled
  useEffect(() => {
    if (settled) onSettledRef.current?.()
  }, [settled])
  const [done, setDone] = useState<Record<string, boolean>>({})
  const [todoError, setTodoError] = useState<string | null>(null)

  const complete = async (t: Todo) => {
    const k = doneKey(t)
    const next = !done[k]
    setDone((d) => ({ ...d, [k]: next }))
    setTodoError(null)
    try {
      // 保存の前に最新の回を確かめる（日付をまたいで、前日の回のキーで書き換えないため）
      const latest = await api<{ todos: Todo[] }>('/todos')
      const cur = latest.todos.find((x) => x.id === t.id)
      if (!cur || cur.occurrenceKey !== t.occurrenceKey) {
        setDone((d) => ({ ...d, [k]: !next }))
        setReload((n) => n + 1)
        setTodoError('やることが更新されていました。もう一度確かめてください。')
        return
      }
      await api(`/todos/${t.id}/${next ? 'complete' : 'undo'}`, {
        method: 'POST',
        body: { key: t.occurrenceKey },
      })
    } catch (e) {
      setDone((d) => ({ ...d, [k]: !next }))
      setTodoError((e as Error).message)
    }
  }

  const eventSection = (
    <Section
      key="schedule"
      id="home-events"
      title="今日の予定"
      action={
        onNavigate && (
          <SectionAction
            icon="add"
            onClick={() => onNavigate(`/schedule?d=${dateInput(from)}&new=1`, { fromHome: true })}
          >
            追加
          </SectionAction>
        )
      }
    >
      <HomeTimeline
        pairs={schedule.pairs}
        cars={schedule.cars}
        members={members}
        now={now}
        onOpenSheet={onOpenSheet}
      />
      {schedule.status === 'checking' && <Note>読み込んでいます…</Note>}
      {schedule.status === 'error' && <Failed what="今日の予定" onRetry={schedule.retry} />}
      {schedule.status === 'ok' && events.length === 0 && (
        <Card padded>
          <p className="text-ink/70">今日の予定はありません。</p>
        </Card>
      )}
      {schedule.status === 'ok' && events.length > 0 && (
        <Card as="ul">
          {[...events]
            .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startAt - b.startAt)
            .map((e) => {
              const who = isDetailed(e)
                ? inFamilyOrder(
                    members,
                    e.memberIds.length ? e.memberIds : e.ownerMemberId ? [e.ownerMemberId] : [],
                  )
                : []
              return (
                <li key={`${e.id}:${e.startAt}`}>
                  <Row
                    aside={
                      who.length > 0 ? (
                        <span className="flex max-w-[32vw] flex-col gap-1">
                          {who.map((m) => (
                            <MemberName key={m.id} member={m} />
                          ))}
                        </span>
                      ) : undefined
                    }
                    onClick={
                      onOpenSheet
                        ? () => onOpenSheet({ kind: 'event', event: e, members, now })
                        : undefined
                    }
                  >
                    <span className="line-clamp-2 break-words font-bold">
                      {isDetailed(e) ? e.title : '予定あり'}
                    </span>
                    <span className="text-muted-foreground text-sm">{timeLabel(e, today)}</span>
                  </Row>
                </li>
              )
            })}
        </Card>
      )}
    </Section>
  )
  const todoSection = (
    <Section
      key="todo"
      id="home-todos"
      title="やること"
      action={
        onNavigate && (
          <SectionAction icon="add" onClick={() => onNavigate('/todo')}>
            追加
          </SectionAction>
        )
      }
    >
      {todos.status === 'loading' && <Note>読み込んでいます…</Note>}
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
          // 緊急・期限切れは通常の2件とは別に残す。完了直後に隠すと取り消せなくなる。
          let normal = 0
          const visible =
            size === 'normal'
              ? list.slice(0, MAX_TODOS)
              : expanded
                ? list
                : list.filter((t) => {
                    if (t.priority === 3 || (t.dueAt !== null && t.dueAt < now)) return true
                    normal += 1
                    return normal <= 2 || done[doneKey(t)]
                  })
          const hidden = list.length - visible.length
          if (list.length === 0)
            return (
              <Card padded>
                <p className="text-ink/70">今日のやることはありません。</p>
              </Card>
            )
          return (
            <>
              <Card as="ul">
                {visible.map((t) => {
                  const checked = Boolean(done[doneKey(t)])
                  const assignee = t.assigneeMemberId ? byId(t.assigneeMemberId) : undefined
                  return (
                    <li key={t.id}>
                      <Row
                        aside={
                          <span
                            className={
                              t.dueAt !== null && t.dueAt < now ? 'text-todo-strong' : undefined
                            }
                          >
                            {assignee ? (
                              <MemberName member={assignee} />
                            ) : (
                              !t.assigneeMemberId && '家族'
                            )}
                          </span>
                        }
                      >
                        <label className="flex min-h-11 items-center gap-3">
                          <input
                            type="checkbox"
                            className="ui-check"
                            checked={checked}
                            onChange={() => void complete(t)}
                          />
                          <span
                            className={`line-clamp-2 min-w-0 break-words ${checked ? 'text-muted-foreground line-through' : ''}`}
                          >
                            {t.priority === 3 && (
                              <span className="mr-1 rounded bg-todo-strong px-1.5 text-on-strong text-xs">
                                緊急
                              </span>
                            )}
                            {t.title}
                            <span className="sr-only">
                              （{t.dueAt !== null ? dueLabel(t.dueAt) : '毎日'}）
                            </span>
                          </span>
                        </label>
                      </Row>
                    </li>
                  )
                })}
              </Card>
              {hidden > 0 &&
                (size === 'small' ? (
                  <button
                    type="button"
                    className="min-h-11 self-start px-2 font-bold text-home-strong underline underline-offset-4"
                    onClick={() => setExpanded(true)}
                  >
                    ほか {hidden} 件をすべて見る
                  </button>
                ) : (
                  <Note>ほか {hidden} 件</Note>
                ))}
            </>
          )
        })()}
      {todoError && (
        <p role="alert" className="text-sm">
          完了にできませんでした（{todoError}）
        </p>
      )}
    </Section>
  )
  const dinner = <HomeKondate key="dinner" state={feed.meals} onNavigate={onNavigate} />
  // DOMの順も画面にそろえ、時間軸は予定と一緒に動かす。
  if (first === 'dinner') return [dinner, eventSection, todoSection]
  if (first === 'todo') return [todoSection, eventSection, dinner]
  return [eventSection, todoSection, dinner]
}
