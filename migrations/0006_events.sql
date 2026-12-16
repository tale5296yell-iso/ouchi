-- 予定（PR 2-1）。architecture.md の 3.3。足すだけ。
-- 時刻は UNIX 時刻の秒（分の単位にそろえる）。区間は始まりを含み、終わりを含まない。
-- Google カレンダーの連携は作らないので、google_* と source の列は持たない（decisions.md）。
-- 繰り返し（rrule）の展開と例外の表は 2-5a で使う。列だけ先に置く。

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  owner_user_id TEXT NOT NULL REFERENCES users(id),   -- 登録した本人。編集できるのはこの人だけ
  visibility TEXT NOT NULL CHECK (visibility IN ('private', 'busy', 'full')),
                                                      -- 完全非公開／時間帯のみ共有／内容まで共有
  title TEXT NOT NULL,
  location TEXT,
  memo TEXT,
  category TEXT,
  all_day INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  rrule TEXT,
  rrule_until INTEGER,
  version INTEGER NOT NULL DEFAULT 1,                 -- 同時の更新の判定
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  CHECK (start_at < end_at)
);
CREATE INDEX events_family_range ON events(family_id, start_at);

CREATE TABLE event_members (            -- だれの予定か（子どもの送迎など、複数可）
  event_id TEXT NOT NULL REFERENCES events(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  PRIMARY KEY (event_id, member_id)
);
CREATE INDEX event_members_member ON event_members(member_id);
