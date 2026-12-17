import { useLiveQuery } from 'dexie-react-hooks'
import type { SectionId } from '@/kondate/api/schema'
import { addDays, fromLocalDate, today } from '@/kondate/lib/date'
import { normalizeFoodName } from '@/kondate/lib/foodCatalog'
import { newId } from '@/kondate/lib/id'
import {
  isStaleManual,
  MANUAL_WEEK,
  manualNextId,
  type NextIngredient,
  type NextListItem,
  nextWeekStart,
  toManualId,
  toWeeklyId,
  WEEKLY,
  weeklyHiddenId,
  weeklyIdOf,
  weeklyMarkId,
} from '@/kondate/lib/nextWeekList'
import { readJson, writeJson } from '@/kondate/lib/storage'
import { opScope } from '@/kondate/scope'
import { db, type NextMark, type OutboxOp } from './index'
import { rememberItemName } from './shopping'
import { requestSync } from './sync'

/*
 * 「来週用」の買い物リストの、端末での読み書き（計算は src/lib/nextWeekList.ts）。
 * チェックは「買った」の印として Dexie に書き、outbox に積んで家族と共有する（サーバーでは list='next'）。
 * 手で足した品目（手動追加）も同じ表に置き、同じ流れで家族と共有する。
 * 献立から計算した材料は、オフラインの店でも見られるよう端末に写しを置く。
 */

const SNAPSHOT_KEY = 'kondate:next-list'

type Snapshot = { week: string; items: NextIngredient[] }

export function useNextMarks(week: string): NextMark[] | undefined {
  return useLiveQuery(() => db.nextMarks.where('week').equals(week).toArray(), [week])
}

/** 来週用に手で足した品目 */
export function useManualNextItems(): NextMark[] | undefined {
  return useLiveQuery(() => db.nextMarks.where('week').equals(MANUAL_WEEK).toArray(), [])
}

/** 毎週買うものの登録 */
export function useWeeklyItems(): NextMark[] | undefined {
  return useLiveQuery(() => db.nextMarks.where('week').equals(WEEKLY).toArray(), [])
}

/** 献立から計算した材料の写しを置く（オフラインで献立が読めないときに使う） */
export function saveNextSnapshot(week: string, items: NextIngredient[]) {
  writeJson(SNAPSHOT_KEY, { week, items } satisfies Snapshot)
}

export function loadNextSnapshot(week: string): NextIngredient[] | null {
  const s = readJson<Snapshot>(SNAPSHOT_KEY)
  return s && s.week === week ? s.items : null
}

/** 来週用の品目の名前（「AI に頼む」で来週の材料を二重に足さないため） */
export function nextListNames(): string[] {
  return loadNextSnapshot(nextWeekStart(today()))?.map((i) => i.name) ?? []
}

/** サーバーへ送る形（list='next' を付け、week は送らない） */
function payloadOf(mark: NextMark): OutboxOp['payload'] {
  const { week: _week, manual, ...rest } = mark
  return { ...rest, list: 'next', manual: Boolean(manual) }
}

async function writeNext(
  itemId: string,
  kind: OutboxOp['kind'],
  write: () => Promise<OutboxOp['payload']>,
) {
  await db.transaction('rw', db.nextMarks, db.outbox, async () => {
    const payload = await write()
    await db.outbox.add({
      opId: newId('op'),
      scope: opScope(),
      itemId,
      kind,
      payload,
      createdAt: Date.now(),
    })
  })
  requestSync()
}

/**
 * チェックする・外す。印がまだなければ作る。
 * 送るのはいつも品目の形ごと（add）。サーバーは項目ごとに新しい方を残すので、ほかの家族と同時に押しても二重にならない
 */
export async function setNextChecked(
  week: string,
  item: NextListItem,
  checked: boolean,
  by: string | null,
) {
  await writeNext(item.id, 'add', async () => {
    const now = Date.now()
    const prev = await db.nextMarks.get(item.id)
    const mark: NextMark = {
      id: item.id,
      // 毎週買うものは、献立の材料と同じく週ごとの印にする（週が変わると未チェックに戻る）
      week: item.manual && !item.weekly ? MANUAL_WEEK : week,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      section: item.section,
      forRecipes: item.forRecipes,
      checked,
      checkedBy: checked ? by : null,
      checkedAt: checked ? now : null,
      createdAt: prev?.createdAt ?? now,
      manual: item.manual,
    }
    await db.nextMarks.put(mark)
    return payloadOf(mark)
  })
}

/* ---------- 手で足した品目（手動追加。毎週買うものも含む） ---------- */

export type NewNextItem = {
  name: string
  quantity: number | null
  unit: string
  section: SectionId
}

const unchecked = { checked: false, checkedBy: null, checkedAt: null }

/** 消す id と置く品目をまとめて書き、outbox に積む */
async function replaceMarks(removeIds: string[], puts: NextMark[]) {
  if (removeIds.length === 0 && puts.length === 0) return
  await db.transaction('rw', db.nextMarks, db.outbox, async () => {
    const now = Date.now()
    await db.nextMarks.bulkDelete(removeIds)
    await db.nextMarks.bulkPut(puts)
    await db.outbox.bulkAdd([
      ...removeIds.map((id) => ({
        opId: newId('op'),
        scope: opScope(),
        itemId: id,
        kind: 'delete' as const,
        payload: {},
        createdAt: now,
      })),
      ...puts.map((m) => ({
        opId: newId('op'),
        scope: opScope(),
        itemId: m.id,
        kind: 'add' as const,
        payload: payloadOf(m),
        createdAt: now,
      })),
    ])
  })
  requestSync()
}

/** 毎週の登録に付いた、週ごとの印（買った・その週は出さない） */
async function weekMarksOf(weeklyId: string): Promise<NextMark[]> {
  return db.nextMarks.where('id').startsWith(`${weeklyId}|`).toArray()
}

/**
 * 来週用に足す。weekly なら毎週買うものとして登録する。
 * 同じ名前がもう毎週に入っていれば、二重にせずその登録を書き換え、今週分は買っていない状態に戻す
 */
export async function addNextItem(input: NewNextItem, weekly = false): Promise<void> {
  rememberItemName(input.name, input.section)
  if (weekly) {
    const key = normalizeFoodName(input.name)
    const same = (await db.nextMarks.where('week').equals(WEEKLY).toArray()).find(
      (m) => normalizeFoodName(m.name) === key,
    )
    if (same) {
      const marks = await weekMarksOf(same.id)
      // 登録の中身は update で送る（サーバーは既存の行への add では、チェックの状態しか反映しない）
      await writeNext(same.id, 'update', async () => {
        await db.nextMarks.update(same.id, input)
        return input
      })
      await replaceMarks(
        marks.map((m) => m.id),
        [],
      )
      return
    }
  }
  const id = manualNextId(newId('s'))
  await replaceMarks(
    [],
    [
      {
        id: weekly ? toWeeklyId(id) : id,
        week: weekly ? WEEKLY : MANUAL_WEEK,
        ...input,
        forRecipes: [],
        ...unchecked,
        createdAt: Date.now(),
        manual: true,
      },
    ],
  )
}

/**
 * 手で足した品目を直す。id は画面の行の id（week はいま出している来週）。
 * 「毎週入れる」を切り替えたら、登録の形を入れ替える（買った印は引き継ぐ）
 */
export async function updateNextItem(
  id: string,
  week: string,
  input: NewNextItem,
  weekly: boolean,
): Promise<void> {
  const weeklyId = weeklyIdOf(id)
  const item = await db.nextMarks.get(weeklyId ?? id)
  if (!item?.manual) return
  rememberItemName(input.name, input.section)

  if (weekly === (weeklyId !== null)) {
    await writeNext(item.id, 'update', async () => {
      await db.nextMarks.update(item.id, input)
      return input
    })
    return
  }
  if (weekly) {
    const newWeeklyId = toWeeklyId(item.id)
    const next: NextMark = { ...item, ...input, id: newWeeklyId, week: WEEKLY, ...unchecked }
    const bought: NextMark = { ...item, ...input, id: weeklyMarkId(newWeeklyId, week), week }
    await replaceMarks([item.id], item.checked ? [next, bought] : [next])
    return
  }
  const marks = await weekMarksOf(item.id)
  const bought = marks.find((m) => m.id === weeklyMarkId(item.id, week) && m.checked)
  await replaceMarks(
    [item.id, ...marks.map((m) => m.id)],
    [
      {
        ...item,
        ...input,
        id: toManualId(item.id),
        week: MANUAL_WEEK,
        checked: Boolean(bought),
        checkedBy: bought?.checkedBy ?? null,
        checkedAt: bought?.checkedAt ?? null,
      },
    ],
  )
}

/**
 * 削除（手で足した品目だけ）。id は画面の行の id。毎週買うものは登録ごと消し、次の週からも出さない。
 * 戻り値を restoreNextItems に渡すと元に戻せる
 */
export async function deleteNextItem(id: string): Promise<NextMark[]> {
  const weeklyId = weeklyIdOf(id)
  const item = await db.nextMarks.get(weeklyId ?? id)
  if (!item?.manual) return []
  const removed = weeklyId ? [item, ...(await weekMarksOf(weeklyId))] : [item]
  await deleteMarks(removed)
  return removed
}

/**
 * 手で足した品目のうち、買ったものをまとめて消す（献立の材料の印は消さない）。
 * 毎週買うものは、その週だけ出さない（登録は残るので、次の週にまた並ぶ）。undo で元に戻せる
 */
export async function clearCheckedNextItems(
  week: string,
): Promise<{ count: number; undo: () => Promise<void> }> {
  const manual = (await db.nextMarks.where('week').equals(MANUAL_WEEK).toArray()).filter(
    (m) => m.checked,
  )
  const weekMarks = new Map(
    (await db.nextMarks.where('week').equals(week).toArray()).map((m) => [m.id, m]),
  )
  const hidden = (await db.nextMarks.where('week').equals(WEEKLY).toArray())
    .filter(
      (w) =>
        weekMarks.get(weeklyMarkId(w.id, week))?.checked &&
        !weekMarks.has(weeklyHiddenId(w.id, week)),
    )
    .map((w): NextMark => ({ ...w, id: weeklyHiddenId(w.id, week), week }))
  await replaceMarks(
    manual.map((m) => m.id),
    hidden,
  )
  return {
    count: manual.length + hidden.length,
    undo: () =>
      replaceMarks(
        hidden.map((m) => m.id),
        manual,
      ),
  }
}

export async function restoreNextItems(marks: NextMark[]) {
  await replaceMarks([], marks)
}

async function deleteMarks(marks: NextMark[]) {
  await replaceMarks(
    marks.map((m) => m.id),
    [],
  )
}

/**
 * 週が変わったら、前の週までの印を消す（来週用のリストは新しい来週の分に入れ替わる）。
 * 手で足した品目は、まだ買っていなければ残し、今週の月曜より前に買ったものだけを消す。
 * 毎週買うものは登録を残し、前の週の印だけが消える
 */
export async function pruneOldNextMarks(week: string) {
  const thisMonday = fromLocalDate(addDays(week, -7)).getTime()
  const old = await db.nextMarks.where('week').below(week).toArray()
  const staleManual = (await db.nextMarks.where('week').equals(MANUAL_WEEK).toArray()).filter((m) =>
    isStaleManual(m, thisMonday),
  )
  await deleteMarks([...old, ...staleManual])
}
