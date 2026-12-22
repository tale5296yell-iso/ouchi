import { useLiveQuery } from 'dexie-react-hooks'
import type { ShoppingSectionId } from '@/kondate/api/schema'
import { addDays, fromLocalDate, startOfWeek, today } from '@/kondate/lib/date'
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
 * 「来週用」と「今週分」の買い物リストの、端末での読み書き（計算は lib/nextWeekList.ts）。
 * チェックは「買った」の印として Dexie に書き、outbox に積んで家族と共有する（サーバーでは list='next'）。
 * 手で足した品目（手動追加）も同じ表に置き、同じ流れで家族と共有する。
 * 献立から計算した材料は、オフラインの店でも見られるよう端末に写しを置く。
 */

const SNAPSHOT_KEY = 'kondate:next-list'
const EARLIER_KEY = 'kondate:current-list'

// week は材料を集計した初日。来週用は従来どおり月曜、今週分は今日から。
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

/** 読み込みの順番を問わず、後の週を従来の鍵に、前の週を別の鍵に置く。 */
export function saveNextSnapshot(week: string, items: NextIngredient[], from = week) {
  if (startOfWeek(from) !== week) return
  const snapshot: Snapshot = { week: from, items }
  const last = readJson<Snapshot>(SNAPSHOT_KEY)
  if (last && last.week > addDays(week, 6)) {
    writeJson(EARLIER_KEY, snapshot)
    return
  }
  // 月曜に来週の献立が先に読めても、先週保存した今週分（旧版を含む）を残す。
  if (last && last.week < week && last.week >= addDays(week, -7)) writeJson(EARLIER_KEY, last)
  writeJson(SNAPSHOT_KEY, snapshot)
}

/** 前日までの材料を含む写しは、そのまま今日からの分として見せない。 */
export function loadNextSnapshot(week: string, from = week): NextIngredient[] | null {
  if (startOfWeek(from) !== week) return null
  for (const key of [SNAPSHOT_KEY, EARLIER_KEY]) {
    const s = readJson<Snapshot>(key)
    if (s?.week === from && Array.isArray(s.items)) return s.items
  }
  return null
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
  section: ShoppingSectionId
}

const unchecked = { checked: false, checkedBy: null, checkedAt: null }

/** 消す id と置く品目をまとめて書き、outbox に積む */
async function replaceMarks(removeIds: string[], puts: NextMark[], inheritSection = false) {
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
        // 毎週の切り替えで売り場を操作していなければ、同期先で移行元を引き継ぐ。
        payload: inheritSection ? { ...payloadOf(m), inheritSection: true } : payloadOf(m),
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
 * 週をまたいで共通の品目を足す。weekly なら毎週買うものとして登録する。
 * 同じ名前がもう毎週に入っていれば、登録は書き換え、表示中の週だけ買っていない状態に戻す。
 */
export async function addNextItem(
  input: NewNextItem,
  weekly = false,
  week = nextWeekStart(today()),
): Promise<void> {
  rememberItemName(input.name, input.section)
  if (weekly) {
    const key = normalizeFoodName(input.name)
    const same = (await db.nextMarks.where('week').equals(WEEKLY).toArray()).find(
      (m) => normalizeFoodName(m.name) === key,
    )
    if (same) {
      const marks = (await weekMarksOf(same.id)).filter((m) => m.week === week)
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
 * 手で足した品目を直す。id は画面の行の id（week は表示している週）。
 * 「毎週入れる」を切り替えたら、登録の形を入れ替える（買った印は引き継ぐ）
 */
export async function updateNextItem(
  id: string,
  week: string,
  input: Omit<NewNextItem, 'section'> & { section?: ShoppingSectionId },
  weekly: boolean,
): Promise<void> {
  const weeklyId = weeklyIdOf(id)
  const item = await db.nextMarks.get(weeklyId ?? id)
  if (!item?.manual) return
  rememberItemName(input.name, input.section ?? item.section)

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
    await replaceMarks([item.id], item.checked ? [next, bought] : [next], !input.section)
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
    !input.section,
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
 * 来週の月曜を基準に、今週と来週の購入・非表示の印を残し、先週以前の印を消す。
 * 手で足した品目は、まだ買っていなければ残し、今週の月曜より前に買ったものだけを消す。
 * 毎週買うものは登録を残し、前の週の印だけが消える
 */
export async function pruneOldNextMarks(nextMonday: string) {
  const monday = addDays(nextMonday, -7)
  const thisMonday = fromLocalDate(monday).getTime()
  const old = await db.nextMarks.where('week').below(monday).toArray()
  const staleManual = (await db.nextMarks.where('week').equals(MANUAL_WEEK).toArray()).filter((m) =>
    isStaleManual(m, thisMonday),
  )
  await deleteMarks([...old, ...staleManual])
}
