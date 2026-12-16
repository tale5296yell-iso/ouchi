-- Google のログインの途中の記録（PR 0-3）。どちらも使ったら消す、短い期限の行
--
-- oauth_states：Google に送り出したときの state。戻ってきたときに1回だけ使う
-- login_handoffs：本番の URL でログインした後、仮公開の URL へセッションを渡す1回だけの合言葉
-- （Google に登録できる戻り先は決まった URL だけなので、仮公開の URL では本番の URL を経由する）

CREATE TABLE oauth_states (
  state_hash TEXT PRIMARY KEY,
  code_verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  return_origin TEXT NOT NULL,
  handoff_nonce_hash TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE login_handoffs (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  target_origin TEXT NOT NULL,
  handoff_nonce_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
