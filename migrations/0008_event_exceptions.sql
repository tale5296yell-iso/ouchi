-- 繰り返しの予定の、特定の回だけの変更・取消（PR 2-5a）。architecture.md の 3.3。足すだけ。
-- occurrence_key は元の回の始まりの時刻（RECURRENCE-ID と同じ考え）。回を動かしても変えない。

CREATE TABLE event_exceptions (
  event_id TEXT NOT NULL REFERENCES events(id),
  occurrence_key INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cancelled', 'modified')),
  start_at INTEGER,
  end_at INTEGER,
  title TEXT,
  location TEXT,
  memo TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, occurrence_key),
  -- 時刻を変えるときは開始・終了を両方そろえ、正の長さにする。変えないときは両方 NULL
  CHECK ((start_at IS NULL AND end_at IS NULL)
      OR (start_at IS NOT NULL AND end_at IS NOT NULL AND start_at < end_at))
);
-- 動かした先の時刻でも探す（表示の期間の外から動かした回を拾う）
CREATE INDEX event_exceptions_moved ON event_exceptions(start_at);
