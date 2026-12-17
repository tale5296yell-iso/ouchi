/*
 * こんだての移し替えの台本の中身（K-5。docs/plans/kondate-merge.md の 5章・4.10・4.13）。
 * 旧こんだての本番の D1 の書き出し（SQL）を読み、おうちの D1 に入れる SQL と、照合の期待値を作る。
 *
 * 守ること：
 * - 対象の家族のこんだて機能は閉じたまま入れる（enabled_at は入れない。照合の後に別に立てる）
 * - 何度流しても重複しない（同じ取込 ID なら INSERT OR IGNORE。既存の予定・Todo などは触らない）
 * - 書いた行と、書き換えた既存の行（members の age）の変更前の値を kondate_import_rows に残す（戻すため）
 * - 照合は件数だけでなく、移す値そのもの（材料・手順・品名・数量・チェック・NG・設定・年齢）を比べる
 * - 旧の家族（members）の対応表に無い人がいれば、作らずに止める（いそが対応を決める）
 *
 * Node（node --experimental-strip-types）とテストの両方で使うので、ほかのファイルを読み込まない。
 */

/** 行を読む関数（node:sqlite・D1 の結果を同じ形にして渡す） */
export type Rows = (sql: string, params?: unknown[]) => Array<Record<string, unknown>>

export type OldData = {
  household: { budget: string; noNgFoodsConfirmed: number; onboarded: number } | null
  members: Array<{ id: string; name: string; kind: string; age: number | null }>
  ngFoods: Array<{ id: string; name: string; severity: string; sortOrder: number }>
  recipes: Array<{
    id: string
    name: string
    emoji: string
    minutes: number
    servings: number | null
    tags: string
    rating: string | null
    ingredients: string
    steps: string
    kidsNote: string | null
    imported: number
    createdAt: number
  }>
  mealEntries: Array<{
    date: string
    slot: string
    position: number
    recipeId: string | null
    freeText: string | null
    updatedAt: number
  }>
  shoppingItems: Array<{
    id: string
    list: string
    name: string
    quantity: number | null
    unit: string
    section: string
    forRecipes: string
    manual: number
    checked: number
    checkedBy: string | null
    checkedAt: number | null
    createdAt: number
    checkClock: number
    fieldsClock: number
    deletedAt: number | null
    seq: number
  }>
  counters: Array<{ k: string; v: number }>
  aiCalls: Array<{
    id: string
    kind: string
    model: string
    status: string
    inputTokens: number
    outputTokens: number
    costYen: number
    month: string
    createdAt: number
    error: string | null
    durationMs: number | null
  }>
}

/** 旧こんだての書き出しを読む */
export function readOld(all: Rows): OldData {
  const one = all('SELECT budget, noNgFoodsConfirmed, onboarded FROM household WHERE id = 1')[0]
  return {
    household: (one as OldData['household']) ?? null,
    members: all(
      'SELECT id, name, kind, age FROM members ORDER BY sortOrder, id',
    ) as OldData['members'],
    ngFoods: all(
      'SELECT id, name, severity, sortOrder FROM ngFoods ORDER BY sortOrder, id',
    ) as OldData['ngFoods'],
    recipes: all('SELECT * FROM recipes ORDER BY createdAt, id') as OldData['recipes'],
    mealEntries: all(
      'SELECT * FROM mealEntries ORDER BY date, slot, position',
    ) as OldData['mealEntries'],
    shoppingItems: all('SELECT * FROM shoppingItems ORDER BY seq, id') as OldData['shoppingItems'],
    counters: all('SELECT k, v FROM counters ORDER BY k') as OldData['counters'],
    aiCalls: all('SELECT * FROM aiCalls ORDER BY createdAt, id') as OldData['aiCalls'],
  }
}

export type ImportInput = {
  data: OldData
  /** おうちの家族の ID（移す先） */
  familyId: string
  /** 旧の家族の ID → おうちの members の ID。null は「不明」（チェックした人を空にし、年齢は移さない） */
  memberMap: Record<string, string | null>
  /** 今回の取込の ID（同じ書き出しからの再開は同じ ID、新しい書き出しは別の ID） */
  importId: string
  /** どの書き出しから取り込んだか（R2 の鍵など） */
  exportRef: string
  /** 取り込む時刻（秒） */
  now: number
  /** 移す先の家族の members（ID と役割。子どもの年齢だけを移す） */
  targetMembers: Array<{ id: string; role: string }>
}

export class ImportError extends Error {}

/** SQL の値（文字列は ' を重ねる） */
export function lit(v: unknown): string {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new ImportError(`数でない値：${v}`)
    return String(v)
  }
  if (typeof v === 'boolean') return v ? '1' : '0'
  return `'${String(v).replace(/'/g, "''")}'`
}

const sec = (ms: number) => Math.floor(ms / 1000)

/** 入れる前の確かめ。止める理由があれば投げる */
export function check(input: ImportInput): void {
  const { data, memberMap, targetMembers } = input
  const unknown = data.members.filter((m) => !(m.id in memberMap))
  if (unknown.length > 0) {
    throw new ImportError(
      `対応表に無い家族がいます（止めました）：${unknown.map((m) => `${m.name}（${m.id}）`).join('、')}`,
    )
  }
  const targets = new Set(targetMembers.map((m) => m.id))
  const wrong = Object.entries(memberMap).filter(([, v]) => v !== null && !targets.has(v))
  if (wrong.length > 0) {
    throw new ImportError(
      `対応表の行き先が、移す先の家族にいません：${wrong.map(([k, v]) => `${k}→${v}`).join('、')}`,
    )
  }
  const checkers = new Set(
    data.shoppingItems.map((i) => i.checkedBy).filter((x): x is string => Boolean(x)),
  )
  const strangers = [...checkers].filter((id) => !(id in memberMap))
  if (strangers.length > 0) {
    throw new ImportError(`チェックした人が対応表にありません：${strangers.join('、')}`)
  }
}

/** おうちの D1 に流す SQL（何度流しても重複しない） */
export function buildSql(input: ImportInput): string[] {
  check(input)
  const { data, familyId: f, memberMap, importId, exportRef, now } = input
  const out: string[] = []
  // 行を足す「前」に、その行がまだ無いときだけ「入れた行」として残す。
  // 前の取込の行は戻しで消さず、途中で止まって同じ取込 ID で再開しても履歴が欠けない（足す前に記録済みのため）
  const row = (table: string, key: string, where: string) =>
    `INSERT OR IGNORE INTO kondate_import_rows (import_id, table_name, row_key, action) SELECT ${lit(importId)}, ${lit(table)}, ${lit(key)}, 'insert' WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE family_id = ${lit(f)} AND ${where});`
  const byId = (id: string) => `id = ${lit(id)}`

  out.push(
    `INSERT OR IGNORE INTO kondate_imports (id, family_id, export_ref, status, created_at, updated_at) VALUES (${lit(importId)}, ${lit(f)}, ${lit(exportRef)}, 'running', ${now}, ${now});`,
  )

  // 設定（利用開始の印は入れない。照合の後に別に立てる）
  const h = data.household
  const seeded = data.counters.some((c) => c.k === 'recipesSeeded')
  out.push(
    // 前からあった設定の行は「入れた行」として残さない（戻すときに消さないため）
    row('kondate_settings', f, '1 = 1'),
    `INSERT INTO kondate_settings (family_id, budget, ng_confirmed_at, onboarded_at, enabled_at, recipes_seeded_at, version, created_at, updated_at) VALUES (${lit(f)}, ${lit(h?.budget ?? 'normal')}, ${h?.noNgFoodsConfirmed ? now : 'NULL'}, ${h?.onboarded ? now : 'NULL'}, NULL, ${seeded ? now : 'NULL'}, 1, ${now}, ${now}) ON CONFLICT (family_id) DO NOTHING;`,
  )

  // 子どもの年齢（既存の members の行の age だけ。変更前の値を先に残す）
  const roles = new Map(input.targetMembers.map((m) => [m.id, m.role]))
  for (const m of data.members) {
    const to = memberMap[m.id]
    if (!to || m.kind !== 'child' || m.age === null || roles.get(to) !== 'child') continue
    out.push(
      `INSERT OR IGNORE INTO kondate_import_rows (import_id, table_name, row_key, action, before_json, after_updated_at) SELECT ${lit(importId)}, 'members', id, 'update', json_object('age', age), ${now} FROM members WHERE id = ${lit(to)} AND family_id = ${lit(f)};`,
      `UPDATE members SET age = ${lit(m.age)}, updated_at = ${now} WHERE id = ${lit(to)} AND family_id = ${lit(f)};`,
      // 同じ取込の ID で作り直して再開したときも、戻すときの照らし合わせ（反映後の版）を今回の書き込みに合わせる。
      // 変更前の値（before_json）は最初の1回の物を保つ
      `UPDATE kondate_import_rows SET after_updated_at = ${now} WHERE import_id = ${lit(importId)} AND table_name = 'members' AND row_key = ${lit(to)};`,
    )
  }

  for (const n of data.ngFoods) {
    out.push(
      row('kondate_ng_foods', n.id, byId(n.id)),
      `INSERT OR IGNORE INTO kondate_ng_foods (id, family_id, name, severity, sort_order, created_at, updated_at) VALUES (${lit(n.id)}, ${lit(f)}, ${lit(n.name)}, ${lit(n.severity)}, ${lit(n.sortOrder)}, ${now}, ${now});`,
    )
  }

  for (const r of data.recipes) {
    out.push(
      row('kondate_recipes', r.id, byId(r.id)),
      `INSERT OR IGNORE INTO kondate_recipes (id, family_id, name, emoji, minutes, servings, tags, rating, ingredients, steps, kids_note, imported, created_at, updated_at) VALUES (${lit(r.id)}, ${lit(f)}, ${lit(r.name)}, ${lit(r.emoji)}, ${lit(r.minutes)}, ${lit(r.servings)}, ${lit(r.tags)}, ${lit(r.rating)}, ${lit(r.ingredients)}, ${lit(r.steps)}, ${lit(r.kidsNote)}, ${r.imported ? 1 : 0}, ${sec(r.createdAt)}, ${now});`,
    )
  }

  for (const e of data.mealEntries) {
    out.push(
      row(
        'kondate_meal_entries',
        `${e.date}|${e.slot}|${e.position}`,
        `date = ${lit(e.date)} AND slot = ${lit(e.slot)} AND position = ${lit(e.position)}`,
      ),
      `INSERT OR IGNORE INTO kondate_meal_entries (family_id, date, slot, position, recipe_id, free_text, updated_at) VALUES (${lit(f)}, ${lit(e.date)}, ${lit(e.slot)}, ${lit(e.position)}, ${lit(e.recipeId)}, ${lit(e.freeText)}, ${sec(e.updatedAt)});`,
    )
  }

  for (const s of data.shoppingItems) {
    const by = s.checkedBy ? (memberMap[s.checkedBy] ?? null) : null
    out.push(
      row('kondate_shopping_items', s.id, byId(s.id)),
      `INSERT OR IGNORE INTO kondate_shopping_items (family_id, id, list, name, quantity, unit, section, for_recipes, manual, checked, checked_by_member_id, checked_at_ms, created_at_ms, check_clock_ms, fields_clock_ms, deleted_at_ms, seq) VALUES (${lit(f)}, ${lit(s.id)}, ${lit(s.list)}, ${lit(s.name)}, ${lit(s.quantity)}, ${lit(s.unit)}, ${lit(s.section)}, ${lit(s.forRecipes)}, ${s.manual ? 1 : 0}, ${s.checked ? 1 : 0}, ${lit(by)}, ${lit(s.checkedAt)}, ${lit(s.createdAt)}, ${lit(s.checkClock)}, ${lit(s.fieldsClock)}, ${lit(s.deletedAt)}, ${lit(s.seq)});`,
    )
  }

  // 買い物の通し番号は、移した行の最大の番号以上から始める
  const maxSeq = Math.max(
    0,
    ...data.shoppingItems.map((s) => s.seq),
    ...data.counters.filter((c) => c.k === 'shop').map((c) => c.v),
  )
  // 無いときは足す前に「入れた行」を記録し、前からあるときは変更前の値を残す（戻すときに復元）。
  // どちらも更新の前に記録し、同じ取込 ID での再開でも先に記録した方が残る（主キーで重複は無視）
  out.push(
    row('kondate_counters', 'shop', `k = 'shop'`),
    `INSERT OR IGNORE INTO kondate_import_rows (import_id, table_name, row_key, action, before_json) SELECT ${lit(importId)}, 'kondate_counters', 'shop', 'update', json_object('v', v) FROM kondate_counters WHERE family_id = ${lit(f)} AND k = 'shop';`,
    `INSERT INTO kondate_counters (family_id, k, v) VALUES (${lit(f)}, 'shop', ${maxSeq}) ON CONFLICT (family_id, k) DO UPDATE SET v = MAX(v, excluded.v);`,
  )

  for (const a of data.aiCalls) {
    out.push(
      row('kondate_ai_calls', a.id, byId(a.id)),
      `INSERT OR IGNORE INTO kondate_ai_calls (id, family_id, user_id, kind, model, status, input_tokens, output_tokens, cost_yen, month, error, duration_ms, created_at, updated_at) VALUES (${lit(a.id)}, ${lit(f)}, NULL, ${lit(a.kind)}, ${lit(a.model)}, ${lit(a.status)}, ${lit(a.inputTokens)}, ${lit(a.outputTokens)}, ${lit(a.costYen)}, ${lit(a.month)}, ${lit(a.error)}, ${lit(a.durationMs)}, ${sec(a.createdAt)}, ${now});`,
    )
  }
  return out
}

/* ---------- 照合 ---------- */

/** 照合で比べる値（意図した変換：ID はそのまま、時刻は秒にした物は比べない、チェックした人は対応表で付け替え） */
export type Snapshot = {
  settings: { budget: string; ngConfirmed: boolean; onboarded: boolean; seeded: boolean } | null
  ages: Record<string, number | null>
  ngFoods: Array<[string, string, string, number]>
  recipes: Array<
    [
      string,
      string,
      string,
      number,
      number | null,
      string,
      string | null,
      string,
      string,
      string | null,
      number,
    ]
  >
  meals: Array<[string, string, number, string | null, string | null]>
  shopping: Array<
    [
      string,
      string,
      string,
      number | null,
      string,
      string,
      string,
      number,
      number,
      string | null,
      number | null,
      number,
      number,
      number,
      number | null,
      number,
    ]
  >
  shopSeq: number
  aiMonthYen: Record<string, number>
}

/** 旧の書き出しから、移した後にあるはずの値を作る */
export function expected(input: ImportInput): Snapshot {
  const { data, memberMap, targetMembers } = input
  const roles = new Map(targetMembers.map((m) => [m.id, m.role]))
  const ages: Record<string, number | null> = {}
  for (const m of data.members) {
    const to = memberMap[m.id]
    if (to && m.kind === 'child' && m.age !== null && roles.get(to) === 'child') ages[to] = m.age
  }
  const ai: Record<string, number> = {}
  for (const a of data.aiCalls) {
    if (a.status === 'failed') continue
    ai[a.month] = round(ai[a.month] ?? 0, a.costYen)
  }
  const h = data.household
  return {
    settings: {
      budget: h?.budget ?? 'normal',
      ngConfirmed: Boolean(h?.noNgFoodsConfirmed),
      onboarded: Boolean(h?.onboarded),
      seeded: data.counters.some((c) => c.k === 'recipesSeeded'),
    },
    ages,
    ngFoods: data.ngFoods.map((n) => [n.id, n.name, n.severity, n.sortOrder]),
    recipes: data.recipes.map((r) => [
      r.id,
      r.name,
      r.emoji,
      r.minutes,
      r.servings,
      r.tags,
      r.rating,
      r.ingredients,
      r.steps,
      r.kidsNote,
      r.imported ? 1 : 0,
    ]),
    meals: data.mealEntries.map((e) => [e.date, e.slot, e.position, e.recipeId, e.freeText]),
    shopping: data.shoppingItems.map((s) => [
      s.id,
      s.list,
      s.name,
      s.quantity,
      s.unit,
      s.section,
      s.forRecipes,
      s.manual ? 1 : 0,
      s.checked ? 1 : 0,
      s.checkedBy ? (memberMap[s.checkedBy] ?? null) : null,
      s.checkedAt,
      s.createdAt,
      s.checkClock,
      s.fieldsClock,
      s.deletedAt,
      s.seq,
    ]),
    shopSeq: Math.max(
      0,
      ...data.shoppingItems.map((s) => s.seq),
      ...data.counters.filter((c) => c.k === 'shop').map((c) => c.v),
    ),
    aiMonthYen: ai,
  }
}

const round = (a: number, b: number) => Math.round((a + b) * 100) / 100

/** 照合のために、おうちの D1 から読む SQL（家族ごと。行の順は決めてある） */
export function actualQueries(familyId: string): Record<keyof Snapshot, string> {
  const f = lit(familyId)
  return {
    settings: `SELECT budget, ng_confirmed_at IS NOT NULL AS ngConfirmed, onboarded_at IS NOT NULL AS onboarded, recipes_seeded_at IS NOT NULL AS seeded FROM kondate_settings WHERE family_id = ${f}`,
    ages: `SELECT id, age FROM members WHERE family_id = ${f} AND role = 'child' ORDER BY id`,
    ngFoods: `SELECT id, name, severity, sort_order FROM kondate_ng_foods WHERE family_id = ${f} ORDER BY sort_order, id`,
    recipes: `SELECT id, name, emoji, minutes, servings, tags, rating, ingredients, steps, kids_note, imported FROM kondate_recipes WHERE family_id = ${f} ORDER BY created_at, id`,
    meals: `SELECT date, slot, position, recipe_id, free_text FROM kondate_meal_entries WHERE family_id = ${f} ORDER BY date, slot, position`,
    shopping: `SELECT id, list, name, quantity, unit, section, for_recipes, manual, checked, checked_by_member_id, checked_at_ms, created_at_ms, check_clock_ms, fields_clock_ms, deleted_at_ms, seq FROM kondate_shopping_items WHERE family_id = ${f} ORDER BY seq, id`,
    shopSeq: `SELECT v FROM kondate_counters WHERE family_id = ${f} AND k = 'shop'`,
    aiMonthYen: `SELECT month, ROUND(SUM(cost_yen), 2) AS yen FROM kondate_ai_calls WHERE family_id = ${f} AND status != 'failed' GROUP BY month ORDER BY month`,
  }
}

/** 読んだ行を、照合で比べる形にする */
export function actual(rows: Record<keyof Snapshot, Array<Record<string, unknown>>>): Snapshot {
  const vals = (r: Record<string, unknown>) => Object.values(r)
  const s = rows.settings[0]
  return {
    settings: s
      ? {
          budget: String(s.budget),
          ngConfirmed: Boolean(s.ngConfirmed),
          onboarded: Boolean(s.onboarded),
          seeded: Boolean(s.seeded),
        }
      : null,
    ages: Object.fromEntries(rows.ages.map((r) => [String(r.id), r.age as number | null])),
    ngFoods: rows.ngFoods.map(vals) as Snapshot['ngFoods'],
    recipes: rows.recipes.map(vals) as Snapshot['recipes'],
    meals: rows.meals.map(vals) as Snapshot['meals'],
    shopping: rows.shopping.map(vals) as Snapshot['shopping'],
    shopSeq: Number(rows.shopSeq[0]?.v ?? 0),
    aiMonthYen: Object.fromEntries(rows.aiMonthYen.map((r) => [String(r.month), Number(r.yen)])),
  }
}

/**
 * 期待値と比べる。合わない所を返す（空なら合格）。
 * 年齢は、旧で登録した子どもの分だけを見る（おうちにしかいない子どもは比べない）。
 * 買い物の通し番号は、期待値以上なら合格（移した後に家族が使えば増えるため）
 */
export function compare(want: Snapshot, got: Snapshot): string[] {
  const bad: string[] = []
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (!same(want.settings, got.settings)) bad.push(`設定：${JSON.stringify(got.settings)}`)
  for (const [id, age] of Object.entries(want.ages)) {
    if (got.ages[id] !== age) bad.push(`年齢（${id}）：${got.ages[id]} ≠ ${age}`)
  }
  for (const key of ['ngFoods', 'recipes', 'meals', 'shopping'] as const) {
    const w = want[key] as unknown[]
    const g = got[key] as unknown[]
    if (w.length !== g.length) bad.push(`${key} の件数：${g.length} ≠ ${w.length}`)
    const gs = new Set(g.map((x) => JSON.stringify(x)))
    for (const x of w)
      if (!gs.has(JSON.stringify(x))) bad.push(`${key} の値が違う：${JSON.stringify(x)}`)
  }
  if (got.shopSeq < want.shopSeq) bad.push(`買い物の通し番号：${got.shopSeq} < ${want.shopSeq}`)
  if (!same(want.aiMonthYen, got.aiMonthYen)) {
    bad.push(
      `AI の月ごとの額：${JSON.stringify(got.aiMonthYen)} ≠ ${JSON.stringify(want.aiMonthYen)}`,
    )
  }
  return bad
}

/* ---------- 戻す ---------- */

const KEYS: Record<string, (key: string) => string> = {
  kondate_settings: () => '1 = 1',
  kondate_ng_foods: (k) => `id = ${lit(k)}`,
  kondate_recipes: (k) => `id = ${lit(k)}`,
  kondate_shopping_items: (k) => `id = ${lit(k)}`,
  kondate_ai_calls: (k) => `id = ${lit(k)}`,
  kondate_counters: (k) => `k = ${lit(k)}`,
  kondate_meal_entries: (k) => {
    const [date, slot, position] = k.split('|')
    return `date = ${lit(date)} AND slot = ${lit(slot)} AND position = ${lit(Number(position))}`
  },
}

/**
 * 今回の取込で入れた行だけを消し、書き換えた年齢を戻す SQL（D1 全体は巻き戻さない）。
 * rows は kondate_import_rows のその取込の行。年齢は、取込の後に変わっていない（updated_at が同じ）ときだけ戻す
 */
export function rollbackSql(
  familyId: string,
  importId: string,
  rows: Array<{
    table_name: string
    row_key: string
    action: string
    before_json: string | null
    after_updated_at: number | null
  }>,
  now: number,
): string[] {
  const f = lit(familyId)
  const out: string[] = []
  for (const r of rows) {
    if (r.action === 'update' && r.table_name === 'members') {
      const before = JSON.parse(r.before_json ?? '{}') as { age?: number | null }
      out.push(
        `UPDATE members SET age = ${lit(before.age ?? null)}, updated_at = ${now} WHERE id = ${lit(r.row_key)} AND family_id = ${f} AND updated_at = ${lit(r.after_updated_at)};`,
      )
      continue
    }
    if (r.action === 'update' && r.table_name === 'kondate_counters') {
      const before = JSON.parse(r.before_json ?? '{}') as { v?: number }
      if (typeof before.v === 'number') {
        out.push(
          `UPDATE kondate_counters SET v = ${lit(before.v)} WHERE family_id = ${f} AND k = ${lit(r.row_key)};`,
        )
      }
      continue
    }
    const where = KEYS[r.table_name]
    if (!where) throw new ImportError(`戻し方を知らない表：${r.table_name}`)
    out.push(`DELETE FROM ${r.table_name} WHERE family_id = ${f} AND ${where(r.row_key)};`)
  }
  out.push(
    `UPDATE kondate_imports SET status = 'rolled_back', updated_at = ${now} WHERE id = ${lit(importId)};`,
  )
  return out
}
