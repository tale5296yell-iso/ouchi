-- 招待のリンクから始めたログイン（PR 0-4）。Google から戻ったときに、どの招待かを照らす
ALTER TABLE oauth_states ADD COLUMN invite_hash TEXT;
