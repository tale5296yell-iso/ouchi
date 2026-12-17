-- 非公開のファイル（写真）の共通の仕組み（段階4の 4-0）と Todo の写真（4-7）。architecture.md の 3.6。足すだけ
-- 見える範囲は付けた先（親）に従う。添付だけで範囲を持たない

CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  parent_type TEXT NOT NULL CHECK (parent_type IN ('todo', 'print', 'item', 'home')),
  parent_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,                -- 推測されにくいランダムなキー
  thumb_r2_key TEXT,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER                   -- 消した印。R2 の中身は毎日の Cron が消す
);
CREATE INDEX attachments_parent ON attachments(parent_type, parent_id);
