-- 通知の設定と予定の通知（段階4の 4-1・4-6）。architecture.md の 3.10。足すだけ

CREATE TABLE notification_settings (   -- 人ごと・種類ごとの通知の設定。行が無ければ「オン」
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                  -- event / garbage_evening / garbage_morning / prep_evening
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  time TEXT,                           -- 時刻で送る種類だけ（例：21:00）
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind)
);

CREATE TABLE event_reminders (         -- 予定の通知。見られる人が、自分の分だけ決める
  event_id TEXT NOT NULL REFERENCES events(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  minutes_before INTEGER NOT NULL,     -- 始まりの何分前（負なら後。終日の「当日の朝」）
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX event_reminders_user ON event_reminders(user_id);
