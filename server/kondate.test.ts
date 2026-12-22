import type { RecipeInput, RecipeWithNg } from '@/kondate/api/schema'
import { api, invite, join, setup, setupFamily } from './test/login'

/*
 * こんだての API（K-1。docs/plans/kondate-merge.md の 4.7・4.10・4.13）
 * - 利用開始の印が立つまで、読み書きとも断る
 * - 別の家族のレシピは読めない・変えられない・消せない
 * - NG の照合はサーバーで行い、結果を付けて返す
 */

const egg: RecipeInput = {
  name: '親子丼',
  emoji: '🍳',
  minutes: 20,
  servings: 2,
  tags: [],
  rating: null,
  ingredients: [
    { name: '鶏もも肉', quantity: 200, unit: 'g', section: 'meat' },
    { name: '卵', quantity: 3, unit: '個', section: 'dairy' },
  ],
  steps: ['煮る'],
  kidsNote: null,
  imported: false,
}

async function family() {
  const { env, db } = setup()
  const admin = await setupFamily(env)
  const familyId = (db.prepare('SELECT id FROM families').get() as { id: string }).id
  const open = () =>
    db
      .prepare(
        `INSERT INTO kondate_settings (family_id, enabled_at, version, created_at, updated_at)
         VALUES (?, 1, 1, 1, 1)`,
      )
      .run(familyId)
  return { env, db, admin, familyId, open }
}

const version = (db: ReturnType<typeof setup>['db'], familyId: string) =>
  (
    db.prepare('SELECT version FROM kondate_settings WHERE family_id = ?').get(familyId) as {
      version: number
    }
  ).version

describe('こんだての利用開始', () => {
  it('印が無い家族は、状態だけ読め、レシピは読み書きとも断られる', async () => {
    const { env, admin } = await family()
    const st = await api(env, admin, '/kondate/status')
    expect(st.status).toBe(200)
    expect(await st.json()).toEqual({ enabled: false, ngConfirmed: false })
    for (const [path, method, body] of [
      ['/kondate/recipes', 'GET', undefined],
      ['/kondate/recipes', 'POST', egg],
      ['/kondate/recipes/r-1', 'PUT', egg],
      ['/kondate/recipes/r-1', 'DELETE', undefined],
      ['/kondate/household', 'GET', undefined],
    ] as const) {
      const res = await api(env, admin, path, method, body)
      expect(res.status, `${method} ${path}`).toBe(403)
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('kondate_closed')
    }
  })

  it('ログインしていなければ 401', async () => {
    const { env } = await family()
    expect((await api(env, '', '/kondate/status')).status).toBe(401)
    expect((await api(env, '', '/kondate/recipes')).status).toBe(401)
  })

  it('印が立つと使える', async () => {
    const { env, admin, open } = await family()
    open()
    expect(await (await api(env, admin, '/kondate/status')).json()).toEqual({
      enabled: true,
      ngConfirmed: false,
    })
    expect((await api(env, admin, '/kondate/recipes')).status).toBe(200)
  })
})

describe('レシピ', () => {
  it('同名の材料の先頭を旧版で消した場合も、残した行の売り場を引き継ぐ', async () => {
    const { env, admin, open } = await family()
    open()
    const first = { name: 'うどん', quantity: 1, unit: '玉', section: 'dairy', aisle: 'chilled' }
    const second = { ...first, quantity: 2, section: 'frozen', aisle: 'freezer' }
    const saved = (await (
      await api(env, admin, '/kondate/recipes', 'POST', { ...egg, ingredients: [first, second] })
    ).json()) as RecipeWithNg
    const res = await api(env, admin, `/kondate/recipes/${saved.id}`, 'PUT', {
      ...egg,
      ingredients: [{ ...second, aisle: undefined }],
    })
    expect(((await res.json()) as RecipeWithNg).ingredients).toEqual([second])
  })

  it.each([true, false])(
    '家族が先に変更した売り場を数量更新で巻き戻さない（編集開始時の控えあり %s）',
    async (modern) => {
      const { env, admin, open } = await family()
      open()
      const first = { name: 'うどん', quantity: 1, unit: '玉', section: 'dairy', aisle: 'chilled' }
      const second = { ...first, section: 'frozen', aisle: 'freezer' }
      const saved = (await (
        await api(env, admin, '/kondate/recipes', 'POST', { ...egg, ingredients: [first] })
      ).json()) as RecipeWithNg
      const path = `/kondate/recipes/${saved.id}`
      const input = { ...egg, baseIngredients: saved.ingredients }
      expect((await api(env, admin, path, 'PUT', { ...input, ingredients: [second] })).status).toBe(
        200,
      )
      const res = await api(env, admin, path, 'PUT', {
        // 旧チャットは確認用の案を売り場ごとそのまま送り返す。
        ...(modern ? input : egg),
        ingredients: [{ ...first, quantity: 2 }],
      })
      expect(res.status).toBe(409)
      expect(await (await api(env, admin, '/kondate/recipes')).json()).toMatchObject([
        { ingredients: [second] },
      ])
    },
  )

  it('旧画面で数量を編集しても同じ材料の新売り場を失わず、別の材料には継承しない', async () => {
    const { env, admin, open } = await family()
    open()
    const ingredients = [
      { name: 'うどん', quantity: 1, unit: '玉', section: 'bread', aisle: 'chilled' },
      { name: 'チョコ', quantity: 2, unit: '枚', section: 'pantry', aisle: 'snacks' },
    ]
    const saved = (await (
      await api(env, admin, '/kondate/recipes', 'POST', { ...egg, ingredients })
    ).json()) as RecipeWithNg
    expect(saved.ingredients).toEqual(ingredients)
    const res = await api(env, admin, `/kondate/recipes/${saved.id}`, 'PUT', {
      ...egg,
      ingredients: [
        { name: '海苔', quantity: 1, unit: '枚', section: 'pantry' },
        { name: 'うどん', quantity: 3, unit: '玉', section: 'bread' },
      ],
    })
    expect(((await res.json()) as RecipeWithNg).ingredients).toEqual([
      { name: '海苔', quantity: 1, unit: '枚', section: 'pantry' },
      { ...ingredients[0], quantity: 3 },
    ])
    const bad = await api(env, admin, `/kondate/recipes/${saved.id}`, 'PUT', {
      ...egg,
      ingredients: [{ ...ingredients[0], aisle: 'unknown' }],
    })
    expect(bad.status).toBe(400)
  })

  it('登録・一覧・書き換え・削除ができ、家族の別の人にも見える', async () => {
    const { env, db, admin, familyId, open } = await family()
    open()
    const spouse = (await join(env, await invite(env, admin))).cookie
    const res = await api(env, admin, '/kondate/recipes', 'POST', egg)
    expect(res.status).toBe(201)
    const saved = (await res.json()) as RecipeWithNg
    expect(saved.name).toBe('親子丼')
    expect(saved.servings).toBe(2)
    expect(saved.ingredients).toHaveLength(2)

    const list = (await (await api(env, spouse, '/kondate/recipes')).json()) as RecipeWithNg[]
    expect(list.map((r) => r.id)).toEqual([saved.id])
    expect(list[0]?.useCount).toBe(0)

    const v = version(db, familyId)
    const put = await api(env, spouse, `/kondate/recipes/${saved.id}`, 'PUT', {
      ...egg,
      name: 'たまご丼',
      servings: null,
    })
    expect(put.status).toBe(200)
    const updated = (await put.json()) as RecipeWithNg
    expect(updated.name).toBe('たまご丼')
    // 何人前の null は今の値のまま
    expect(updated.servings).toBe(2)
    // 材料が変わりうる書き込みで、版が必ず進む
    expect(version(db, familyId)).toBe(v + 1)

    expect((await api(env, admin, `/kondate/recipes/${saved.id}`, 'DELETE')).status).toBe(200)
    expect(await (await api(env, admin, '/kondate/recipes')).json()).toEqual([])
    expect(version(db, familyId)).toBe(v + 2)
  })

  it('削除すると、献立に入っていた分は料理名のメモになる', async () => {
    const { env, db, admin, familyId, open } = await family()
    open()
    const saved = (await (
      await api(env, admin, '/kondate/recipes', 'POST', egg)
    ).json()) as RecipeWithNg
    db.prepare(
      `INSERT INTO kondate_meal_entries (family_id, date, slot, position, recipe_id, updated_at)
       VALUES (?, '2026-12-17', 'dinner', 0, ?, 1)`,
    ).run(familyId, saved.id)
    const list = (await (await api(env, admin, '/kondate/recipes')).json()) as RecipeWithNg[]
    expect(list[0]?.useCount).toBe(1)
    await api(env, admin, `/kondate/recipes/${saved.id}`, 'DELETE')
    expect(
      db.prepare('SELECT recipe_id, free_text FROM kondate_meal_entries').get() as object,
    ).toEqual({ recipe_id: null, free_text: '親子丼' })
  })

  it('NG の照合はサーバーで行い、アレルギーの材料を返す', async () => {
    const { env, db, admin, familyId, open } = await family()
    open()
    db.prepare(
      `INSERT INTO kondate_ng_foods (id, family_id, name, severity, sort_order, created_at, updated_at)
       VALUES ('n1', ?, 'たまご', 'allergy', 0, 1, 1), ('n2', ?, '鶏肉', 'dislike', 1, 1, 1)`,
    ).run(familyId, familyId)
    const saved = (await (
      await api(env, admin, '/kondate/recipes', 'POST', egg)
    ).json()) as RecipeWithNg
    expect(saved.ngMatches.map((m) => [m.ngName, m.severity, m.ingredientName])).toEqual([
      ['たまご', 'allergy', '卵'],
      ['鶏肉', 'dislike', '鶏もも肉'],
    ])
    const hh = (await (await api(env, admin, '/kondate/household')).json()) as {
      ngFoods: unknown[]
      memberCount: number
    }
    expect(hh.ngFoods).toHaveLength(2)
    expect(hh.memberCount).toBe(1)
  })

  it('別の家族のレシピは読めない・変えられない・消せない', async () => {
    const { env, db, admin, open } = await family()
    open()
    db.exec(`
      INSERT INTO families VALUES ('f2', 'よその家', 'Asia/Tokyo', 0, 0);
      INSERT INTO kondate_settings (family_id, enabled_at, version, created_at, updated_at)
        VALUES ('f2', 1, 1, 1, 1);
      INSERT INTO kondate_recipes (id, family_id, name, emoji, minutes, created_at, updated_at)
        VALUES ('r-other', 'f2', 'よその料理', '🍲', 10, 1, 1);
    `)
    expect(await (await api(env, admin, '/kondate/recipes')).json()).toEqual([])
    expect((await api(env, admin, '/kondate/recipes/r-other', 'PUT', egg)).status).toBe(404)
    expect((await api(env, admin, '/kondate/recipes/r-other', 'DELETE')).status).toBe(404)
    const row = db.prepare("SELECT name, family_id FROM kondate_recipes WHERE id = 'r-other'").get()
    expect(row).toEqual({ name: 'よその料理', family_id: 'f2' })
    // 別の家族の版は進まない
    expect(version(db, 'f2')).toBe(1)
  })

  it('お気に入りはタグだけを変え、先に保存された材料を古い内容で戻さない', async () => {
    const { env, admin, open } = await family()
    open()
    const saved = (await (
      await api(env, admin, '/kondate/recipes', 'POST', egg)
    ).json()) as RecipeWithNg
    await api(env, admin, `/kondate/recipes/${saved.id}`, 'PUT', {
      ...egg,
      ingredients: [{ name: '豆腐', quantity: 1, unit: '丁', section: 'dairy' }],
    })
    const res = await api(env, admin, `/kondate/recipes/${saved.id}/favorite`, 'PATCH', {
      on: true,
    })
    expect(res.status).toBe(200)
    const fav = (await res.json()) as RecipeWithNg
    expect(fav.tags).toContain('お気に入り')
    expect(fav.ingredients.map((i) => i.name)).toEqual(['豆腐'])
    const off = (await (
      await api(env, admin, `/kondate/recipes/${saved.id}/favorite`, 'PATCH', { on: false })
    ).json()) as RecipeWithNg
    expect(off.tags).not.toContain('お気に入り')
    expect(
      (await api(env, admin, '/kondate/recipes/r-none/favorite', 'PATCH', { on: true })).status,
    ).toBe(404)
  })

  it('おかしな中身は 400', async () => {
    const { env, admin, open } = await family()
    open()
    expect((await api(env, admin, '/kondate/recipes', 'POST', { name: 'x' })).status).toBe(400)
    expect((await api(env, admin, '/kondate/recipes', 'POST', { ...egg, name: '  ' })).status).toBe(
      400,
    )
    expect(
      (await api(env, admin, '/kondate/recipes', 'POST', { ...egg, name: 'あ'.repeat(101) }))
        .status,
    ).toBe(400)
  })
})
