import { fromLocalDate } from '@/kondate/lib/date'
import {
  buildNextList,
  MANUAL_WEEK,
  manualNextId,
  markId,
  WEEKLY,
  weeklyHiddenId,
  weeklyMarkId,
} from '@/kondate/lib/nextWeekList'
import { writeJson } from '@/kondate/lib/storage'
import { setScope, wipeKondateDevice } from '@/kondate/scope'
import { db, type NextMark, openKondateDb } from './index'
import {
  addNextItem,
  loadNextSnapshot,
  nextListNames,
  pruneOldNextMarks,
  saveNextSnapshot,
  setNextChecked,
} from './nextWeek'

vi.mock('./sync', () => ({ requestSync: vi.fn() }))

const scope = { userId: 'u1', memberId: 'm1', familyId: 'f1' }
const last = '2026-12-21'
const current = '2026-12-28'
const next = '2027-01-04'
const boundary = fromLocalDate(current).getTime()
const milk = { name: '牛乳', quantity: 2, unit: '本', section: 'dairy' as const }
const staples = 'next|w|milk'

function mark(week: string, id: string, bought: number | null = boundary - 1): NextMark {
  return {
    ...milk,
    id,
    week,
    manual: week === MANUAL_WEEK || id.startsWith('next|w|'),
    forRecipes: [],
    checked: bought !== null,
    checkedAt: bought,
    checkedBy: bought === null ? null : 'm1',
    createdAt: boundary - 100,
  }
}

beforeEach(() => {
  setScope(scope)
  openKondateDb(scope)
})
afterEach(async () => {
  vi.useRealTimers()
  await wipeKondateDevice()
})

describe('今週分と来週用の買い物', () => {
  it('月曜になっても今週の購入・非表示と未購入の手動追加を残し、古い印だけ削除を送る', async () => {
    const rows = (week: string) => [
      mark(week, markId(week, '牛乳')),
      mark(week, weeklyMarkId(staples, week)),
      mark(week, weeklyHiddenId(staples, week), null),
    ]
    const expired = [...rows(last), mark(MANUAL_WEEK, manualNextId('expired'))]
    const keep = [
      ...rows(current),
      ...rows(next),
      mark(WEEKLY, staples, null),
      mark(MANUAL_WEEK, manualNextId('pending'), null),
      mark(MANUAL_WEEK, manualNextId('monday'), boundary),
    ]
    await db.nextMarks.bulkPut([...expired, ...keep])
    await pruneOldNextMarks(next)
    await pruneOldNextMarks(next)
    expect((await db.nextMarks.toArray()).map((m) => m.id).sort()).toEqual(
      keep.map((m) => m.id).sort(),
    )
    const ops = await db.outbox.toArray()
    expect(ops.every((op) => op.kind === 'delete')).toBe(true)
    expect(ops.map((op) => op.itemId).sort()).toEqual(expired.map((m) => m.id).sort())
  })

  it('手動追加は両週で共通、毎週の印はチェックした週だけに反映する', async () => {
    await addNextItem({ ...milk, name: '洗剤', section: 'household' })
    await addNextItem(milk, true, current)
    async function read(week: string) {
      const rows = (w: string) => db.nextMarks.where('week').equals(w).toArray()
      return buildNextList(week, [], await rows(week), await rows(MANUAL_WEEK), await rows(WEEKLY))
    }
    for (const item of await read(current)) await setNextChecked(current, item, true, 'm1')
    const states = async (week: string) =>
      Object.fromEntries((await read(week)).map((i) => [i.name, i.checked]))
    expect(await states(current)).toEqual({ 洗剤: true, 牛乳: true })
    expect(await states(next)).toEqual({ 洗剤: true, 牛乳: false })
  })

  it.each([
    [current, next],
    [next, current],
  ])('毎週品目の再追加で %s の印だけを外し、%s の印は保持する', async (shown, other) => {
    const marks = (week: string) => [
      mark(week, weeklyMarkId(staples, week)),
      mark(week, weeklyHiddenId(staples, week), null),
    ]
    await db.nextMarks.bulkPut([mark(WEEKLY, staples, null), ...marks(current), ...marks(next)])
    await addNextItem({ ...milk, quantity: 3 }, true, shown)
    expect(await db.nextMarks.get(staples)).toMatchObject({ quantity: 3 })
    expect(await db.nextMarks.where('week').equals(shown).count()).toBe(0)
    expect(await db.nextMarks.where('week').equals(other).toArray()).toEqual(marks(other))
    expect((await db.outbox.toArray()).some((op) => op.itemId.includes(other))).toBe(false)
  })

  it('旧版の写しも月曜に利用でき、来週が先に読めても区別し、AIには来週の名前だけ渡す', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(boundary)
    const food = { ...milk, forRecipes: ['シチュー'] }
    writeJson('kondate:next-list', { week: current, items: [food] })
    expect(loadNextSnapshot(current)).toEqual([food])
    expect(nextListNames()).toEqual([])
    saveNextSnapshot(next, [{ ...food, name: 'バター' }])
    expect(loadNextSnapshot(current)).toEqual([food])
    expect(nextListNames()).toEqual(['バター'])
    expect(loadNextSnapshot(current, '2026-12-29')).toBeNull()
    saveNextSnapshot(current, [], '2026-12-29')
    expect(loadNextSnapshot(current, '2026-12-29')).toEqual([])
    expect(loadNextSnapshot(current, '2026-12-30')).toBeNull()
    expect(nextListNames()).toEqual(['バター'])
    setScope({ ...scope, memberId: 'm2' })
    expect(loadNextSnapshot(next)).toBeNull()
    expect(loadNextSnapshot(current, '2026-12-29')).toBeNull()
  })

  it('今週の残りだけを最初に保存しても、年をまたぐ来週用と混ざらない', () => {
    const food = { ...milk, forRecipes: ['グラタン'] }
    saveNextSnapshot(current, [food], '2027-01-03')
    saveNextSnapshot(next, [])
    expect(loadNextSnapshot(current, '2027-01-03')).toEqual([food])
    expect(loadNextSnapshot(next)).toEqual([])
    expect(loadNextSnapshot(current)).toBeNull()
  })
})
