import { Sparkles } from 'lucide-react'

import { DAY } from '@/schedule/date'
import type { Todo } from './types'

/** ホームと同じく今日までの期限と、期限のない毎日の分。持ち越しは済ませた日まで数える。 */
export function todayProgress(todos: Todo[], start: number) {
  const target = todos.filter((t) =>
    t.dueAt === null
      ? t.repeat === 'daily'
      : t.dueAt < start + DAY && (t.dueAt >= start || !t.done || t.done.at >= start),
  )
  return { total: target.length, done: target.filter((t) => t.done).length }
}

export function TodayProgress({ todos, start }: { todos: Todo[]; start: number }) {
  const { total, done } = todayProgress(todos, start)
  if (!total) return null
  const complete = done === total
  const percent = Math.floor((100 * done) / total)
  return (
    <div className="todo-progress" role="status" data-complete={complete}>
      <div className="todo-ring">
        <svg aria-hidden viewBox="0 0 80 80">
          <circle cx="40" cy="40" r="35" stroke="currentColor" opacity=".15" />
          <circle
            cx="40"
            cy="40"
            r="35"
            stroke="currentColor"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray="100"
            strokeDashoffset={100 - (100 * done) / total}
            transform="rotate(-90 40 40)"
          />
        </svg>
        <span>
          {percent}
          <small>%</small>
        </span>
      </div>
      <div className="min-w-0">
        <h2 className="flex flex-wrap items-center gap-1 font-bold text-[1.1rem]">
          {complete ? (
            <>
              今日の分、完了！
              <Sparkles aria-hidden className="size-5" />
            </>
          ) : (
            '今日の達成率'
          )}
        </h2>
        <p className="mt-0.5 text-sm">
          {total}件中 <strong>{done}件</strong> 完了
        </p>
        <p className="mt-1 text-muted-foreground text-xs">今日が期限・持ち越し・期限なしの毎日</p>
      </div>
    </div>
  )
}
