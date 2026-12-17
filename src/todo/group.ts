import { DAY, hhmm, startOfDay, ymdOf } from '@/schedule/date'
import type { Todo } from './types'

/*
 * Todo の一覧の振り分け（日本時間）。完了した物（今の回）は最後にまとめる。
 * 並びは、緊急・高を先に、同じなら期限の早い順。
 */
export type Groups = {
  overdue: Todo[]
  today: Todo[]
  later: Todo[]
  repeating: Todo[]
  noDue: Todo[]
  done: Todo[]
}

export const GROUP_LABELS: Record<keyof Groups, string> = {
  overdue: '期限切れ',
  today: '今日まで',
  later: 'これから',
  repeating: 'くりかえし',
  noDue: '期限なし',
  done: '完了',
}

/** 期限の時刻を省いた日付だけのときの時刻（その日の 23:59） */
export const END_OF_DAY = 23 * 3600 + 59 * 60

export function groupTodos(todos: Todo[], now: number): Groups {
  const endToday = startOfDay(ymdOf(now)) + DAY
  const g: Groups = { overdue: [], today: [], later: [], repeating: [], noDue: [], done: [] }
  for (const t of todos) {
    if (t.done) g.done.push(t)
    else if (t.dueAt !== null && t.dueAt < now) g.overdue.push(t)
    else if (t.dueAt !== null && t.dueAt < endToday) g.today.push(t)
    else if (t.dueAt !== null) g.later.push(t)
    else if (t.repeat) g.repeating.push(t)
    else g.noDue.push(t)
  }
  const order = (a: Todo, b: Todo) =>
    b.priority - a.priority || (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity)
  for (const k of Object.keys(g) as (keyof Groups)[]) g[k].sort(order)
  return g
}

/** 期限の短い文（12/17 まで・12/17 15:00 まで） */
export function dueLabel(dueAt: number): string {
  const d = ymdOf(dueAt)
  const timeOfDay = dueAt - startOfDay(d)
  return timeOfDay === END_OF_DAY ? `${d.m}/${d.d} まで` : `${d.m}/${d.d} ${hhmm(dueAt)} まで`
}
