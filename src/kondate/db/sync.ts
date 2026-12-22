import { useSyncExternalStore } from 'react'

import { parseMarkId } from '@/kondate/lib/nextWeekList'
import type { SyncedShoppingItem } from '@/kondate/lib/shoppingMerge'
import { readJson, writeJson } from '@/kondate/lib/storage'
import { confirmScope, getScope, onWipe, wipeKondateDevice } from '@/kondate/scope'
import { db, type NextMark, type OutboxOp, type PantryItem, type ShoppingItem } from './index'

/** サーバーの買い物の1行（同期のための時刻と通し番号つき） */
export type SyncedRow = SyncedShoppingItem & { seq: number }

/*
 * 買い物リストと家にあるものの同期（docs/PLAN.md「オフライン設計」）。サーバーの行は list で振り分ける。
 * 1本の流れで「送る → 受け取る」を行う:
 *   1. 送信待ちキュー（outbox）を送り、返ってきたサーバーの今の行で端末を直す（送った変更が負けたときのため）
 *   2. 本物の API なら、ほかの端末の変更（seq が前回より大きい品目）を受け取る
 *   端末への反映は Dexie のトランザクションの中で行い、まだ送っていない変更がある品目は上書きしない。
 * タイミング: オンラインに戻ったとき・アプリが前面に戻ったとき・起動時・端末で変更した直後
 *   （iOS は Background Sync に対応していないため）。本物の API なら、画面を開いている間は一定の間隔でも受け取る。
 */

/*
 * 受け取った位置。行の種類を増やしたら名前の数字を上げ、最初から1回受け取り直す
 * （古い版のままだった端末が読み飛ばした行を、取りこぼさないため）。2 は「毎週買うもの」（2026-12-13）
 */
// 旧版の端末向けに簡略化された売り場を、更新後の初回だけ正しい値で受け取り直す。
const CURSOR_KEY = 'shopping-cursor-aisles'
const TIMEOUT_MS = 10_000
const POLL_MS = Number(import.meta.env.VITE_SYNC_INTERVAL_MS ?? 30_000)

let inFlight = false
let again = false

function isNetworkOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

function withTimeout<T>(p: Promise<T>): Promise<T> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS),
  )
  return Promise.race([p, timeout])
}

function toPantry(row: SyncedRow): PantryItem {
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity ?? 0,
    unit: row.unit,
    section: row.section,
  }
}

function toMark(row: SyncedRow): NextMark | null {
  const week = parseMarkId(row.id)
  if (!week) return null
  return {
    id: row.id,
    week,
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    section: row.section,
    forRecipes: row.forRecipes,
    checked: row.checked,
    checkedBy: row.checkedBy,
    checkedAt: row.checkedAt,
    createdAt: row.createdAt,
    manual: row.manual,
  }
}

function toLocal(row: SyncedRow): ShoppingItem {
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    section: row.section,
    forRecipes: row.forRecipes,
    manual: row.manual,
    checked: row.checked,
    checkedBy: row.checkedBy,
    checkedAt: row.checkedAt,
    createdAt: row.createdAt,
  }
}

/**
 * サーバーの行を端末に反映する。replaceAll（最初の受け取り）のときは、まだ送っていない品目以外を
 * サーバーの内容でまるごと置き換える。
 */
export async function applyServerRows(rows: SyncedRow[], replaceAll = false): Promise<void> {
  await db.transaction(
    'rw',
    [db.shoppingItems, db.pantryItems, db.nextMarks, db.outbox],
    async () => {
      const pending = new Set((await db.outbox.toArray()).map((o) => o.itemId))
      if (replaceAll) {
        const keep = new Set(rows.filter((r) => r.deletedAt === null).map((r) => r.id))
        const stale = (await db.shoppingItems.toArray())
          .filter((i) => !pending.has(i.id) && !keep.has(i.id))
          .map((i) => i.id)
        await db.shoppingItems.bulkDelete(stale)
        const staleMarks = (await db.nextMarks.toArray())
          .filter((i) => !pending.has(i.id) && !keep.has(i.id))
          .map((i) => i.id)
        await db.nextMarks.bulkDelete(staleMarks)
        const stalePantry = (await db.pantryItems.toArray())
          .filter((i) => !pending.has(i.id) && !keep.has(i.id))
          .map((i) => i.id)
        await db.pantryItems.bulkDelete(stalePantry)
      }
      for (const row of rows) {
        if (pending.has(row.id)) continue
        if (row.list === 'next') {
          const mark = toMark(row)
          if (row.deletedAt !== null || !mark) await db.nextMarks.delete(row.id)
          else await db.nextMarks.put(mark)
          continue
        }
        const table = row.list === 'home' ? db.pantryItems : db.shoppingItems
        if (row.deletedAt !== null) await table.delete(row.id)
        else if (row.list === 'home') await db.pantryItems.put(toPantry(row))
        else await db.shoppingItems.put(toLocal(row))
      }
    },
  )
}

/** 持ち主の控えを消すべき応答（ログアウト・家族から外れた）。消してから投げる */
class Stop extends Error {}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await withTimeout(
    fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  )
  if (res.ok) return (await res.json()) as T
  const err = ((await res.json().catch(() => null)) as { error?: { code?: string } } | null)?.error
  // ログインが切れた・家族から外れた：端末の控えをすべて消す（kondate-merge.md の 4.8）
  if (res.status === 401 || err?.code === 'no_family') {
    await wipeKondateDevice()
    throw new Stop()
  }
  throw new Error(err?.code ?? `HTTP ${res.status}`)
}

/**
 * 送る前に、通信で所属を確かめ直す（/api/me）。前と違う所属なら、控えを消して送らない。
 * 確かめられたら、圏外で開いてよい期限（7日）を延ばす
 */
async function confirmMembership(): Promise<boolean> {
  const before = getScope()
  if (!before) return false
  const me = await call<{
    user: { id: string }
    member: { id: string; family: { id: string } } | null
  }>('GET', '/api/me')
  const now = me.member
    ? { userId: me.user.id, memberId: me.member.id, familyId: me.member.family.id }
    : null
  await confirmScope(now)
  const same =
    now !== null &&
    now.userId === before.userId &&
    now.memberId === before.memberId &&
    now.familyId === before.familyId
  if (!same) {
    await wipeKondateDevice()
    return false
  }
  return true
}

/** 端末の控えを消すたびに増える世代。始めた時と違えば、その同期の応答は別の所属の物なので捨てる */
let generation = 0

/** 同期の途中で端末の控えが消された（所属が変わった）。応答を反映せずに止める */
class Stale extends Error {}

function assertCurrent(gen: number): void {
  if (gen !== generation) throw new Stale()
}

async function push(gen: number): Promise<void> {
  const ops = await db.outbox.orderBy('createdAt').toArray()
  if (ops.length === 0) return
  const { acceptedOpIds, rejectedOpIds, items } = await call<{
    acceptedOpIds: string[]
    rejectedOpIds?: string[]
    items?: SyncedRow[]
  }>('POST', '/api/kondate/shopping/ops?aisles=11', { ops: ops satisfies OutboxOp[] })
  assertCurrent(gen)
  // 所属が違うと断られた送信待ちは、別の所属で送り直さずに捨てる
  await db.outbox.bulkDelete([...acceptedOpIds, ...(rejectedOpIds ?? [])])
  if (items?.length) {
    assertCurrent(gen)
    await applyServerRows(items)
  }
}

async function pull(gen: number): Promise<void> {
  let cursor = readJson<number>(CURSOR_KEY)
  const first = cursor === null
  const collected: SyncedRow[] = []
  let more = true
  while (more) {
    const res = await call<{ items: SyncedRow[]; cursor: number; more: boolean }>(
      'GET',
      `/api/kondate/shopping/changes?since=${cursor ?? 0}&aisles=11`,
    )
    assertCurrent(gen)
    collected.push(...res.items)
    cursor = res.cursor
    more = res.more
  }
  assertCurrent(gen)
  await applyServerRows(collected, first)
  writeJson(CURSOR_KEY, cursor)
}

export async function syncOutbox(): Promise<void> {
  if (isNetworkOffline() || !getScope() || !db) return
  if (inFlight) {
    // 送っている最中に変更があれば、終わってからもう一度流す
    again = true
    return
  }
  inFlight = true
  const gen = generation
  let stale = false
  try {
    do {
      again = false
      const ok = await confirmMembership()
      assertCurrent(gen)
      if (!ok) return
      await push(gen)
      await pull(gen)
    } while (again)
  } catch (e) {
    // 送れなかったものは outbox に残り、次のタイミングでまた送る（消した後なら何もしない）
    stale = e instanceof Stale
  } finally {
    inFlight = false
  }
  // 別の所属に変わっていたら、その所属で最初から同期し直す
  if (stale) void syncOutbox()
}

/** 端末での変更の直後に呼ぶ */
export function requestSync(): void {
  void syncOutbox()
}

let stopCurrent: (() => void) | null = null
onWipe(() => {
  generation++
  stopCurrent?.()
  stopCurrent = null
})

/** 買い物の画面を開いている間だけ呼ぶ。戻り値は解除 */
export function startSync(): () => void {
  const onVisible = () => {
    if (document.visibilityState === 'visible') requestSync()
  }
  window.addEventListener('online', requestSync)
  document.addEventListener('visibilitychange', onVisible)
  // ほかの家族の変更を受け取るため、画面を開いている間は一定の間隔でも同期する
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') requestSync()
  }, POLL_MS)
  requestSync()
  const stop = () => {
    window.removeEventListener('online', requestSync)
    document.removeEventListener('visibilitychange', onVisible)
    window.clearInterval(timer)
  }
  stopCurrent = stop
  return stop
}

/* ---------- オフラインかどうか（画面の表示用） ---------- */

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => {
    window.removeEventListener('online', cb)
    window.removeEventListener('offline', cb)
  }
}

export function useIsOffline(): boolean {
  return useSyncExternalStore(subscribeOnline, isNetworkOffline, () => false)
}
