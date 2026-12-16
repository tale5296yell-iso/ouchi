-- 繰り返しの予定の車（PR 2-5c）。architecture.md の 3.4 の「繰り返しの予定の車」。足すだけ。
-- 先の 6か月（決定 2-B）の回だけ car_reservations の行を作り、先は Cron が毎日足す。

CREATE TABLE car_rules (               -- 繰り返しの予定に「毎回車を使う」を付けたとき
  event_id TEXT PRIMARY KEY REFERENCES events(id),
  before_min INTEGER NOT NULL DEFAULT 30 CHECK (before_min BETWEEN -1440 AND 1440),
  after_min INTEGER NOT NULL DEFAULT 30 CHECK (after_min BETWEEN -1440 AND 1440),
  rule_version INTEGER NOT NULL DEFAULT 1,   -- 規則・時刻・前後を変えたら1つ増やす（古い追加を通さない）
  materialized_until INTEGER NOT NULL,       -- どこまで行を作ったか
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE car_exceptions (          -- 「この回だけ車なし」。まだ行を作っていない先の回にも書ける
  event_id TEXT NOT NULL REFERENCES events(id),
  occurrence_key INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, occurrence_key)
);
