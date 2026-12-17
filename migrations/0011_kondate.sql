-- こんだての統合（K-1、docs/plans/kondate-merge.md の 4.2・4.7・4.13）。足すだけ（既存の表の削除・書き換えは無い）。
-- こんだての表は頭に kondate_ を付け、すべてに family_id を持つ。家族の出し分けは、ログイン中の所属の family_id だけで行う。
-- 時刻は秒。ただし買い物の同期・削除の印・チェックの時刻はミリ秒のまま（列名は *_ms。4.7）。
-- K-1 で使うのは設定・NG・レシピだけ。献立（K-2）・買い物（K-3）・AI（K-4）・取込（K-5）の表も先に作っておく（形を一度に見られるように）。

-- 家族の年齢（こんだての「子どもの年齢」。0〜17 歳か未登録）。取り分けと AI の提案に使う
ALTER TABLE members ADD COLUMN age INTEGER CHECK (age IS NULL OR age BETWEEN 0 AND 17);

-- 家族ごとのこんだての設定（旧 household）。
-- enabled_at：利用開始の印（4.13）。立つまで API はこんだての読み書きを断る。旧 onboarded とは別。
-- ng_confirmed_at：「NG 食材なし」を確かめた印（4.7）。NG が1つ以上あるか、この印があるまで、献立の書き込みを断る。
-- version：設定・NG・レシピの材料が変わるたびに必ず1つ進む版（4.13）。献立の保存の照合に使う。
CREATE TABLE kondate_settings (
  family_id TEXT PRIMARY KEY REFERENCES families(id),
  budget TEXT NOT NULL DEFAULT 'normal' CHECK (budget IN ('save', 'normal', 'treat')),
  ng_confirmed_at INTEGER,
  onboarded_at INTEGER,
  enabled_at INTEGER,
  recipes_seeded_at INTEGER,            -- 見本のレシピを入れた（初回設定の完了で1回だけ。K-3）
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- NG 食材（家族全体。アレルギー＝保存を拒否、苦手＝注意の表示だけ）
CREATE TABLE kondate_ng_foods (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  name TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('allergy', 'dislike')),
  sort_order INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX kondate_ng_foods_family ON kondate_ng_foods(family_id, sort_order);

-- レシピ。材料・手順・タグは JSON のまま持つ
CREATE TABLE kondate_recipes (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  name TEXT NOT NULL,
  emoji TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  servings INTEGER CHECK (servings IS NULL OR servings BETWEEN 1 AND 20),
  tags TEXT NOT NULL DEFAULT '[]',
  rating TEXT CHECK (rating IN ('good', 'ok', 'bad')),
  ingredients TEXT NOT NULL DEFAULT '[]',
  steps TEXT NOT NULL DEFAULT '[]',
  kids_note TEXT,
  imported INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX kondate_recipes_family ON kondate_recipes(family_id, created_at);

-- 献立（K-2）。1つの枠（日付×昼夜）に最大4品
CREATE TABLE kondate_meal_entries (
  family_id TEXT NOT NULL REFERENCES families(id),
  date TEXT NOT NULL,                   -- YYYY-MM-DD（日本時間）
  slot TEXT NOT NULL CHECK (slot IN ('lunch', 'dinner')),
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 3),
  recipe_id TEXT,
  free_text TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (family_id, date, slot, position)
);
CREATE INDEX kondate_meal_entries_recipe ON kondate_meal_entries(family_id, recipe_id);

-- 買い物（K-3）。buy＝買い物リスト、home＝家にあるもの、next＝来週用のチェックの記録
CREATE TABLE kondate_shopping_items (
  family_id TEXT NOT NULL REFERENCES families(id),
  id TEXT NOT NULL,
  list TEXT NOT NULL DEFAULT 'buy' CHECK (list IN ('buy', 'home', 'next')),
  name TEXT NOT NULL,
  quantity REAL,
  unit TEXT NOT NULL,
  section TEXT NOT NULL,
  for_recipes TEXT NOT NULL DEFAULT '[]',
  manual INTEGER NOT NULL CHECK (manual IN (0, 1)),
  checked INTEGER NOT NULL CHECK (checked IN (0, 1)),
  checked_by_member_id TEXT,            -- おうちの members の ID（認証済みの本人から決める）
  checked_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  check_clock_ms INTEGER NOT NULL,
  fields_clock_ms INTEGER NOT NULL,
  deleted_at_ms INTEGER,
  seq INTEGER NOT NULL,
  PRIMARY KEY (family_id, id)
);
CREATE INDEX kondate_shopping_items_seq ON kondate_shopping_items(family_id, seq);

-- 家族ごとの通し番号（k='shop' が買い物の seq）
CREATE TABLE kondate_counters (
  family_id TEXT NOT NULL REFERENCES families(id),
  k TEXT NOT NULL,
  v INTEGER NOT NULL,
  PRIMARY KEY (family_id, k)
);

-- AI の呼び出しの記録（K-4）。呼ぶ前に予約し、終わったら実際の額にする。月の上限は家族ごと
CREATE TABLE kondate_ai_calls (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  user_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('draft', 'parse', 'chat')),
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('reserved', 'done', 'failed')),
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_yen REAL NOT NULL,
  month TEXT NOT NULL,                  -- 日本時間の YYYY-MM
  error TEXT,
  duration_ms INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX kondate_ai_calls_month ON kondate_ai_calls(family_id, month);

-- 取込の記録（K-5）。同じ書き出しからの再開と、新しい書き出しは別の取込 ID にする（4.13）
CREATE TABLE kondate_imports (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  export_ref TEXT NOT NULL,             -- どの書き出しから取り込んだか（R2 の鍵など）
  status TEXT NOT NULL CHECK (status IN ('running', 'verified', 'failed', 'rolled_back')),
  summary TEXT,                         -- 照合の結果（JSON）
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX kondate_imports_family ON kondate_imports(family_id);

-- 取込で入れた行・書き換えた既存の行。失敗分だけを戻すため、変更前の値と反映後の版を持つ
CREATE TABLE kondate_import_rows (
  import_id TEXT NOT NULL REFERENCES kondate_imports(id),
  table_name TEXT NOT NULL,
  row_key TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('insert', 'update')),
  before_json TEXT,                     -- update のときの変更前の値
  after_updated_at INTEGER,             -- 反映後の版（後から変わった行は戻さない）
  PRIMARY KEY (import_id, table_name, row_key)
);
