-- Web Push の試し（PR 1-1）。architecture.md の 3.1 の devices と、3.10 の notification_jobs

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,     -- Web Push の宛先
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT NOT NULL,               -- 「Android」など、本人が分かる名前
  last_seen_at INTEGER,
  disabled_at INTEGER,               -- 配信が 404/410 で失敗したら止める
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX devices_user ON devices(user_id);

CREATE TABLE notification_jobs (     -- 送る予定の通知（送信箱）
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  ref_type TEXT,
  ref_id TEXT,
  fire_at INTEGER NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,   -- 同じ物を2回送らない
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'cancelled', 'failed')),
  sent_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX notification_due ON notification_jobs(status, fire_at);
