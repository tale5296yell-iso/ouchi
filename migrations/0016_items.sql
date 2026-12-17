-- 日用品の品目（段階5の 5-1）。足すだけ。
-- 統合の決定 4-A：在庫は、こんだての「家にあるもの」（kondate_shopping_items の list='home' の行）を家族の唯一の物にし、
-- 日用品はそれを広げる。品目の名前・個数・売り場は「家にあるもの」の行のまま（端末と同期する）。
-- この表には、同期しない日用品の詳細（個数か3段階か・段階・買い足す目安・保管場所・通販の URL）だけを持つ。

CREATE TABLE kondate_item_details (
  family_id TEXT NOT NULL REFERENCES families(id),
  item_id TEXT NOT NULL,               -- kondate_shopping_items の list='home' の行の id
  mode TEXT NOT NULL CHECK (mode IN ('count', 'level')),
  level TEXT CHECK (level IN ('enough', 'low', 'out')),  -- 3段階のとき
  reorder_point INTEGER,               -- 個数のとき。これ以下になったら買い物リストへ
  location TEXT,                       -- 保管場所
  shop_url TEXT,                       -- 通販の URL
  version INTEGER NOT NULL DEFAULT 1,  -- 段階・詳細を変えるたびに進める（古い画面からの上書きを断る）
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (family_id, item_id)
);

-- 買い物の行が、どの在庫の品目のために足されたか（自動の追加と、5-2 の購入の反映に使う）。
-- 端末の同期の書き込みはこの列に触れないので、端末から行を変えても紐づけは残る
ALTER TABLE kondate_shopping_items ADD COLUMN stock_item_id TEXT;
CREATE INDEX kondate_shopping_items_stock ON kondate_shopping_items(family_id, stock_item_id);
