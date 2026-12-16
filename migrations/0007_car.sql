-- 車の予約（PR 2-4）。architecture.md の 3.4。足すだけ。
-- 区間は始まりを含み、終わりを含まない（15:30 終わりと 15:30 始まりは重ならない）。
-- 重なりの判定と書き込みは、1つの SQL 文（または1つの batch）の条件に入れる（server/car/）。
-- 繰り返しの予定の車（car_rules・car_exceptions）は 2-5c で足す。

CREATE TABLE car_reservations (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  user_id TEXT NOT NULL REFERENCES users(id),        -- 予約した人
  event_id TEXT REFERENCES events(id),               -- 紐づく予定（無くてもよい）
  occurrence_key INTEGER,                            -- 繰り返しの予定のどの回か。1回だけの予定は 0
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'cancelled', 'conflict')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (start_at < end_at),
  CHECK ((event_id IS NULL) = (occurrence_key IS NULL))
);
CREATE INDEX car_active ON car_reservations(family_id, status, start_at);
-- 予定の1つの回に、予約の行は1つだけ（取り消した回も行を残す）
CREATE UNIQUE INDEX car_one_per_occurrence ON car_reservations(event_id, occurrence_key)
  WHERE event_id IS NOT NULL;
