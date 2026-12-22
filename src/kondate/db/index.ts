import Dexie, { type EntityTable } from 'dexie'

import type { ShoppingSectionId } from '@/kondate/api/schema'
import { onWipe, type Scope, scopeName } from '@/kondate/scope'

/*
 * 端末内のデータベース（IndexedDB）。
 * 買い物リストと家にあるものはここが「ただ一つの正」。変更はまずここに書き、送信待ちキュー（outbox）に積んでから送る。
 * 旧 kondate-ui の docs/PLAN.md「オフライン設計」と、kondate-merge.md の 4.3・4.8。
 */

export type ShoppingItem = {
  id: string
  name: string
  quantity: number | null
  unit: string
  section: ShoppingSectionId
  /** どの料理のための材料か（表示用）。手で追加したものは空 */
  forRecipes: string[]
  manual: boolean
  checked: boolean
  checkedBy: string | null
  checkedAt: number | null
  createdAt: number
}

export type OutboxOp = {
  opId: string
  itemId: string
  kind: 'check' | 'uncheck' | 'add' | 'update' | 'delete'
  /** 送る内容（品目の最新の形）。家にあるものは list: 'home'、来週用のチェックは list: 'next' を付ける */
  payload: Partial<ShoppingItem> & { list?: 'home' | 'next'; inheritSection?: boolean }
  createdAt: number
  /** 送信待ちを作った時の所属。サーバーは今のログインと違えば断る（kondate-merge.md の 4.13） */
  scope: { memberId: string; familyId: string }
}

export type PantryItem = {
  id: string
  name: string
  quantity: number
  unit: string
  section: ShoppingSectionId
}

/**
 * 「来週用」の買い物リストのチェックの記録（家族で共有する）。
 * 来週用のリストそのものは来週の献立からその場で計算するので、ここには「買った」の印だけを置く。
 * id は「next|週の月曜|食材の名前（ならしたもの）」。どの端末でも同じ品目は同じ id になるので、二重にならない。
 * 献立から外れた材料でも、買った印があれば「購入済み」として残す。週が変わったら前の週の分は消す。
 */
export type NextMark = {
  id: string
  /** 来週の月曜（YYYY-MM-DD） */
  week: string
  name: string
  quantity: number | null
  unit: string
  section: ShoppingSectionId
  forRecipes: string[]
  checked: boolean
  checkedBy: string | null
  checkedAt: number | null
  createdAt: number
  /**
   * 来週用に手で足した品目（2026-11-29）。id は「next|m|…」、week は 'manual'（週に属さない）。
   * 買っていなければ週が変わっても残る。古い端末の印には無い（＝献立の材料の印）
   * 毎週買うもの（2026-12-13）の登録は id「next|w|…」・week 'weekly'。買った印は id「next|w|…|週の月曜」
   */
  manual?: boolean
}

export class KondateDb extends Dexie {
  shoppingItems!: EntityTable<ShoppingItem, 'id'>
  outbox!: EntityTable<OutboxOp, 'opId'>
  pantryItems!: EntityTable<PantryItem, 'id'>
  nextMarks!: EntityTable<NextMark, 'id'>

  constructor(name: string) {
    super(name)
    this.version(1).stores({
      shoppingItems: 'id, section, checked, createdAt',
      outbox: 'opId, itemId, createdAt',
      pantryItems: 'id, section',
    })
    this.version(2).stores({ nextMarks: 'id, week' })
  }
}

/*
 * 端末の DB は、利用者・所属・家族ごとに別の名前にする（src/kondate/scope.ts。kondate-merge.md の 4.8）。
 * 持ち主が決まったときに openKondateDb で開き直す。ログアウトなどでは、閉じてから消す。
 * db は開き直すと別の物になる（ES の live binding。使う側は毎回 db を読む）
 */
export let db: KondateDb = null as unknown as KondateDb

export function openKondateDb(scope: Scope): KondateDb {
  const name = scopeName(scope)
  if (db?.name === name) return db
  db?.close()
  db = new KondateDb(name)
  return db
}

onWipe(() => {
  db?.close()
  db = null as unknown as KondateDb
})
