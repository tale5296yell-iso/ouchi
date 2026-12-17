-- ゴミ出し（段階4の 4-2）。architecture.md の 3.7。足すだけ
-- 収集日は「曜日」と「第何週（無ければ毎週）」で持つ（予定の RRULE より単純で、自治体のゴミの決まりに合う）。
-- 通知の時刻は人ごと（notification_settings の garbage_evening・garbage_morning）

CREATE TABLE garbage_rules (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  name TEXT NOT NULL,                  -- 燃えるゴミ など
  weekdays TEXT NOT NULL,              -- 曜日（0 が日曜）を , でつないだ物。例：1,4
  weeks TEXT,                          -- 第何週（1〜5）を , でつないだ物。NULL なら毎週
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX garbage_rules_family ON garbage_rules(family_id);

CREATE TABLE garbage_exceptions (      -- 祝日・年末年始の休みと振り替え
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL REFERENCES garbage_rules(id),
  date TEXT NOT NULL,                  -- もとの収集日（日本時間の YYYY-MM-DD）
  action TEXT NOT NULL CHECK (action IN ('skip', 'move')),
  moved_to TEXT,                       -- 振り替え先の日（move のときだけ）
  created_at INTEGER NOT NULL,
  UNIQUE (rule_id, date),
  CHECK ((action = 'skip' AND moved_to IS NULL) OR (action = 'move' AND moved_to IS NOT NULL))
);
