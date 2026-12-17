-- 日用品の購入の記録（段階5の 5-2）。足すだけ。店舗・価格は持たない（要件 4.7）。
-- 自動で足した買い物の行（stock_item_id あり）にチェックが付くと、在庫に1回だけ反映し、ここに1行足す。
-- 10分以内にチェックを外すと取り消す（undone_at）。その間に在庫が変わっていたら戻さず、手動の確認にする（決定 10-A）

CREATE TABLE kondate_purchases (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  item_id TEXT NOT NULL,               -- 家にあるもの（日用品）の行
  shopping_item_id TEXT NOT NULL,      -- 買い物の行
  mode TEXT NOT NULL CHECK (mode IN ('count', 'level')),
  quantity REAL NOT NULL,              -- 買った数（個数のとき足した数）
  prev_quantity REAL,                  -- 反映の前の個数（取消で戻す）
  prev_level TEXT,                     -- 反映の前の段階（「残り少ない」と「在庫なし」を区別して戻す）
  after_clock INTEGER,                 -- 反映した後の、家にあるものの行の fields_clock_ms（個数のとき）
  after_version INTEGER,               -- 反映した後の、詳細の版（3段階のとき）
  purchased_by_member_id TEXT,         -- チェックした人（おうちの members の ID）
  purchased_at INTEGER NOT NULL,       -- 秒
  undone_at INTEGER,                   -- 取り消した時刻（秒）
  needs_check INTEGER NOT NULL DEFAULT 0 CHECK (needs_check IN (0, 1))  -- 取消のときに在庫が変わっていた
);
-- 1つの買い物の行に、有効な（取り消していない）購入は1つだけ（夫婦が同時に完了しても1回）
CREATE UNIQUE INDEX kondate_purchases_one_active ON kondate_purchases(family_id, shopping_item_id)
  WHERE undone_at IS NULL;
CREATE INDEX kondate_purchases_item ON kondate_purchases(family_id, item_id, purchased_at);
