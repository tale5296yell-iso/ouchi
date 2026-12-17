-- Todo（PR 3-1）。architecture.md の 3.5。足すだけ。
-- 個人用（personal）は作った本人だけが見られる。家族共通（shared）・担当者指定（assigned）は家族が見られる。

CREATE TABLE todos (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  kind TEXT NOT NULL CHECK (kind IN ('shared', 'personal', 'assigned')),
  owner_user_id TEXT NOT NULL REFERENCES users(id),     -- 作った人。個人用なら見られるのはこの人だけ
  assignee_member_id TEXT REFERENCES members(id),       -- 担当者指定のとき
  title TEXT NOT NULL,
  memo TEXT,
  priority INTEGER NOT NULL DEFAULT 1 CHECK (priority BETWEEN 0 AND 3),  -- 低・中・高・緊急
  due_at INTEGER,
  repeat TEXT CHECK (repeat IN ('daily', 'weekly', 'monthly')),
  show_on_calendar INTEGER NOT NULL DEFAULT 0 CHECK (show_on_calendar IN (0, 1)),
  event_id TEXT REFERENCES events(id),                  -- 予定への紐づけ（3-3）
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  CHECK ((kind = 'assigned') = (assignee_member_id IS NOT NULL))
);
CREATE INDEX todos_family ON todos(family_id, deleted_at);

CREATE TABLE todo_items (               -- サブタスク
  id TEXT PRIMARY KEY,
  todo_id TEXT NOT NULL REFERENCES todos(id),
  title TEXT NOT NULL,
  position INTEGER NOT NULL,
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX todo_items_todo ON todo_items(todo_id, position);

CREATE TABLE todo_completions (         -- 完了の履歴。繰り返しは回ごとに1行
  todo_id TEXT NOT NULL REFERENCES todos(id),
  occurrence_key TEXT NOT NULL,         -- 回（D2026-12-16・W2026-12-14〈月曜〉・M2026-12）。1回だけなら 'once'
  completed_by_user_id TEXT NOT NULL REFERENCES users(id),
  completed_at INTEGER NOT NULL,
  undone_at INTEGER,                    -- 取り消したとき
  PRIMARY KEY (todo_id, occurrence_key)
);
CREATE INDEX todo_completions_at ON todo_completions(completed_at);
