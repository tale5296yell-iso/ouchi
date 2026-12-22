import type { Ingredient } from '@/kondate/api/schema'
import type { PlannedEntry } from '@/kondate/lib/planIngredients'
import {
  buildNextList,
  isStaleManual,
  MANUAL_WEEK,
  manualNextId,
  markId,
  type NextMarkLike,
  nextIngredients,
  nextWeekStart,
  parseMarkId,
  toManualId,
  toWeeklyId,
  WEEKLY,
  weeklyHiddenId,
  weeklyIdOf,
  weeklyMarkId,
} from './nextWeekList'

const ing = (name: string, quantity: number | null, unit: string): Ingredient =>
  ({ name, quantity, unit, section: 'produce' }) as Ingredient

const entry = (date: string, name: string, ingredients: Ingredient[]): PlannedEntry => ({
  date,
  slot: 'dinner',
  recipe: { name, ingredients },
})

const mark = (week: string, name: string, checked: boolean): NextMarkLike => ({
  id: markId(week, name),
  week,
  name,
  quantity: 1,
  unit: '個',
  section: 'produce',
  forRecipes: ['カレー'],
  checked,
  checkedBy: checked ? 'm1' : null,
  checkedAt: checked ? 1 : null,
  createdAt: 1,
})

describe('来週用の買い物リスト', () => {
  it('旧材料と同じ名前でもレシピで指定した売り場を優先し、分量・登録元・購入状態を保つ', () => {
    const week = '2026-11-30'
    const old: Ingredient = { ...ing('うどん', 1, '玉'), section: 'bread' }
    const entries = [
      entry(week, '旧レシピ', [old]),
      entry('2026-12-01', '新レシピ', [{ ...old, aisle: 'chilled' }]),
      entry('2026-12-02', '別の料理', [{ ...old, aisle: 'staples' }]),
    ]
    const items = nextIngredients(entries, week)
    const rows = buildNextList(week, items, [mark(week, 'うどん', true)])
    expect(rows).toMatchObject([
      {
        section: 'chilled',
        checked: true,
        quantity: 3,
        forRecipes: ['旧レシピ', '新レシピ', '別の料理'],
      },
    ])
  })

  it('「来週」は今日から見た次の月曜から。日曜までは同じ来週で、月曜に切り替わる', () => {
    expect(nextWeekStart('2026-11-28')).toBe('2026-11-30') // 土
    expect(nextWeekStart('2026-11-29')).toBe('2026-11-30') // 日
    expect(nextWeekStart('2026-11-30')).toBe('2026-12-07') // 月
  })

  it('来週の献立の材料だけを集め、同じ名前はまとめる', () => {
    const entries = [
      entry('2026-11-29', '今週の料理', [ing('なす', 2, '本')]),
      entry('2026-11-30', 'カレー', [ing('玉ねぎ', 1, '個'), ing('にんじん', 1, '本')]),
      entry('2026-12-06', '肉じゃが', [ing('玉ねぎ', 2, '個')]),
      entry('2026-12-07', '再来週の料理', [ing('ピーマン', 3, '個')]),
    ]
    const items = nextIngredients(entries, '2026-11-30')
    expect(items.map((i) => i.name)).toEqual(['玉ねぎ', 'にんじん'])
    expect(items[0]).toMatchObject({ quantity: 3, forRecipes: ['カレー', '肉じゃが'] })
  })

  it('献立から外れた材料は、買った印があれば購入済みで残り、まだなら消える', () => {
    const week = '2026-11-30'
    const ingredients = nextIngredients(
      [entry('2026-11-30', 'カレー', [ing('玉ねぎ', 1, '個')])],
      week,
    )
    const rows = buildNextList(week, ingredients, [
      mark(week, '玉ねぎ', true),
      mark(week, 'にんじん', true), // 献立から外れたが買った
      mark(week, 'じゃがいも', false), // 献立から外れて、まだ買っていない
    ])
    expect(rows.map((r) => [r.name, r.checked, r.inPlan])).toEqual([
      ['玉ねぎ', true, true],
      ['にんじん', true, false],
    ])
  })

  it('前の週の印は使わない（週が変わったら入れ替わる）', () => {
    const ingredients = nextIngredients(
      [entry('2026-12-07', 'カレー', [ing('玉ねぎ', 1, '個')])],
      '2026-12-07',
    )
    const rows = buildNextList('2026-12-07', ingredients, [
      mark('2026-11-30', '玉ねぎ', true),
      mark('2026-11-30', 'にんじん', true),
    ])
    expect(rows.map((r) => [r.name, r.checked])).toEqual([['玉ねぎ', false]])
  })

  it('印の id から週を読める（どの端末でも同じ品目は同じ id）', () => {
    expect(markId('2026-11-30', 'ニンジン')).toBe(markId('2026-11-30', 'にんじん'))
    expect(parseMarkId(markId('2026-11-30', '玉ねぎ'))).toBe('2026-11-30')
    expect(parseMarkId('s_abc')).toBeNull()
    expect(parseMarkId(manualNextId('s_abc'))).toBe(MANUAL_WEEK)
  })

  it('手で足した品目は、献立の材料のあとに「手動追加」として並び、同じ名前でも別の行になる', () => {
    const week = '2026-11-30'
    const ingredients = nextIngredients(
      [entry('2026-11-30', 'カレー', [ing('玉ねぎ', 1, '個')])],
      week,
    )
    const manual = { ...mark(MANUAL_WEEK, '玉ねぎ', false), id: manualNextId('s1'), manual: true }
    const rows = buildNextList(week, ingredients, [], [manual])
    expect(rows.map((r) => [r.name, r.manual, r.forRecipes])).toEqual([
      ['玉ねぎ', false, ['カレー']],
      ['玉ねぎ', true, []],
    ])
  })

  it('週が変わったら、手で足した品目は今週の月曜より前に買った分だけを消す（買っていない分は残す）', () => {
    const monday = new Date(2026, 10, 30).getTime()
    const m = (checked: boolean, checkedAt: number | null) => ({
      ...mark(MANUAL_WEEK, '牛乳', checked),
      checkedAt,
    })
    expect(isStaleManual(m(true, monday - 1), monday)).toBe(true)
    expect(isStaleManual(m(true, monday + 1), monday)).toBe(false)
    expect(isStaleManual(m(false, null), monday)).toBe(false)
  })
})

describe('毎週買うもの', () => {
  const id = toWeeklyId(manualNextId('s-1'))
  const milk = { ...mark(WEEKLY, '牛乳', false), id, manual: true }
  const bought = (week: string) => ({
    ...mark(week, '牛乳', true),
    id: weeklyMarkId(id, week),
    manual: true,
  })

  it('どの週にも「毎週」として並び、買った印はその週だけに効く', () => {
    const marks = [bought('2026-12-14')]
    const row = (week: string) => buildNextList(week, [], marks, [], [milk])
    expect(row('2026-12-14')).toMatchObject([
      { name: '牛乳', manual: true, weekly: true, checked: true, checkedBy: 'm1' },
    ])
    // 次の週は、未チェックで1行だけ並ぶ
    expect(row('2026-12-21')).toMatchObject([{ name: '牛乳', weekly: true, checked: false }])
    expect(row('2026-12-21')).toHaveLength(1)
  })

  it('「購入済みを消す」で消した週だけ出さず、次の週にはまた並ぶ', () => {
    const week = '2026-12-14'
    const marks = [bought(week), { ...milk, id: weeklyHiddenId(id, week), week }]
    expect(buildNextList(week, [], marks, [], [milk])).toEqual([])
    expect(buildNextList('2026-12-21', [], marks, [], [milk])).toHaveLength(1)
  })

  it('登録を消したら、その週に買った印が残っていても出さない', () => {
    expect(buildNextList('2026-12-14', [], [bought('2026-12-14')], [], [])).toEqual([])
  })

  it('id から週と登録を読める', () => {
    expect(parseMarkId(id)).toBe(WEEKLY)
    expect(parseMarkId(weeklyMarkId(id, '2026-12-14'))).toBe('2026-12-14')
    expect(parseMarkId(weeklyHiddenId(id, '2026-12-14'))).toBe('2026-12-14')
    expect(weeklyIdOf(weeklyMarkId(id, '2026-12-14'))).toBe(id)
    expect(weeklyIdOf(manualNextId('s-1'))).toBeNull()
    expect(weeklyIdOf(markId('2026-12-14', '牛乳'))).toBeNull()
    expect(toManualId(id)).toBe(manualNextId('s-1'))
  })
})

describe('来週用の印の同期', () => {
  it('サーバーは list=next のまま保存し、同じ id の add はまとめる（二重にならない）', async () => {
    const { applyShoppingOp } = await import('./shoppingMerge')
    const id = markId('2026-11-30', '玉ねぎ')
    const payload = { list: 'next', name: '玉ねぎ', quantity: 1, unit: '個', section: 'produce' }
    const a = applyShoppingOp(
      null,
      {
        opId: 'o1',
        itemId: id,
        kind: 'add',
        payload: { ...payload, checked: true },
        createdAt: 10,
      },
      100,
    )
    expect(a?.list).toBe('next')
    const b = applyShoppingOp(
      a,
      {
        opId: 'o2',
        itemId: id,
        kind: 'add',
        payload: { ...payload, checked: false },
        createdAt: 20,
      },
      100,
    )
    expect(b).toMatchObject({ list: 'next', checked: false })
  })
})
