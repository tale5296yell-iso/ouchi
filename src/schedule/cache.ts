import type { CarView, EventView, Member } from './types'

/*
 * 予定の端末の控え（requirements.md の 6.4、architecture.md の 4.3）。
 * - 通信が無いときに、最後に読めた月を「○時○分の時点の内容です」と出すためだけに使う
 * - ほかの家族の予定は、内容まで共有でも時間だけにして残す（決定 7-A：詳細は端末に保存しない）。
 *   そのため、共有をやめた予定の件名が端末に残ることは無く、取り消しの知らせ（決定 11）は要らない
 * - 月を読み直したら、その月の控えを丸ごと置き換える（来なかった行は消える）
 * - ログアウト・401 のときは全部消す
 * 端末の保存が使えない（プライベートブラウズなど）ときは、何もしない。
 */
const PREFIX = 'ouchi:events:'

/** 車の予約は、家族にも見えている項目（時間・予約者）だけなので、そのまま残す */
type Saved = { savedAt: number; events: EventView[]; members: Member[]; cars?: CarView[] }

function key(userId: string, from: number, to: number) {
  return `${PREFIX}${userId}:${from}:${to}`
}

/** 控えに残す形：本人の物はそのまま、ほかの家族の物は時間だけ */
export function forCache(events: EventView[]): EventView[] {
  return events.map((e) =>
    e.mine
      ? e
      : {
          id: e.id,
          mine: false,
          visibility: 'busy',
          allDay: e.allDay,
          startAt: e.startAt,
          endAt: e.endAt,
        },
  )
}

export function saveMonth(
  userId: string,
  from: number,
  to: number,
  events: EventView[],
  members: Member[],
  cars: CarView[] = [],
) {
  try {
    const v: Saved = { savedAt: Date.now(), events: forCache(events), members, cars }
    localStorage.setItem(key(userId, from, to), JSON.stringify(v))
  } catch {
    // 保存できなくても、画面はそのまま動かす
  }
}

export function loadMonth(userId: string, from: number, to: number): Saved | null {
  try {
    const raw = localStorage.getItem(key(userId, from, to))
    return raw ? (JSON.parse(raw) as Saved) : null
  } catch {
    return null
  }
}

export function clearEventCache() {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(PREFIX)) keys.push(k)
    }
    for (const k of keys) localStorage.removeItem(k)
  } catch {
    // 使えないときは、そもそも残っていない
  }
}
