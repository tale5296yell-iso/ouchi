-- 明日の準備と天気（段階4の 4-3〜4-5）。architecture.md の 3.10。足すだけ

CREATE TABLE weather_settings (        -- 家族の天気の地域（都道府県の番号。都道府県庁の所在地の予報を使う）
  family_id TEXT PRIMARY KEY REFERENCES families(id),
  area TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE weather_cache (           -- 予報の控え（地域ごと。外部への問い合わせを減らす）
  area TEXT PRIMARY KEY,
  fetched_at INTEGER NOT NULL,
  body TEXT NOT NULL
);

CREATE TABLE prep_items (              -- 明日の準備の手入力（学校の持ち物・提出物・お弁当）
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  date TEXT NOT NULL,                  -- 対象の日（日本時間の YYYY-MM-DD）
  member_id TEXT REFERENCES members(id),  -- だれの物か（無ければ家族）
  kind TEXT NOT NULL CHECK (kind IN ('item', 'submit', 'lunch')),
  title TEXT NOT NULL,
  checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX prep_items_day ON prep_items(family_id, date);

CREATE TABLE wake_settings (           -- 起床の目安に使う、人ごとの時間（分）
  member_id TEXT PRIMARY KEY REFERENCES members(id),
  travel_min INTEGER NOT NULL,
  prep_min INTEGER NOT NULL,
  buffer_min INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE wake_choices (            -- 起床の目安の基準にする朝の予定（人ごと・日ごと）
  member_id TEXT NOT NULL REFERENCES members(id),
  date TEXT NOT NULL,
  chosen_by_user_id TEXT NOT NULL REFERENCES users(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  occurrence_key INTEGER NOT NULL,     -- 1回だけの予定は 0
  created_at INTEGER NOT NULL,
  PRIMARY KEY (member_id, date)
);
