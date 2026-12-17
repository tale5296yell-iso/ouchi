import type {
  HomeData,
  MealChange,
  RecipeInput,
  RecipeWithNg,
  WeekPlan,
} from '@/kondate/api/schema'
import { addedDishes } from './kondate/plan'
import { api, invite, join, setup, setupFamily } from './test/login'

/*
 * 献立の API（K-2。docs/plans/kondate-merge.md の 4.7・4.12・4.13）
 * - NG が未確認の間は書き込めない
 * - 新しく入る料理がアレルギーに当たれば、移動・コピー・直接の呼び出しのどれでも全体を断る（移動元も消さない）
 * - 料理名だけのメモも、料理名で照合する
 * - 照合と保存の間に NG・材料が変わったら 409
 * - 別の家族の献立・レシピには届かない
 */

const egg: RecipeInput = {
  name: '親子丼',
  emoji: '🍳',
  minutes: 20,
  servings: 2,
  tags: [],
  rating: null,
  ingredients: [{ name: '卵', quantity: 3, unit: '個', section: 'dairy' }],
  steps: [],
  kidsNote: null,
  imported: false,
}
const tofu: RecipeInput = {
  ...egg,
  name: '湯豆腐',
  ingredients: [{ name: '豆腐', quantity: 1, unit: '丁', section: 'dairy' }],
}

const MON = '2026-12-14'
const TUE = '2026-12-15'

async function family({ confirmed = true } = {}) {
  const { env, db } = setup()
  const admin = await setupFamily(env)
  const spouse = (await join(env, await invite(env, admin))).cookie
  const familyId = (db.prepare('SELECT id FROM families').get() as { id: string }).id
  db.prepare(
    `INSERT INTO kondate_settings (family_id, enabled_at, ng_confirmed_at, version, created_at, updated_at)
     VALUES (?, 1, ?, 1, 1, 1)`,
  ).run(familyId, confirmed ? 1 : null)
  const add = async (r: RecipeInput) =>
    (await (await api(env, admin, '/kondate/recipes', 'POST', r)).json()) as RecipeWithNg
  const addNg = (name: string, severity: 'allergy' | 'dislike' = 'allergy') => {
    db.prepare(
      `INSERT INTO kondate_ng_foods (id, family_id, name, severity, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, 1, 1)`,
    ).run(`ng-${name}`, familyId, name, severity)
    db.prepare('UPDATE kondate_settings SET version = version + 1 WHERE family_id = ?').run(
      familyId,
    )
  }
  const change = (cookie: string, changes: MealChange[]) =>
    api(env, cookie, '/kondate/meal-changes', 'POST', { changes })
  const week = async (cookie = admin) =>
    (await (await api(env, cookie, `/kondate/weeks/${MON}`)).json()) as WeekPlan
  const names = async (date: string, slot: 'lunch' | 'dinner') => {
    const d = (await week()).days.find((x) => x.date === date)
    return d?.[slot].dishes.map((x) => x.recipe?.name ?? x.entry.freeText) ?? []
  }
  return { env, db, admin, spouse, familyId, add, addNg, change, week, names }
}

const code = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code

describe('献立の読み書き', () => {
  it('入れた献立が、家族の別の人の週とホームにも出て、取り消しの中身が返る', async () => {
    const f = await family()
    const r = await f.add(egg)
    const res = await f.change(f.admin, [
      { date: MON, slot: 'dinner', dishes: [{ recipeId: r.id, freeText: null }] },
    ])
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ previous: [{ date: MON, slot: 'dinner', dishes: [] }] })
    const w = await f.week(f.spouse)
    expect(w.days[0]?.dinner.dishes.map((d) => d.recipe?.name)).toEqual(['親子丼'])
    const home = (await (
      await api(f.env, f.spouse, `/kondate/home?date=${MON}`)
    ).json()) as HomeData
    expect(home.meals.find((m) => m.slot === 'dinner')?.dishes).toHaveLength(1)
    expect(home.weekPlannedCount).toBe(1)
  })

  it('1つの枠は4品まで', async () => {
    const f = await family()
    const dish = { recipeId: null, freeText: 'おにぎり' }
    const res = await f.change(f.admin, [
      { date: MON, slot: 'lunch', dishes: [dish, dish, dish, dish, dish] },
    ])
    expect(res.status).toBe(400)
  })

  it('NG が未確認の間は、どの書き込みも断る', async () => {
    const f = await family({ confirmed: false })
    const res = await f.change(f.admin, [
      { date: MON, slot: 'lunch', dishes: [{ recipeId: null, freeText: '外食' }] },
    ])
    expect(res.status).toBe(403)
    expect(await code(res)).toBe('ng_unconfirmed')
    // NG が1つでもあれば、確認済みと同じ扱い
    f.addNg('えび')
    expect(
      (
        await f.change(f.admin, [
          { date: MON, slot: 'lunch', dishes: [{ recipeId: null, freeText: '外食' }] },
        ])
      ).status,
    ).toBe(200)
  })
})

describe('アレルギーの照合（保存のとき）', () => {
  it('片方が卵を NG に足した後、古い画面からの移動・コピー・直接の追加はすべて断られ、移動元も残る', async () => {
    const f = await family()
    const r = await f.add(egg)
    await f.change(f.admin, [
      { date: MON, slot: 'dinner', dishes: [{ recipeId: r.id, freeText: null }] },
    ])
    f.addNg('卵')
    const dish = { recipeId: r.id, freeText: null }
    // 移動（移動元を空に、行き先に足す）
    const move = await f.change(f.spouse, [
      { date: MON, slot: 'dinner', dishes: [] },
      { date: TUE, slot: 'dinner', dishes: [dish] },
    ])
    expect(move.status).toBe(400)
    expect(await code(move)).toBe('allergy')
    // コピー
    expect((await f.change(f.spouse, [{ date: TUE, slot: 'lunch', dishes: [dish] }])).status).toBe(
      400,
    )
    // 古い形（entry）の直接の呼び出し
    expect((await f.change(f.spouse, [{ date: TUE, slot: 'lunch', entry: dish }])).status).toBe(400)
    expect(await f.names(MON, 'dinner')).toEqual(['親子丼'])
    expect(await f.names(TUE, 'dinner')).toEqual([])
    expect(await f.names(TUE, 'lunch')).toEqual([])
  })

  it('前から入っている料理は、NG が増えた後も外せ、同じ枠のほかの料理も並べ替えられる', async () => {
    const f = await family()
    const a = await f.add(egg)
    const b = await f.add(tofu)
    const both = [
      { recipeId: a.id, freeText: null },
      { recipeId: b.id, freeText: null },
    ]
    await f.change(f.admin, [{ date: MON, slot: 'dinner', dishes: both }])
    f.addNg('卵')
    // 並べ替え（同じ料理のまま）は通る
    expect(
      (await f.change(f.admin, [{ date: MON, slot: 'dinner', dishes: [...both].reverse() }]))
        .status,
    ).toBe(200)
    // 外すのは通る
    expect(
      (await f.change(f.admin, [{ date: MON, slot: 'dinner', dishes: [both[1] as never] }])).status,
    ).toBe(200)
    expect(await f.names(MON, 'dinner')).toEqual(['湯豆腐'])
  })

  it('苦手は注意だけで、入れられる', async () => {
    const f = await family()
    const r = await f.add(egg)
    f.addNg('卵', 'dislike')
    const res = await f.change(f.admin, [
      { date: MON, slot: 'lunch', dishes: [{ recipeId: r.id, freeText: null }] },
    ])
    expect(res.status).toBe(200)
    const w = await f.week()
    expect(w.days[0]?.lunch.dishes[0]?.ngMatches[0]?.severity).toBe('dislike')
  })

  it('料理名だけのメモも、料理名で照合する（直接の入力・レシピを消した後の表示）', async () => {
    const f = await family()
    f.addNg('えび')
    const res = await f.change(f.admin, [
      { date: MON, slot: 'lunch', dishes: [{ recipeId: null, freeText: 'えびフライ' }] },
    ])
    expect(res.status).toBe(400)
    expect(await code(res)).toBe('allergy')

    // レシピを消すと料理名のメモになり、表示でも照合される
    const r = await f.add(egg)
    await f.change(f.admin, [
      { date: TUE, slot: 'lunch', dishes: [{ recipeId: r.id, freeText: null }] },
    ])
    await api(f.env, f.admin, `/kondate/recipes/${r.id}`, 'DELETE')
    f.addNg('親子丼')
    const w = await f.week()
    const memo = w.days[1]?.lunch.dishes[0]
    expect(memo?.entry.freeText).toBe('親子丼')
    expect(memo?.ngMatches[0]?.severity).toBe('allergy')
  })

  it('照合の後、保存の前に NG・材料が変わったら 409 で全体を断る', async () => {
    const f = await family()
    const r = await f.add(tofu)
    // 保存の直前に別の端末が NG を足した、をまねる：版を照合のときと違う値にする
    const realBatch = f.env.DB.batch.bind(f.env.DB)
    f.env.DB.batch = async (stmts) => {
      f.db.prepare('UPDATE kondate_settings SET version = version + 1').run()
      return realBatch(stmts)
    }
    const res = await f.change(f.admin, [
      { date: MON, slot: 'lunch', dishes: [{ recipeId: r.id, freeText: null }] },
    ])
    f.env.DB.batch = realBatch
    expect(res.status).toBe(409)
    expect(await f.names(MON, 'lunch')).toEqual([])
  })
})

describe('ほかの端末との同時の変更', () => {
  it('古い画面（base）からの書き込みは、先に足された料理を消さずに 409', async () => {
    const f = await family()
    const a = { recipeId: null, freeText: 'カレー' }
    const b = { recipeId: null, freeText: 'サラダ' }
    const c = { recipeId: null, freeText: 'スープ' }
    // 夫が空の枠にカレーを足す（base は空）
    expect(
      (await f.change(f.admin, [{ date: MON, slot: 'dinner', dishes: [a], base: [] }])).status,
    ).toBe(200)
    // 妻の古い画面（まだ空に見えている）からサラダを足す
    const res = await f.change(f.spouse, [{ date: MON, slot: 'dinner', dishes: [b], base: [] }])
    expect(res.status).toBe(409)
    expect(await f.names(MON, 'dinner')).toEqual(['カレー'])
    // 読み直した画面からなら足せる
    expect(
      (await f.change(f.spouse, [{ date: MON, slot: 'dinner', dishes: [a, b], base: [a] }])).status,
    ).toBe(200)
    expect(await f.names(MON, 'dinner')).toEqual(['カレー', 'サラダ'])
    // 読んでから保存するまでの間に、ほかの端末が書いた場合も 409
    const realBatch = f.env.DB.batch.bind(f.env.DB)
    f.env.DB.batch = async (stmts) => {
      f.db
        .prepare(
          `INSERT INTO kondate_meal_entries (family_id, date, slot, position, free_text, updated_at)
           VALUES (?, '${MON}', 'dinner', 2, 'ごはん', 1)`,
        )
        .run(f.familyId)
      return realBatch(stmts)
    }
    const late = await f.change(f.admin, [
      { date: MON, slot: 'dinner', dishes: [a, b, c], base: [a, b] },
    ])
    f.env.DB.batch = realBatch
    expect(late.status).toBe(409)
    expect(await f.names(MON, 'dinner')).toEqual(['カレー', 'サラダ', 'ごはん'])
  })
})

describe('家族ごとの分け方', () => {
  it('別の家族のレシピは入れられず、別の家族の献立は見えない', async () => {
    const f = await family()
    f.db.exec(`
      INSERT INTO families VALUES ('f2', 'よその家', 'Asia/Tokyo', 0, 0);
      INSERT INTO kondate_recipes (id, family_id, name, emoji, minutes, created_at, updated_at)
        VALUES ('r-other', 'f2', 'よその料理', '🍲', 10, 1, 1);
      INSERT INTO kondate_meal_entries (family_id, date, slot, position, free_text, updated_at)
        VALUES ('f2', '${MON}', 'lunch', 0, 'よその献立', 1);
    `)
    const res = await f.change(f.admin, [
      { date: TUE, slot: 'lunch', dishes: [{ recipeId: 'r-other', freeText: null }] },
    ])
    expect(res.status).toBe(400)
    expect(await f.names(MON, 'lunch')).toEqual([])
    // 自分の家族の書き込みで、よその献立は消えない
    await f.change(f.admin, [{ date: MON, slot: 'lunch', dishes: [] }])
    const row = f.db
      .prepare("SELECT free_text FROM kondate_meal_entries WHERE family_id = 'f2'")
      .get()
    expect(row).toEqual({ free_text: 'よその献立' })
  })
})

describe('新しく入る料理の数え方', () => {
  const a = { recipeId: 'a', freeText: null }
  const b = { recipeId: 'b', freeText: null }
  it('並べ替え・外すだけなら無い、同じ料理を増やせば増えた分だけ', () => {
    expect(addedDishes([a, b], [b, a])).toEqual([])
    expect(addedDishes([a, b], [a])).toEqual([])
    expect(addedDishes([a], [a, a])).toEqual([a])
    expect(addedDishes([], [b])).toEqual([b])
  })
})
