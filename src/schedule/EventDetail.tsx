import { inFamilyOrder } from '@/family/memberOrder'
import { ReminderPicker } from '@/notify/ReminderPicker'
import type { Todo } from '@/todo/types'
import { agendaClock, dayLabel, startOfDay, timeLabel, ymdOf } from './date'
import type { CarView, DetailedEvent, Member } from './types'

/*
 * 家族の「内容まで共有」の予定の詳細（読むだけ。編集できるのは登録した本人だけ）。
 * 一覧で省いた長い件名・メモの全文を出す。サーバーが削った項目だけを使う。
 */
export function EventDetail({
  event: e,
  car,
  members,
  todos = [],
  onBack,
}: {
  event: DetailedEvent
  car?: CarView
  members: Map<string, Member>
  /** この予定に紐づくやること（見る人に見える物だけ） */
  todos?: Todo[]
  onBack: () => void
}) {
  const day = ymdOf(e.startAt)
  const start = startOfDay(day)
  const driver = car?.reservedBy ? members.get(car.reservedBy) : undefined
  const owner = e.ownerMemberId ? members.get(e.ownerMemberId) : undefined
  const who = inFamilyOrder(members.values(), e.memberIds)
  return (
    <section className="flex flex-col gap-4">
      <h2 className="break-words text-xl text-schedule-strong">{e.title}</h2>
      <dl className="flex flex-col gap-3 ui-card p-4">
        <div>
          <dt className="text-muted-foreground text-sm">日時</dt>
          <dd>
            {dayLabel(day)} {timeLabel(e, day)}
          </dd>
        </div>
        {car && (
          <div>
            <dt className="text-muted-foreground text-sm">車の予約</dt>
            <dd>
              {agendaClock(car.startAt, start)} – {agendaClock(car.endAt, start)}
              {driver && `（予約者 ${driver.displayName}）`}
            </dd>
          </div>
        )}
        {e.location && (
          <div>
            <dt className="text-muted-foreground text-sm">場所</dt>
            <dd className="break-words">{e.location}</dd>
          </div>
        )}
        {who.length > 0 && (
          <div>
            <dt className="text-muted-foreground text-sm">だれの予定か</dt>
            <dd>{who.map((m) => m.displayName).join('、')}</dd>
          </div>
        )}
        {owner && (
          <div>
            <dt className="text-muted-foreground text-sm">登録した人</dt>
            <dd>{owner.displayName}</dd>
          </div>
        )}
        {e.memo && (
          <div>
            <dt className="text-muted-foreground text-sm">メモ</dt>
            <dd className="whitespace-pre-wrap break-words">{e.memo}</dd>
          </div>
        )}
      </dl>
      {todos.length > 0 && (
        <section aria-labelledby="event-todos" className="flex flex-col gap-2">
          <h3 id="event-todos" className="font-bold">
            この予定のやること
          </h3>
          <ul className="flex flex-col gap-1 ui-card p-4">
            {todos.map((t) => (
              <li key={t.id} className={t.done ? 'text-muted-foreground line-through' : ''}>
                {t.title}
                <span className="sr-only">{t.done ? '（完了）' : '（未完了）'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="ui-card p-4">
        <ReminderPicker eventId={e.id} allDay={e.allDay} />
      </div>
      <p className="text-ink/70 text-sm">
        変えられるのは、登録した人だけです（通知は自分の分だけ決められます）。
      </p>
      <button
        type="button"
        onClick={onBack}
        className="min-h-11 rounded-xl border border-input font-bold"
      >
        もどる
      </button>
    </section>
  )
}
