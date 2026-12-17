import { ReminderPicker } from '@/notify/ReminderPicker'
import type { Todo } from '@/todo/types'
import { dayLabel, timeLabel, ymdOf } from './date'
import type { DetailedEvent, Member } from './types'

/*
 * 家族の「内容まで共有」の予定の詳細（読むだけ。編集できるのは登録した本人だけ）。
 * 一覧で省いた長い件名・メモの全文を出す。サーバーが削った項目だけを使う。
 */
export function EventDetail({
  event: e,
  members,
  todos = [],
  onBack,
}: {
  event: DetailedEvent
  members: Map<string, Member>
  /** この予定に紐づくやること（見る人に見える物だけ） */
  todos?: Todo[]
  onBack: () => void
}) {
  const day = ymdOf(e.startAt)
  const owner = e.ownerMemberId ? members.get(e.ownerMemberId) : undefined
  const who = e.memberIds.map((id) => members.get(id)).filter((m): m is Member => Boolean(m))
  return (
    <section className="flex flex-col gap-4">
      <h2 className="break-words text-xl text-schedule-strong">{e.title}</h2>
      <dl className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <div>
          <dt className="text-ink/60 text-sm">日時</dt>
          <dd>
            {dayLabel(day)} {timeLabel(e, day)}
          </dd>
        </div>
        {e.location && (
          <div>
            <dt className="text-ink/60 text-sm">場所</dt>
            <dd className="break-words">{e.location}</dd>
          </div>
        )}
        {who.length > 0 && (
          <div>
            <dt className="text-ink/60 text-sm">だれの予定か</dt>
            <dd>{who.map((m) => m.displayName).join('、')}</dd>
          </div>
        )}
        {owner && (
          <div>
            <dt className="text-ink/60 text-sm">登録した人</dt>
            <dd>{owner.displayName}</dd>
          </div>
        )}
        {e.memo && (
          <div>
            <dt className="text-ink/60 text-sm">メモ</dt>
            <dd className="whitespace-pre-wrap break-words">{e.memo}</dd>
          </div>
        )}
      </dl>
      {todos.length > 0 && (
        <section aria-labelledby="event-todos" className="flex flex-col gap-2">
          <h3 id="event-todos" className="font-bold">
            この予定のやること
          </h3>
          <ul className="flex flex-col gap-1 rounded-2xl bg-white p-4 shadow-sm">
            {todos.map((t) => (
              <li key={t.id} className={t.done ? 'text-ink/50 line-through' : ''}>
                {t.title}
                <span className="sr-only">{t.done ? '（完了）' : '（未完了）'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="rounded-2xl bg-white p-4 shadow-sm">
        <ReminderPicker eventId={e.id} allDay={e.allDay} />
      </div>
      <p className="text-ink/70 text-sm">
        変えられるのは、登録した人だけです（通知は自分の分だけ決められます）。
      </p>
      <button
        type="button"
        onClick={onBack}
        className="min-h-11 rounded-xl border border-ink/20 font-bold"
      >
        もどる
      </button>
    </section>
  )
}
