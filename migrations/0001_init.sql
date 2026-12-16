-- M0 の最初の表：家族・アカウント・プロフィール・招待・セッション（docs/plans/architecture.md の 3.1）
-- 時刻はすべて UNIX 時刻の秒（整数）。仮公開と本番は同じ D1 を使うので、家族のデータが入った後は「足すだけ」にする。

CREATE TABLE families (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Tokyo',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE members (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  user_id TEXT UNIQUE REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('admin', 'adult', 'child')),
  display_name TEXT NOT NULL,
  color TEXT NOT NULL,
  avatar_key TEXT,
  short_label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX members_family ON members(family_id);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  token_hash TEXT NOT NULL UNIQUE,
  invited_email TEXT,
  member_id TEXT REFERENCES members(id),
  role TEXT NOT NULL CHECK (role IN ('admin', 'adult', 'child')),
  status TEXT NOT NULL CHECK (status IN ('open', 'pending_approval', 'used', 'revoked')),
  expires_at INTEGER NOT NULL,
  used_by_user_id TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX invitations_family ON invitations(family_id);

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
