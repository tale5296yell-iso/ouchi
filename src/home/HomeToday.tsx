import { Clock3, LockKeyhole, Plus, Repeat2, UsersRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { Navigate } from '@/app/usePath'
import { inFamilyOrder } from '@/family/memberOrder'

import { ApiError, api } from '@/lib/api'
import { DAY, dateInput, hhmm, startOfDay, timeLabel, ymdOf } from '@/schedule/date'
import { isDetailed, type Member } from '@/schedule/types'
import { useDisplay } from '@/settings/display'
import { dueLabel, END_OF_DAY, groupTodos } from '@/todo/group'
import { REPEAT_LABELS, type Todo } from '@/todo/types'
import { Card, Note, Row, Section, SectionAction } from '@/ui/ui'
import dayEndImage from './day-end.svg'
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

type Load<T> =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ok'; value: T; revision: number }

function useLoad<T>(path: string, reload: number, viewer?: string): Load<T> {
  const [s, setS] = useState<Load<T>>({ status: 'loading' })
  const generation = useRef(0)
  useEffect(() => {
    const mine = ++generation.current
    api<T>(path, { headers: viewer ? { 'X-Todo-Viewer': viewer } : undefined })
      .then((v) => {
        if (mine !== generation.current) return
        setS({ status: 'ok', value: v, revision: reload })
      })
      .catch(() => {
        if (mine !== generation.current) return
        setS({ status: 'error' })
      })
    if (!viewer) return
    // 別タブでログインを切り替えた場合、再照合中の古い個人用Todoは見せない。
    const clear = () => {
      generation.current++
      setS({ status: 'loading' })
    }
    document.addEventListener('visibilitychange', clear)
    window.addEventListener('focus', clear)
    return () => {
      document.removeEventListener('visibilitychange', clear)
      window.removeEventListener('focus', clear)
    }
  }, [path, reload, viewer])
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

type Props = {
  onNavigate?: Navigate
  onOpenSheet?: (t: SheetTarget) => void
  onSettled?: () => void
  feed: HomeFeed
}
export function HomeToday(props: Props) {
  // 別ウィンドウでログインが切り替わった場合も、古い表示・保存中の応答を持ち越さない。
  const [session, setSession] = useState(0)
  const reset = () => setSession((n) => n + 1)
  return (
    <ViewerToday key={JSON.stringify([props.feed.viewerScope, session])} reset={reset} {...props} />
  )
}
function ViewerToday({
  onNavigate,
  onOpenSheet,
  onSettled,
  feed,
  reset,
}: Props & { reset: () => void }) {
  const { now, tick, schedule, expanded, setExpanded } = feed
  const { first, size } = useDisplay()
  const today = ymdOf(now)
  const from = startOfDay(today)
  const [reload, setReload] = useState(0)
  // 同じ本人なら、操作中の応答を捨てず再読込と照合する。
  useEffect(() => {
    const focus = () => setReload((n) => n + 1)
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [])
  const retry = () => setReload((n) => n + 1)
  // 画面に戻ったとき・通信が戻ったとき・日付が変わったとき・3分ごとに取り直す（U2-0）
  const events = schedule.events.filter((e) => e.startAt < from + DAY && e.endAt > from)
  // 横線にならない予定や車だけの予約も含め、明日から始まるものは除く。
  const dayFinished =
    schedule.status === 'ok' &&
    now >= from + 18 * 3600 &&
    events.length > 0 &&
    events.every((event) => event.endAt <= now) &&
    !schedule.cars.some((car) => car.startAt < from + DAY && car.endAt > now)
  const revision = reload + tick
  const lastRequest = useRef(revision)
  useEffect(() => {
    lastRequest.current = revision
  }, [revision])
  const todos = useLoad<{ todos: Todo[] }>('/todos', revision, feed.viewerScope)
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
  // 保存後に始めた再取得からは、別の端末で取り消した結果も含めて一覧を優先する。
  const [done, setDone] = useState<Record<string, number | undefined>>({})
  const [pending, setPending] = useState<Record<string, boolean | undefined>>({})
  const saved = (t: Todo) => {
    const confirmedAt = done[doneKey(t)]
    return todos.status === 'ok' && confirmedAt !== undefined && confirmedAt >= todos.revision
  }
  const [todoError, setTodoError] = useState<string | null>(null)

  const complete = async (t: Todo) => {
    const k = doneKey(t)
    if (pending[k] !== undefined) return
    const wasDone = saved(t)
    const next = !wasDone
    setPending((p) => ({ ...p, [k]: next }))
    setTodoError(null)
    try {
      // 保存の前に最新の回を確かめる（日付をまたいで、前日の回のキーで書き換えないため）
      const headers = { 'X-Todo-Viewer': feed.viewerScope }
      const latest = await api<{ todos: Todo[] }>('/todos', { headers })
      const cur = latest.todos.find((x) => x.id === t.id)
      if (!cur || cur.occurrenceKey !== t.occurrenceKey || Boolean(cur.done) !== wasDone) {
        setReload((n) => n + 1)
        setTodoError('やることが更新されていました。もう一度確かめてください。')
        return
      }
      await api(`/todos/${t.id}/${next ? 'complete' : 'undo'}`, {
        method: 'POST',
        headers,
        body: { key: t.occurrenceKey },
      })
      const confirmedAt = lastRequest.current
      setDone((d) => ({ ...d, [k]: next ? confirmedAt : undefined }))
      // 取消前に読み直した一覧では完了行が隠れるので、重なったときだけ取り直す。
      if (!next && todos.status === 'ok' && confirmedAt !== todos.revision) retry()
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        reset()
        feed.onMismatch()
        return
      }
      setTodoError((e as Error).message)
    } finally {
      setPending((p) => ({ ...p, [k]: undefined }))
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
      {dayFinished ? (
        <div className="home-day-end" role="status">
          <div>
            <strong>
              今日も
              <wbr />
              おつかれさまでした
            </strong>
            <span>
              予定はすべて
              <wbr />
              終了しました
            </span>
          </div>
          <img src={dayEndImage} width="132" height="78" alt="" />
        </div>
      ) : (
        <HomeTimeline
          pairs={schedule.pairs}
          cars={schedule.cars}
          members={members}
          now={now}
          onOpenSheet={onOpenSheet}
        />
      )}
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
  // 省略した行も含め、今日の一覧に載る物だけを数える。
  const groups = todos.status === 'ok' ? groupTodos(todos.value.todos, now) : null
  const list = groups
    ? [...groups.overdue, ...groups.today, ...groups.repeating, ...groups.later, ...groups.noDue]
    : []
  const isRequest = (t: Todo) =>
    t.kind === 'assigned' && !t.mine && !!feed.viewerId && t.assigneeMemberId === feed.viewerId
  const saving = list.some((t) => pending[doneKey(t)] !== undefined)
  const left = list.filter((t) => !saved(t)).length
  const todoSection = (
    <Section
      key="todo"
      id="home-todos"
      title="やること"
      action={
        <>
          {list.length > 0 && (
            <span className="home-todo-left" data-done={!saving && left === 0} aria-live="polite">
              {saving ? '保存中…' : left ? `あと${left}件` : 'すべて完了'}
            </span>
          )}
          {onNavigate && (
            <button
              type="button"
              className="home-todo-add"
              onClick={() => onNavigate('/todo?new=1', { fromHome: true })}
            >
              <span>
                <Plus aria-hidden size={16} strokeWidth={2.5} />
                追加
              </span>
            </button>
          )}
        </>
      }
    >
      {todos.status === 'loading' && <Note>読み込んでいます…</Note>}
      {todos.status === 'error' && <Failed what="やること" onRetry={retry} />}
      {todos.status === 'ok' &&
        (() => {
          // 自分への依頼は枠外でも残す。完了直後は取り消せるよう同じ場所に残す。
          let normal = 0
          const collapsed = list.filter((t, index) => {
            const pinned = isRequest(t) || saved(t) || pending[doneKey(t)] !== undefined
            if (size === 'normal') return index < MAX_TODOS || pinned
            if (t.priority === 3 || (t.dueAt !== null && t.dueAt < now) || isRequest(t)) return true
            normal++
            return normal <= 2 || pinned
          })
          const visible = expanded ? list : collapsed
          const hidden = list.length - collapsed.length
          if (list.length === 0)
            return (
              <Card padded>
                <p className="text-ink/70">未完了のやることはありません。</p>
              </Card>
            )
          return (
            <>
              <Card as="ul" className="home-todo-list">
                {visible.map((t) => {
                  const requested = pending[doneKey(t)]
                  const checked = requested ?? saved(t)
                  const assignee = t.assigneeMemberId ? byId(t.assigneeMemberId) : undefined
                  const request = isRequest(t) && !checked
                  const owner = request ? byId(t.ownerMemberId) : undefined
                  const personal = t.kind === 'personal'
                  const overdue = t.dueAt !== null && t.dueAt < now
                  const When = t.repeat ? Repeat2 : Clock3
                  const when =
                    t.dueAt === null
                      ? t.repeat
                        ? REPEAT_LABELS[t.repeat]
                        : '期限なし'
                      : t.dueAt < from || t.dueAt >= from + DAY
                        ? dueLabel(t.dueAt)
                        : t.dueAt - from === END_OF_DAY
                          ? '今日まで'
                          : `${hhmm(t.dueAt)} まで`
                  return (
                    <li key={t.id} data-request={request}>
                      <label className="home-task" data-complete={checked}>
                        <input
                          type="checkbox"
                          className="ui-check"
                          checked={checked}
                          aria-disabled={requested !== undefined}
                          onChange={() => void complete(t)}
                        />
                        <span className="home-task-copy">
                          {request && (
                            <span className="home-request">
                              {owner && <MemberAvatar member={owner} size="small" />}
                              <span>{owner?.displayName ?? '家族'}からのお願い</span>
                            </span>
                          )}
                          <span className="home-task-title">
                            {t.priority === 3 && (
                              <span className="mr-1 rounded bg-todo-strong px-1.5 text-on-strong text-xs">
                                緊急
                              </span>
                            )}
                            {t.title}
                          </span>
                          <span className="home-task-time" data-late={overdue && !checked}>
                            <When aria-hidden size={14} />
                            {overdue && !checked && '期限切れ・'}
                            {when}
                          </span>
                        </span>
                        <span className="home-task-who" data-member={!!assignee}>
                          {assignee ? (
                            <>
                              <MemberAvatar member={assignee} size="medium" />
                              <span>
                                {assignee.id === feed.viewerId ? '自分' : assignee.displayName}
                              </span>
                            </>
                          ) : personal ? (
                            <>
                              <LockKeyhole aria-hidden size={15} />
                              自分だけ
                            </>
                          ) : t.assigneeMemberId ? (
                            '担当あり'
                          ) : (
                            <>
                              <UsersRound aria-hidden size={16} />
                              家族
                            </>
                          )}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </Card>
              {hidden > 0 ? (
                <button
                  type="button"
                  aria-expanded={expanded}
                  className="min-h-11 self-center px-2 font-bold text-home-strong"
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? '折りたたむ' : `ほか ${hidden} 件をすべて見る`}
                </button>
              ) : null}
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
