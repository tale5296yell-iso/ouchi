import { dayLabel, timeLabel, ymdOf } from './date'
import type { DetailedEvent, Member } from './types'

/*
 * 家族の「内容まで共有」の予定の詳細（読むだけ。編集できるのは登録した本人だけ）。
 * 一覧で省いた長い件名・メモの全文を出す。サーバーが削った項目だけを使う。
 */
export function EventDetail({
  event: e,
  members,
  onBack,
}: {
  event: DetailedEvent
  members: Map<string, Member>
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
      <p className="text-ink/70 text-sm">変えられるのは、登録した人だけです。</p>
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
