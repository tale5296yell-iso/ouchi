-- 日用品のバーコード（段階5の 5-3）。足すだけ。
-- 家族の商品台帳：1つの JAN は、家族の中で1つの日用品（architecture.md 3.8 の item_barcodes）。
-- 読み取りは品目を開く・紐づけるだけで、在庫は変えない（要件 4.7）

CREATE TABLE kondate_item_barcodes (
  family_id TEXT NOT NULL REFERENCES families(id),
  jan TEXT NOT NULL,                   -- 8・12・13 桁（チェックデジットを確かめた物）
  item_id TEXT NOT NULL,               -- 家にあるもの（日用品）の行
  created_at INTEGER NOT NULL,
  PRIMARY KEY (family_id, jan)
);
CREATE INDEX kondate_item_barcodes_item ON kondate_item_barcodes(family_id, item_id);
