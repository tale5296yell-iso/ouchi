/*
 * Todo を、見る人に合わせて削る（architecture.md の 4.1・4.2）。
 * - 個人用（personal）は、作った本人にしか出さない（存在も、件数も、履歴も）
 * - 家族共通（shared）・担当者指定（assigned）は、家族に出す
 * 家族向けの応答は、必ずこの関数の結果だけから作る。件数を数えるのも、この関数を通した後。
 */

export type TodoKind = 'shared' | 'personal' | 'assigned'
export type Repeat = 'daily' | 'weekly' | 'monthly'

export type TodoRecord = {
  id: string
  kind: TodoKind
  ownerUserId: string
  ownerMemberId: string | null
  assigneeMemberId: string | null
  title: string
  memo: string | null
  priority: number
  dueAt: number | null
  repeat: Repeat | null
  showOnCalendar: boolean
  version: number
  items: { id: string; title: string; done: boolean }[]
  /** 今の回の完了（取り消した物は含まない） */
  done: { by: string | null; at: number } | null
  /** 今の回の識別子 */
  occurrenceKey: string
  /** 紐づく予定（消された予定は null）。見る人に見せるかは projectTodoFor が決める */
  event: { id: string; title: string; ownerUserId: string; visibility: string } | null
}

export type TodoView = Omit<TodoRecord, 'ownerUserId' | 'event'> & {
  mine: boolean
  /** 紐づく予定。見る人がその予定を内容まで見られるときだけ（4.2 の3） */
  eventId: string | null
  eventTitle: string | null
}

/**
 * 予定への参照を見せてよいか：本人の予定か、内容まで共有の予定だけ。
 * 時間帯のみ・完全非公開の予定への参照は、ID も件名も、紐づいている事実も返さない
 */
function eventVisible(
  viewerUserId: string,
  e: TodoRecord['event'],
): e is NonNullable<TodoRecord['event']> {
  return e !== null && (e.ownerUserId === viewerUserId || e.visibility === 'full')
}

export function projectTodoFor(viewerUserId: string, t: TodoRecord): TodoView | null {
  const mine = t.ownerUserId === viewerUserId
  if (t.kind === 'personal' && !mine) return null
  if (t.kind !== 'personal' && t.kind !== 'shared' && t.kind !== 'assigned') return null
  const { ownerUserId: _, event, ...rest } = t
  const ev = eventVisible(viewerUserId, event) ? event : null
  return {
    ...rest,
    items: t.items.map((i) => ({ ...i })),
    mine,
    eventId: ev ? ev.id : null,
    eventTitle: ev ? ev.title : null,
  }
}

const JST = 9 * 60 * 60

function ymd(t: number) {
  const d = new Date((t + JST) * 1000)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() }
}
const p2 = (n: number) => String(n).padStart(2, '0')

/** 回の識別子（日本時間）。毎日はその日、毎週はその週の月曜、毎月はその月。1回だけなら 'once' */
export function periodKey(repeat: Repeat | null, t: number): string {
  if (!repeat) return 'once'
  const a = ymd(t)
  if (repeat === 'daily') return `D${a.y}-${p2(a.m)}-${p2(a.d)}`
  if (repeat === 'monthly') return `M${a.y}-${p2(a.m)}`
  const mon = ymd(t - ((a.wd + 6) % 7) * 24 * 60 * 60)
  return `W${mon.y}-${p2(mon.m)}-${p2(mon.d)}`
}

/** 回の識別子の形 */
export function isPeriodKey(k: unknown): k is string {
  return (
    typeof k === 'string' &&
    (k === 'once' ||
      /^D\d{4}-\d{2}-\d{2}$/.test(k) ||
      /^W\d{4}-\d{2}-\d{2}$/.test(k) ||
      /^M\d{4}-\d{2}$/.test(k))
  )
}
