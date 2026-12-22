import { useLiveQuery } from 'dexie-react-hooks'

import type { ShoppingSectionId } from '@/kondate/api/schema'
import { newId } from '@/kondate/lib/id'
import { onWipe, opScope } from '@/kondate/scope'
import { db, type OutboxOp, type PantryItem, type ShoppingItem } from './index'
import { nextListNames } from './nextWeek'
import { requestSync } from './sync'

/*
 * 買い物リストの読み書き。画面はここだけを使う（Dexie を直接触らない）。
 * 端末の変更は「Dexie に書く ＋ outbox に積む」を1つのトランザクションで行い、そのあと送信を試みる。
 */

/*
 * outbox に積む時刻。送るときは createdAt の順に並べるので、同じミリ秒に積んだ変更
 * （追加の直後の数の変更など）の順番が入れ替わらないよう、必ず前より 1 以上大きくする。
 */
let lastOpAt = 0
function nextOpAt(): number {
  lastOpAt = Math.max(Date.now(), lastOpAt + 1)
  return lastOpAt
}

async function writeWithOutbox(
  itemId: string,
  kind: OutboxOp['kind'],
  write: () => Promise<Partial<ShoppingItem>>,
) {
  await db.transaction('rw', db.shoppingItems, db.outbox, async () => {
    const payload = await write()
    await db.outbox.add({
      opId: newId('op'),
      scope: opScope(),
      itemId,
      kind,
      payload,
      createdAt: nextOpAt(),
    })
  })
  requestSync()
}

export function setChecked(id: string, checked: boolean, by: string | null) {
  return writeWithOutbox(id, checked ? 'check' : 'uncheck', async () => {
    const patch = {
      checked,
      checkedBy: checked ? by : null,
      checkedAt: checked ? Date.now() : null,
    }
    await db.shoppingItems.update(id, patch)
    return patch
  })
}

export type NewShoppingItem = {
  name: string
  quantity: number | null
  unit: string
  section: ShoppingSectionId
  /** どの料理の材料か（「AI に頼む」で献立の材料から入れたとき） */
  forRecipes?: string[]
}

export function addItem(input: NewShoppingItem): Promise<string> {
  rememberItemName(input.name, input.section)
  const item: ShoppingItem = {
    id: newId('s'),
    ...input,
    forRecipes: input.forRecipes ?? [],
    manual: !input.forRecipes?.length,
    checked: false,
    checkedBy: null,
    checkedAt: null,
    createdAt: Date.now(),
  }
  return writeWithOutbox(item.id, 'add', async () => {
    await db.shoppingItems.add(item)
    return item
  }).then(() => item.id)
}

export function updateItem(id: string, patch: Partial<NewShoppingItem>) {
  return writeWithOutbox(id, 'update', async () => {
    await db.shoppingItems.update(id, patch)
    return patch
  })
}

/** 削除。戻り値の品目を restoreItem に渡すと元に戻せる */
export async function deleteItem(id: string): Promise<ShoppingItem | undefined> {
  const item = await db.shoppingItems.get(id)
  if (!item) return undefined
  await writeWithOutbox(id, 'delete', async () => {
    await db.shoppingItems.delete(id)
    return {}
  })
  return item
}

export function restoreItem(item: ShoppingItem) {
  return writeWithOutbox(item.id, 'add', async () => {
    await db.shoppingItems.put(item)
    return item
  })
}

/** 購入済み（チェックした品目）をまとめて消す。戻り値を restoreItems に渡すと元に戻せる */
export async function clearCheckedItems(): Promise<ShoppingItem[]> {
  const done = await db.shoppingItems.filter((i) => i.checked).toArray()
  if (done.length === 0) return []
  await db.transaction('rw', db.shoppingItems, db.outbox, async () => {
    await db.shoppingItems.bulkDelete(done.map((i) => i.id))
    await db.outbox.bulkAdd(
      done.map((i) => ({
        opId: newId('op'),
        scope: opScope(),
        itemId: i.id,
        kind: 'delete' as const,
        payload: {},
        createdAt: nextOpAt(),
      })),
    )
  })
  requestSync()
  return done
}

export async function restoreItems(items: ShoppingItem[]) {
  await db.transaction('rw', db.shoppingItems, db.outbox, async () => {
    await db.shoppingItems.bulkPut(items)
    await db.outbox.bulkAdd(
      items.map((i) => ({
        opId: newId('op'),
        scope: opScope(),
        itemId: i.id,
        kind: 'add' as const,
        payload: i,
        createdAt: nextOpAt(),
      })),
    )
  })
  requestSync()
}

/* ---------- 読み取り（画面用のフック） ---------- */

export function useShoppingItems(): ShoppingItem[] | undefined {
  return useLiveQuery(() => db.shoppingItems.orderBy('createdAt').toArray(), [])
}

export function useOutboxCount(): number {
  return useLiveQuery(() => db.outbox.count(), [], 0)
}

export function useShoppingSummary(): { total: number; checked: number } | undefined {
  return useLiveQuery(async () => {
    const items = await db.shoppingItems.toArray()
    return { total: items.length, checked: items.filter((i) => i.checked).length }
  }, [])
}

/* ---------- 在庫（家にある） ---------- */

export function usePantryItems(): PantryItem[] | undefined {
  return useLiveQuery(() => db.pantryItems.toArray(), [])
}

/*
 * 家にあるものも、買い物リストと同じく「Dexie に書く ＋ outbox に積む」で家族と共有する（2026-11-29）。
 * サーバーでは買い物リストと同じ表に list='home' として入る。チェックは使わない。
 */
export type NewPantryItem = Omit<PantryItem, 'id'>

async function writePantryWithOutbox(
  itemId: string,
  kind: 'add' | 'update' | 'delete',
  write: () => Promise<OutboxOp['payload']>,
) {
  await db.transaction('rw', db.pantryItems, db.outbox, async () => {
    const payload = await write()
    await db.outbox.add({
      opId: newId('op'),
      scope: opScope(),
      itemId,
      kind,
      payload,
      createdAt: nextOpAt(),
    })
  })
  requestSync()
}

/** 新しく作るときに送る内容（サーバーが「家にあるもの」と分かるよう list を付ける） */
function pantryAddPayload(item: PantryItem): OutboxOp['payload'] {
  return { ...item, list: 'home', manual: true, checked: false, forRecipes: [] }
}

export async function addPantryItem(input: NewPantryItem): Promise<string> {
  rememberItemName(input.name, input.section)
  const item: PantryItem = { id: newId('p'), ...input }
  await writePantryWithOutbox(item.id, 'add', async () => {
    await db.pantryItems.add(item)
    return pantryAddPayload(item)
  })
  return item.id
}

export async function updatePantryItem(id: string, patch: Partial<NewPantryItem>) {
  await writePantryWithOutbox(id, 'update', async () => {
    await db.pantryItems.update(id, patch)
    return patch
  })
}

/** 削除。戻り値を restorePantryItem に渡すと元に戻せる */
export async function deletePantryItem(id: string): Promise<PantryItem | undefined> {
  const item = await db.pantryItems.get(id)
  if (!item) return undefined
  await writePantryWithOutbox(id, 'delete', async () => {
    await db.pantryItems.delete(id)
    return {}
  })
  return item
}

export async function restorePantryItem(item: PantryItem) {
  await writePantryWithOutbox(item.id, 'add', async () => {
    await db.pantryItems.put(item)
    return pantryAddPayload(item)
  })
}

export async function adjustPantry(id: string, delta: number) {
  const item = await db.pantryItems.get(id)
  if (!item) return
  await updatePantryItem(id, { quantity: Math.max(0, item.quantity + delta) })
}

/** 在庫から買い物リストへ。すでにリストにある（未チェックの同名）ときは追加しない */
export async function addPantryToShopping(item: PantryItem): Promise<'added' | 'exists'> {
  const exists = await db.shoppingItems.filter((s) => s.name === item.name && !s.checked).count()
  if (exists > 0) return 'exists'
  await addItem({ name: item.name, quantity: 1, unit: item.unit, section: item.section })
  return 'added'
}

/* ---------- 「AI に頼む」の案をまとめて登録する ---------- */

type ItemInput = {
  name: string
  quantity: number | null
  unit: string
  section: ShoppingSectionId
  forRecipes?: string[]
}

/** 家にあるものへ。同じ名前があれば、数が書いてあるときだけ数を書き換える */
export async function addPantryItems(
  items: ItemInput[],
): Promise<{ added: number; updated: number }> {
  let added = 0
  let updated = 0
  for (const item of items) {
    const existing = await db.pantryItems.filter((p) => p.name === item.name).first()
    if (existing) {
      if (item.quantity !== null) {
        await updatePantryItem(existing.id, { quantity: item.quantity })
        updated++
      }
      continue
    }
    await addPantryItem({
      name: item.name,
      quantity: item.quantity ?? 1,
      unit: item.unit,
      section: item.section,
    })
    added++
  }
  return { added, updated }
}

/** 買い物リストへ。まだ買っていない同じ名前があるものは足さない */
export async function addShoppingItems(
  items: ItemInput[],
): Promise<{ added: number; skipped: number }> {
  let added = 0
  let skipped = 0
  for (const item of items) {
    const exists = await db.shoppingItems.filter((s) => s.name === item.name && !s.checked).count()
    if (exists > 0) {
      skipped++
      continue
    }
    await addItem(item)
    added++
  }
  return { added, skipped }
}

export function getPantryItem(id: string) {
  return db.pantryItems.get(id)
}

export function getShoppingItem(id: string) {
  return db.shoppingItems.get(id)
}

/**
 * 「AI に頼む」で送る、家にあるもの・買い物リスト。
 * 名前の一覧は追加の案のため（家にあるもの・まだ買っていないもの）、品目の一覧（id つき）は変更・削除の案のため
 */
export async function chatContextNames(): Promise<{
  pantryNames: string[]
  shoppingNames: string[]
  pantryItems: Array<{ id: string; name: string; quantity: number | null; unit: string }>
  shoppingItems: Array<{
    id: string
    name: string
    quantity: number | null
    unit: string
    checked: boolean
  }>
}> {
  const [pantry, all] = await Promise.all([db.pantryItems.toArray(), db.shoppingItems.toArray()])
  const shopping = all.filter((s) => !s.checked)
  return {
    pantryNames: pantry
      .filter((p) => p.quantity > 0)
      .map((p) => p.name.slice(0, 40))
      .slice(0, 300),
    // 来週用のリストに自動で入っている材料も「もうリストにある」として扱う（「来週の材料を買い物リストに」で二重にしない）
    shoppingNames: [...shopping.map((s) => s.name), ...nextListNames()]
      .map((n) => n.slice(0, 60))
      .slice(0, 300),
    pantryItems: pantry.slice(0, 300).map((p) => ({
      id: p.id,
      name: p.name.slice(0, 60),
      quantity: p.quantity,
      unit: p.unit.slice(0, 20),
    })),
    shoppingItems: all.slice(0, 300).map((s) => ({
      id: s.id,
      name: s.name.slice(0, 60),
      quantity: s.quantity,
      unit: s.unit.slice(0, 20),
      checked: s.checked,
    })),
  }
}

/* ---------- 品名の候補（登録のシート用） ---------- */

const HISTORY_MAX = 100

type NameRecord = { name: string; section: ShoppingSectionId }

/*
 * 使った名前（買い物リストを消したあとも候補に出すため）。新しいものが先。
 * おうちでは端末に保存せず、メモリの中だけに持つ（再読み込みで消える。kondate-merge.md の 4.13）
 */
let history: NameRecord[] = []
onWipe(() => {
  history = []
})

export function rememberItemName(name: string, section: ShoppingSectionId) {
  history = [{ name, section }, ...history.filter((r) => r.name !== name)].slice(0, HISTORY_MAX)
}

/** 家族が使った名前（いまのリストと家にあるもの・これまでに使った名前） */
export function useUsedItemNames(): NameRecord[] {
  const live = useLiveQuery(async () => {
    const [shopping, pantry] = await Promise.all([
      db.shoppingItems.orderBy('createdAt').reverse().toArray(),
      db.pantryItems.toArray(),
    ])
    return [...shopping, ...pantry].map((i) => ({ name: i.name, section: i.section }))
  }, [])
  return [...history, ...(live ?? [])]
}
