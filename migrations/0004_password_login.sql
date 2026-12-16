-- ログインを Google から ID とパスワードに切り替える（2026-12-16 いその変更）。足すだけ。
-- users の google_sub・email は使わなくなる（NOT NULL なので、新しい行には 'local:<id>' と '' を入れる）。
-- oauth_states・login_handoffs も使わなくなる（中身は空のまま残す）。

ALTER TABLE users ADD COLUMN login_id TEXT;
ALTER TABLE users ADD COLUMN password_hash TEXT;
CREATE UNIQUE INDEX users_login_id ON users(login_id);

-- ログインの失敗の記録。続けて失敗したら、しばらく止める
CREATE TABLE login_failures (
  login_id TEXT NOT NULL,
  failed_at INTEGER NOT NULL
);
CREATE INDEX login_failures_login ON login_failures(login_id, failed_at);
