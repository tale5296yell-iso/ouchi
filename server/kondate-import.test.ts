import { readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import {
  actual,
  actualQueries,
  buildSql,
  compare,
  expected,
  type ImportInput,
  readOld,
  rollbackSql,
} from './kondate/import/import'
import { migratedSqlite } from './test/d1'

/*
 * 移し替えの台本（K-5。docs/plans/kondate-merge.md の 5章の「見本での失敗試験」）
 * - 見本の旧データを入れて照合が通る
 * - 途中で止めた後の再実行で重複しない
 * - 既存の予定・Todo などは変わらない
 * - 件数を変えずに値だけ壊すと、照合で止まる
 * - 対応表に無い家族がいれば止まる
 * - 取込の ID で入れた行だけを戻せる（後から変わった年齢は戻さない）
 */

const OLD_SCHEMA = readFileSync(
  path.resolve(import.meta.dirname, 'kondate/import/old-schema.sql'),
  'utf8',
)
const NOW = 1_800_000_000

function oldDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(OLD_SCHEMA)
  db.exec(`
    INSERT INTO household VALUES (1, 'save', 0, 1, 1700000000000);
    INSERT INTO members VALUES ('om-1', 'いそ', 'adult', NULL, 'indigo', 0);
    INSERT INTO members VALUES ('om-2', 'はな', 'adult', NULL, 'plum', 1);
    INSERT INTO members VALUES ('om-3', 'こども', 'child', 6, 'teal', 2);
    INSERT INTO ngFoods VALUES ('ng-1', '卵', 'allergy', 0);
    INSERT INTO ngFoods VALUES ('ng-2', 'ピーマン', 'dislike', 1);
    INSERT INTO recipes (id, name, emoji, minutes, servings, tags, rating, ingredients, steps, kidsNote, imported, createdAt) VALUES ('r-1', '親子丼', '🍳', 20, 2, '["お気に入り"]', 'good',
      '[{"name":"鶏もも肉","quantity":200,"unit":"g","section":"meat"},{"name":"卵","quantity":3,"unit":"個","section":"dairy"}]',
      '["煮る","のせる"]', '子どもは小さく', 0, 1700000000123);
    INSERT INTO recipes (id, name, emoji, minutes, servings, tags, rating, ingredients, steps, kidsNote, imported, createdAt) VALUES ('r-2', 'それは''料理''', '🍲', 10, NULL, '[]', NULL, '[]', '[]', NULL, 1, 1700000001000);
    INSERT INTO mealEntries VALUES ('2026-12-14', 'dinner', 0, 'r-1', NULL, 1700000000000);
    INSERT INTO mealEntries VALUES ('2026-12-14', 'dinner', 1, NULL, '味噌汁', 1700000000000);
    INSERT INTO shoppingItems (id, list, name, quantity, unit, section, forRecipes, manual, checked, checkedBy, checkedAt, createdAt, checkClock, fieldsClock, deletedAt, seq) VALUES ('s-1', 'buy', '牛乳', 2, '本', 'dairy', '[]', 1, 1, 'om-2', 1700000000500, 1700000000001, 1700000000500, 1700000000001, NULL, 7);
    INSERT INTO shoppingItems (id, list, name, quantity, unit, section, forRecipes, manual, checked, checkedBy, checkedAt, createdAt, checkClock, fieldsClock, deletedAt, seq) VALUES ('s-2', 'home', '米', 5, 'kg', 'bread', '[]', 1, 0, NULL, NULL, 1700000000002, 1700000000002, 1700000000002, NULL, 8);
    INSERT INTO shoppingItems (id, list, name, quantity, unit, section, forRecipes, manual, checked, checkedBy, checkedAt, createdAt, checkClock, fieldsClock, deletedAt, seq) VALUES ('next|w|牛乳', 'next', '牛乳', 1, '本', 'dairy', '[]', 1, 0, NULL, NULL, 1700000000003, 1700000000003, 1700000000003, 1700000000900, 9);
    INSERT INTO counters VALUES ('shop', 9);
    INSERT INTO counters VALUES ('recipesSeeded', 1);
    INSERT INTO aiCalls VALUES ('ai-1', 'chat', 'claude-opus-5-5', 'done', 100, 100, 3.5, '2026-12', 1700000000000, NULL, 900);
    INSERT INTO aiCalls VALUES ('ai-2', 'parse', 'claude-opus-5-5', 'failed', 0, 0, 0, '2026-12', 1700000000000, 'x', 10);
    INSERT INTO loginAttempts (ip, at) VALUES ('1.2.3.4', 1);
  `)
  return db
}

function target() {
  const db = migratedSqlite()
  db.exec(`
    INSERT INTO families VALUES ('f1', 'いその家', 'Asia/Tokyo', 0, 0);
    INSERT INTO users (id, google_sub, email, display_name, created_at, updated_at)
      VALUES ('u1', 'local:u1', '', 'いそ', 0, 0), ('u2', 'local:u2', '', 'はな', 0, 0);
    INSERT INTO members (id, family_id, user_id, role, display_name, color, short_label, created_at, updated_at) VALUES
      ('m-1', 'f1', 'u1', 'admin', 'いそ', '#3a7bd5', 'い', 0, 0),
      ('m-2', 'f1', 'u2', 'adult', 'はな', '#e0607e', 'は', 0, 0),
      ('m-3', 'f1', NULL, 'child', 'こども', '#2a9d8f', 'こ', 0, 0);
    INSERT INTO events (id, family_id, owner_user_id, visibility, title, start_at, end_at, created_at, updated_at)
      VALUES ('e1', 'f1', 'u1', 'full', 'スイミング', 100, 200, 0, 0);
  `)
  return db
}

const rowsOf = (db: DatabaseSync) => (sql: string) =>
  db.prepare(sql).all() as Array<Record<string, unknown>>

function inputFor(old: DatabaseSync, over: Partial<ImportInput> = {}): ImportInput {
  return {
    data: readOld(rowsOf(old)),
    familyId: 'f1',
    memberMap: { 'om-1': 'm-1', 'om-2': 'm-2', 'om-3': 'm-3' },
    importId: 'imp-1',
    exportRef: 'r2://ouchi-private/kondate-export-test.sql',
    now: NOW,
    targetMembers: [
      { id: 'm-1', role: 'admin' },
      { id: 'm-2', role: 'adult' },
      { id: 'm-3', role: 'child' },
    ],
    ...over,
  }
}

function run(db: DatabaseSync, sql: string[]) {
  for (const s of sql) db.exec(s)
}

function verify(db: DatabaseSync, input: ImportInput) {
  const q = actualQueries(input.familyId)
  const rows = Object.fromEntries(
    Object.entries(q).map(([k, sql]) => [k, rowsOf(db)(sql)]),
  ) as Parameters<typeof actual>[0]
  return compare(expected(input), actual(rows))
}

const count = (db: DatabaseSync, table: string) =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

describe('移し替えの台本', () => {
  it('見本の旧データを入れると照合が通り、こんだて機能は閉じたまま', () => {
    const input = inputFor(oldDb())
    const db = target()
    run(db, buildSql(input))
    expect(verify(db, input)).toEqual([])
    const s = db.prepare("SELECT enabled_at FROM kondate_settings WHERE family_id = 'f1'").get()
    expect(s).toEqual({ enabled_at: null })
    // チェックした人は対応表で付け替える
    const milk = db
      .prepare("SELECT checked_by_member_id AS by FROM kondate_shopping_items WHERE id = 's-1'")
      .get()
    expect(milk).toEqual({ by: 'm-2' })
    // 子どもの年齢
    expect(db.prepare("SELECT age FROM members WHERE id = 'm-3'").get()).toEqual({ age: 6 })
    // 通し番号は移した最大の番号から
    expect(db.prepare("SELECT v FROM kondate_counters WHERE family_id = 'f1'").get()).toEqual({
      v: 9,
    })
  })

  it('途中で止めた後の再実行でも重複せず、既存の予定は変わらない', () => {
    const input = inputFor(oldDb())
    const db = target()
    const sql = buildSql(input)
    const eventBefore = db.prepare('SELECT * FROM events').all()
    run(db, sql.slice(0, Math.floor(sql.length / 2)))
    run(db, sql)
    run(db, sql)
    expect(verify(db, input)).toEqual([])
    expect(count(db, 'kondate_recipes')).toBe(2)
    expect(count(db, 'kondate_shopping_items')).toBe(3)
    expect(count(db, 'kondate_import_rows')).toBeGreaterThan(0)
    expect(db.prepare('SELECT * FROM events').all()).toEqual(eventBefore)
    expect(count(db, 'members')).toBe(3)
  })

  it('件数を変えずに値だけ壊すと（材料から卵が抜ける・数量が空になる）、照合で止まる', () => {
    const input = inputFor(oldDb())
    const db = target()
    run(db, buildSql(input))
    db.exec(
      `UPDATE kondate_recipes SET ingredients = '[{"name":"鶏もも肉","quantity":200,"unit":"g","section":"meat"}]' WHERE id = 'r-1'`,
    )
    db.exec("UPDATE kondate_shopping_items SET quantity = NULL WHERE id = 's-1'")
    const bad = verify(db, input)
    expect(bad.some((b) => b.startsWith('recipes の値が違う'))).toBe(true)
    expect(bad.some((b) => b.startsWith('shopping の値が違う'))).toBe(true)
  })

  it('NG の重さ・AI の月の額が違っても止まる', () => {
    const input = inputFor(oldDb())
    const db = target()
    run(db, buildSql(input))
    db.exec("UPDATE kondate_ng_foods SET severity = 'dislike' WHERE id = 'ng-1'")
    db.exec("UPDATE kondate_ai_calls SET cost_yen = 0 WHERE id = 'ai-1'")
    const bad = verify(db, input)
    expect(bad.some((b) => b.startsWith('ngFoods の値が違う'))).toBe(true)
    expect(bad.some((b) => b.startsWith('AI の月ごとの額'))).toBe(true)
  })

  it('対応表に無い家族がいれば、作らずに止まる', () => {
    const input = inputFor(oldDb(), { memberMap: { 'om-1': 'm-1', 'om-2': 'm-2' } })
    expect(() => buildSql(input)).toThrow(/対応表に無い家族/)
  })

  it('対応表で「不明」にした人のチェックは、チェックした人を空にする', () => {
    const input = inputFor(oldDb(), { memberMap: { 'om-1': 'm-1', 'om-2': null, 'om-3': 'm-3' } })
    const db = target()
    run(db, buildSql(input))
    expect(verify(db, input)).toEqual([])
    const milk = db
      .prepare("SELECT checked_by_member_id AS by FROM kondate_shopping_items WHERE id = 's-1'")
      .get()
    expect(milk).toEqual({ by: null })
  })

  it('取込後に共有予定と結んだ品を戻すと、その関連だけが外れ、予定は残る', () => {
    const db = target()
    run(db, buildSql(inputFor(oldDb())))
    db.exec("INSERT INTO event_shopping VALUES ('f1', 'e1', 0, 's-1')")
    const rows = db
      .prepare("SELECT * FROM kondate_import_rows WHERE import_id = 'imp-1'")
      .all() as Parameters<typeof rollbackSql>[2]
    run(db, rollbackSql('f1', 'imp-1', rows, NOW + 10))
    expect(count(db, 'event_shopping')).toBe(0)
    expect(count(db, 'kondate_shopping_items')).toBe(0)
    expect(count(db, 'events')).toBe(1)
  })

  it('取込の ID で入れた行だけを戻し、年齢は取込の後に変わっていなければ戻す', () => {
    const input = inputFor(oldDb())
    const db = target()
    // ほかの家族の物（戻しても消えない）
    db.exec(`
      INSERT INTO families VALUES ('f2', 'よその家', 'Asia/Tokyo', 0, 0);
      INSERT INTO kondate_recipes (id, family_id, name, emoji, minutes, created_at, updated_at)
        VALUES ('r-other', 'f2', 'よその料理', '🍲', 10, 1, 1);
    `)
    run(db, buildSql(input))
    const rows = db
      .prepare("SELECT * FROM kondate_import_rows WHERE import_id = 'imp-1'")
      .all() as Parameters<typeof rollbackSql>[2]
    run(db, rollbackSql('f1', 'imp-1', rows, NOW + 10))
    expect(count(db, 'kondate_recipes')).toBe(1)
    expect(count(db, 'kondate_shopping_items')).toBe(0)
    expect(count(db, 'kondate_settings')).toBe(0)
    expect(db.prepare("SELECT age FROM members WHERE id = 'm-3'").get()).toEqual({ age: null })
    expect(db.prepare('SELECT status FROM kondate_imports').get()).toEqual({
      status: 'rolled_back',
    })
  })

  it('取込の後に家族が変えた年齢は、戻すときに上書きしない', () => {
    const input = inputFor(oldDb())
    const db = target()
    run(db, buildSql(input))
    db.exec("UPDATE members SET age = 7, updated_at = 1900000000 WHERE id = 'm-3'")
    const rows = db
      .prepare("SELECT * FROM kondate_import_rows WHERE import_id = 'imp-1'")
      .all() as Parameters<typeof rollbackSql>[2]
    run(db, rollbackSql('f1', 'imp-1', rows, NOW + 10))
    expect(db.prepare("SELECT age FROM members WHERE id = 'm-3'").get()).toEqual({ age: 7 })
  })

  it('前からあった設定の行は、戻しても消さない', () => {
    const input = inputFor(oldDb())
    const db = target()
    db.exec(
      "INSERT INTO kondate_settings (family_id, version, created_at, updated_at) VALUES ('f1', 5, 1, 1)",
    )
    run(db, buildSql(input))
    const rows = db
      .prepare("SELECT * FROM kondate_import_rows WHERE import_id = 'imp-1'")
      .all() as Parameters<typeof rollbackSql>[2]
    run(db, rollbackSql('f1', 'imp-1', rows, NOW + 10))
    expect(count(db, 'kondate_settings')).toBe(1)
  })

  it('前の取込が残ったまま新しい取込の ID でやり直し、それを戻しても、前の取込の行は消えない', () => {
    const db = target()
    run(db, buildSql(inputFor(oldDb())))
    run(db, buildSql(inputFor(oldDb(), { importId: 'imp-2' })))
    const rows = db
      .prepare("SELECT * FROM kondate_import_rows WHERE import_id = 'imp-2'")
      .all() as Parameters<typeof rollbackSql>[2]
    run(db, rollbackSql('f1', 'imp-2', rows, NOW + 10))
    expect(verify(db, inputFor(oldDb()))).toEqual([])
    expect(count(db, 'kondate_recipes')).toBe(2)
    expect(db.prepare("SELECT v FROM kondate_counters WHERE family_id = 'f1'").get()).toEqual({
      v: 9,
    })
  })

  it('行を足した直後に止まっても、同じ取込の ID でやり直せば、戻すときにその行も消える', () => {
    const input = inputFor(oldDb())
    const db = target()
    const sql = buildSql(input)
    const at = sql.findIndex((x) => x.startsWith('INSERT OR IGNORE INTO kondate_ng_foods'))
    expect(at).toBeGreaterThan(0)
    // NG 食材の行を足した所で止まる
    run(db, sql.slice(0, at + 1))
    run(db, sql)
    const rows = db
      .prepare("SELECT * FROM kondate_import_rows WHERE import_id = 'imp-1'")
      .all() as Parameters<typeof rollbackSql>[2]
    run(db, rollbackSql('f1', 'imp-1', rows, NOW + 10))
    expect(count(db, 'kondate_ng_foods')).toBe(0)
    expect(count(db, 'kondate_recipes')).toBe(0)
  })

  it('同じ取込の ID で台本を作り直して再開しても、戻すときに取込の前の年齢に戻る', () => {
    const db = target()
    db.exec("UPDATE members SET age = 5 WHERE id = 'm-3'")
    const first = buildSql(inputFor(oldDb()))
    const at = first.findIndex((x) => x.startsWith('UPDATE members SET age'))
    run(db, first.slice(0, at + 1))
    // 時刻を変えて作り直し、最初から流し直す
    run(db, buildSql(inputFor(oldDb(), { now: NOW + 3600 })))
    expect(db.prepare("SELECT age FROM members WHERE id = 'm-3'").get()).toEqual({ age: 6 })
    const rows = db
      .prepare("SELECT * FROM kondate_import_rows WHERE import_id = 'imp-1'")
      .all() as Parameters<typeof rollbackSql>[2]
    run(db, rollbackSql('f1', 'imp-1', rows, NOW + 7200))
    expect(db.prepare("SELECT age FROM members WHERE id = 'm-3'").get()).toEqual({ age: 5 })
  })
})
