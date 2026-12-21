-- 家族に内容まで共有した予定の1回と「いつでも」の品目を結ぶ。
-- 予定名・品名や購入状態を複製せず、共有・削除状態は表示時に判定する。
CREATE TABLE event_shopping (
  family_id TEXT NOT NULL REFERENCES families(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  occurrence_key INTEGER NOT NULL, -- 単発は0。繰り返しはその回の元の開始時刻
  item_id TEXT NOT NULL,
  PRIMARY KEY (family_id, event_id, occurrence_key, item_id),
  -- 取込を取り消して品を物理削除したときだけ、関連も外す。予定は残す。
  FOREIGN KEY (family_id, item_id) REFERENCES kondate_shopping_items(family_id, id) ON DELETE CASCADE
);
