/*
 * こんだての端末の控えの「持ち主」（docs/plans/kondate-merge.md の 4.8・4.13）。
 * - 端末の DB（Dexie）と localStorage の鍵は、利用者・所属・家族ごとに分けた名前にする
 * - ログアウト・401・403 の no_family・/api/me の所属なし／変更では、控えをすべて消す（wipeKondateDevice）
 * - 最後に通信で所属を確かめた時刻を持ち、7日を過ぎたら、圏外で買い物を開かせない
 */

export type Scope = { userId: string; memberId: string; familyId: string }

export const PREFIX = 'ouchi-kondate:'
/** 圏外で買い物を開いてよい長さ（最後に通信で所属を確かめてから） */
export const OFFLINE_LIMIT_MS = 7 * 24 * 60 * 60 * 1000
/** 最後に確かめた所属（圏外で開くときに使う。中身は本人の ID だけ） */
const LAST_KEY = `${PREFIX}last`

type Last = Scope & { confirmedAt: number }

let current: Scope | null = null
const listeners = new Set<() => void>()

export const scopeName = (s: Scope) => `${PREFIX}${s.userId}:${s.memberId}:${s.familyId}`

export function getScope(): Scope | null {
  return current
}

export function setScope(s: Scope | null) {
  current = s
  for (const l of listeners) l()
}

export function onScopeChange(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

const same = (a: Scope, b: Scope) =>
  a.userId === b.userId && a.memberId === b.memberId && a.familyId === b.familyId

function readLast(): Last | null {
  try {
    const raw = window.localStorage.getItem(LAST_KEY)
    return raw ? (JSON.parse(raw) as Last) : null
  } catch {
    return null
  }
}

/**
 * 通信で所属を確かめたときに呼ぶ。前と違う所属なら、前の控えをすべて消してから覚え直す。
 * scope が null（家族に入っていない）なら、控えをすべて消す
 */
export async function confirmScope(scope: Scope | null, now = Date.now()): Promise<void> {
  const last = readLast()
  if (!scope || (last && !same(last, scope))) await wipeKondateDevice()
  if (!scope) return
  try {
    window.localStorage.setItem(LAST_KEY, JSON.stringify({ ...scope, confirmedAt: now }))
  } catch {
    // 保存できなければ、圏外では開けないだけ
  }
}

/** 圏外で開いてよい所属（最後の確認から7日の内なら）。過ぎていれば null */
export function offlineScope(now = Date.now()): (Scope & { confirmedAt: number }) | null {
  const last = readLast()
  if (!last || now - last.confirmedAt > OFFLINE_LIMIT_MS) return null
  return last
}

/** 最後に通信で確かめた時刻（無ければ null） */
export function lastConfirmedAt(): number | null {
  return readLast()?.confirmedAt ?? null
}

type Closer = () => void | Promise<void>
const closers = new Set<Closer>()

/** 消す前に止める物（同期・開いている DB）を登録する */
export function onWipe(c: Closer): () => void {
  closers.add(c)
  return () => closers.delete(c)
}

/** こんだての端末の控えを、すべて消す（どの利用者・家族の物も） */
export async function wipeKondateDevice(): Promise<void> {
  for (const c of closers) await c()
  setScope(null)
  try {
    const keys: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i)
      if (k?.startsWith(PREFIX)) keys.push(k)
    }
    for (const k of keys) window.localStorage.removeItem(k)
  } catch {
    // localStorage が使えない端末では、消す物も無い
  }
  try {
    // Dexie は重いので、消すときだけ読み込む（おうちの最初の読み込みを小さく保つ）
    const { default: Dexie } = await import('dexie')
    const names = await Dexie.getDatabaseNames()
    await Promise.all(names.filter((n) => n.startsWith(PREFIX)).map((n) => Dexie.delete(n)))
  } catch {
    // IndexedDB が使えない端末では、消す物も無い
  }
}

/** 送信待ちに付ける所属（持ち主が決まっていなければ積まない） */
export function opScope(): { memberId: string; familyId: string } {
  if (!current) throw new Error('こんだての持ち主が決まっていません')
  return { memberId: current.memberId, familyId: current.familyId }
}
