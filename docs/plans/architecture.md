# システム構成と DB 設計：おうち

- 状態：**承認済み**（2026-12-16、いそ。決定は [decisions.md](decisions.md)）
- 書いた日：2026-12-16
- 前提：[requirements.md](requirements.md)・[tech-selection.md](tech-selection.md)

## 1. システム構成

```mermaid
flowchart LR
  subgraph 端末["夫婦の端末（Android・iPhone）"]
    PWA["PWA（React）<br/>Service Worker：アプリの枠だけを保存"]
    IDB["IndexedDB<br/>本人の端末だけの読み取りの控え"]
  end
  subgraph CF["Cloudflare（おうち専用）"]
    W["Worker：ouchi<br/>Hono の API＋静的アセット"]
    D1[("D1：ouchi")]
    R2[("R2：ouchi-private<br/>家と車の画像・写真・プリントの原本")]
    Cron["Cron Triggers<br/>通知・繰り返しの先の作成"]
  end
  subgraph 既存["既存のこんだて（変えない）"]
    KW["Worker：kondate"]
    KD1[("D1：kondate")]
  end
  Google["Google<br/>ログイン（OIDC）／カレンダー API"]
  Claude["Claude API<br/>学校プリントの読み取り"]
  Push["ブラウザーの通知の配信<br/>（Google・Apple のサーバー）"]
  Weather["天気の提供元（未定）"]

  PWA <--> W
  PWA --- IDB
  W <--> D1
  W <--> R2
  Cron --> W
  W <--> Google
  W --> Claude
  W --> Push
  W --> Weather
  PWA -. 段階①：リンクだけ .-> KW
  W -. 段階②③：サービス用のトークン（kondate の PR が要る） .-> KW
  KW <--> KD1
```

- おうちは**別の Worker・別の D1・別の R2** にし、こんだての本番の Worker・D1 には触らない（[kondate-integration.md](kondate-integration.md)）。
- 環境は4つ：開発（端末の中の `wrangler dev`）、仮公開（PR ごと、**ダミーの画像とダミーのデータ**）、**限った試験の環境**（本物のログイン・通知の実送信・AI の請求の確認用。夫婦だけが入れる。PR 0-3 までに用意。[security-privacy-cost.md](security-privacy-cost.md) の「決めてほしいこと」4）、本番。仮公開と限った試験の環境は、**本番の D1・R2・本物の自宅画像を使わない**（試験用の D1・R2 とダミーの画像）。一般公開の仮公開からは実送信しない。
- 家と車の画像は、本番では R2 に置き、Worker がログインを確かめてから渡す。静的アセット（`public/` など）に入れない。仮公開はリポジトリのダミーの画像を使う。

## 2. 利用者まわりの区別

企画書の「家族のプロフィール、本人のアカウント、通知先の端末を区別する」を、次の4つに分ける。

| 物 | 表 | 説明 | 例 |
|---|---|---|---|
| 家族 | `families` | データの境。すべての表に `family_id` を持たせる | いその家 |
| アカウント | `users` | Google でログインする人。Google の `sub` で見分ける | いそ、配偶者 |
| プロフィール | `members` | 家族の中の人。アカウントが無くてもよい（子ども） | いそ、配偶者、長男、長女 |
| 通知先の端末 | `devices` | Web Push の宛先。1つのアカウントに複数 | いその Android、配偶者の iPhone |

- **招待の受け方**（「決めてほしいこと」8）：招待リンクを開いた人が Google でログインしたら、
  - 案 A：Google が確かめ済みのメール（`email_verified`）が `invited_email` と一致したときだけ家族に入れ、その `sub` を結び付ける。
  - 案 B：一致を求めず `pending_approval` にし、管理者が名前とメールを見て承認したときに家族に入れる。
  - どちらでも、承認されるまでは家族の情報（家と車の画像を含む）を1つも見せない。
  - 招待の消費と `members` の作成は、`UPDATE invitations SET status='used', used_by_user_id=? WHERE id=? AND status='open' AND expires_at > ?` が1行を変えたときだけ行う。同時に2人が開いても、入れるのは1人だけ（案 A の遷移）。
  - **案 B の遷移**：申請があったとき、`open` → `pending_approval` にして、申請者（`pending_user_id`）と申請の時刻を固定する。管理者が承認するときの消費は `UPDATE invitations SET status='used', used_by_user_id=:pending_user_id WHERE id=:id AND status='pending_approval' AND pending_user_id=:管理者が確認した人 AND expires_at > :now` とし、1行が変わったときだけ `members` を作る（管理者が確認した人と違う人・期限切れ・すでに処理済みでは0行）。承認待ちの間は別の人の申請を受けない（却下したら `open` に戻す）。
  - **案 A・B 共通**：招待の消費、`members` の作成（または既存プロフィールへの `user_id` の紐づけ）は**1つの取引**にする。プロフィールの作成・紐づけが失敗したら、招待だけを使用済みにしない（取引ごと取り消し、招待は元の状態のまま）。D1 の取引の保証が確かめられていない間は、先にプロフィールを作り、その後に招待を消費して、消費が0行ならプロフィールの作成を取り消す順にする。試験：プロフィール作成が失敗したら招待は `open`（案 B なら `pending_approval`）のまま。
- 予定の「だれの予定か」「対象の子ども」は `members` を指す。「だれが見られるか・変えられるか」は `users`（アカウント）で決める。
- 子どもが将来アカウントを持つときは、その `members` の行に `user_id` を付けるだけでよい。

## 3. DB 設計（D1）

SQL は案。型は SQLite の物。すべての表に `created_at`・`updated_at` を持たせるが、下では省く。

### 3.0 時刻の持ち方

- 予定・車の予約・通知など、**重なりや前後を比べる時刻は、整数（UNIX 時刻の秒）で持つ**。文字列の比較にしない（`17:00:00.500Z` と `17:00:00Z` のように桁がそろわない文字列は、比べ方を誤る）。
- 予定と車の予約の時刻は**分の単位にそろえて**（秒は0）保存する。API の入口で、それ以外の値は断る。
- 区間は「始まりを含み、終わりを含まない」。すべての区間の表に `CHECK (start_at < end_at)` を付け、長さ0や逆転した区間を書き込めないようにする。
- 終日の予定は、日本時間の0時の時刻で始まりと終わりを持ち、`all_day = 1` で区別する。
- `created_at` などの記録用の時刻も、同じ整数で持つ。消す物は `deleted_at` で論理削除し、プリントの原本など「消した」と言った物は、後で中身（R2 の物と本文）を本当に消す（[security-privacy-cost.md](security-privacy-cost.md) の4章）。

### 3.1 家族とアカウント

```sql
CREATE TABLE families (
  id TEXT PRIMARY KEY,               -- ランダムな ID（ULID など）
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Tokyo'
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,   -- ログインの Google アカウント
  email TEXT NOT NULL,
  display_name TEXT NOT NULL
);

CREATE TABLE members (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  user_id TEXT UNIQUE REFERENCES users(id),   -- 子どもなどアカウントの無い人は NULL
  role TEXT NOT NULL CHECK (role IN ('admin','adult','child')),
  display_name TEXT NOT NULL,
  color TEXT NOT NULL,               -- 家族ごとの色（タブの色・警告の色と区別する）
  avatar_key TEXT,                   -- R2 のキー（将来）
  short_label TEXT NOT NULL          -- 小さい画面で使う1文字
);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  token_hash TEXT NOT NULL UNIQUE,   -- 招待リンクのトークンのハッシュ（本文は保存しない）
  invited_email TEXT,                -- 招待する相手の Google のメール（「決めてほしいこと」8 が A のとき照合する）
  member_id TEXT REFERENCES members(id),  -- 先に作ったプロフィールに結び付けるとき
  role TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','pending_approval','used','revoked')),
  expires_at INTEGER NOT NULL,
  used_by_user_id TEXT REFERENCES users(id)
);

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,          -- Cookie の値のハッシュ
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,     -- Web Push の宛先
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT NOT NULL,               -- 「いその Android」など、本人が分かる名前
  last_seen_at INTEGER,
  disabled_at INTEGER                   -- 配信が 404/410 で失敗したら止める
);
```

### 3.2 Google の連携（後回しの段階で作る）

```sql
CREATE TABLE google_connections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),  -- 初期は1人1アカウント
  google_sub TEXT NOT NULL,
  scopes TEXT NOT NULL,
  refresh_token_enc TEXT,            -- AES-GCM で暗号化（鍵は Worker の秘密の値）
  status TEXT NOT NULL CHECK (status IN ('active','revoked','error')),
  revoked_at INTEGER
);

CREATE TABLE google_calendars (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES google_connections(id),
  google_calendar_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  selected INTEGER NOT NULL DEFAULT 0,  -- 本人が連携元に選んだか
  sync_token TEXT
);
```

- 連携しただけでは何も共有しない。Google の予定は、本人が選んで共有範囲を付けたときに初めて `events` に入る（企画書の設計案）。選ばなかった予定は D1 にも入れない（取り込みの候補の一覧は、その場で Google から読んで本人にだけ返す）。

### 3.3 予定と繰り返し

```sql
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  owner_user_id TEXT NOT NULL REFERENCES users(id),  -- 登録した本人。編集できるのはこの人だけ
  visibility TEXT NOT NULL CHECK (visibility IN ('private','busy','full')),
                                     -- 完全非公開／時間帯のみ共有／内容まで共有
  title TEXT NOT NULL,
  location TEXT,
  memo TEXT,
  category TEXT,                     -- カテゴリの絵の種類
  all_day INTEGER NOT NULL DEFAULT 0,
  start_at INTEGER NOT NULL,         -- 3.0 の整数の時刻。繰り返しなら最初の回
  end_at INTEGER NOT NULL,           -- 終わりは含まない
  rrule TEXT,                        -- 繰り返し（RFC 5545）。日本時間で展開する（3.3 の下）。NULL なら1回だけ
  rrule_until INTEGER,               -- 展開の範囲を絞るための写し
  source TEXT NOT NULL DEFAULT 'local' CHECK (source IN ('local','google')),
  google_calendar_id TEXT, google_event_id TEXT, google_etag TEXT,
  version INTEGER NOT NULL DEFAULT 1,   -- 同時の更新の判定
  deleted_at INTEGER,
  CHECK (start_at < end_at)
);
CREATE INDEX events_family_range ON events(family_id, start_at);

CREATE TABLE event_members (          -- だれの予定か（子どもの送迎など、複数可）
  event_id TEXT NOT NULL REFERENCES events(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  PRIMARY KEY (event_id, member_id)
);

CREATE TABLE event_exceptions (       -- 繰り返しの特定の回だけの変更・取消
  event_id TEXT NOT NULL REFERENCES events(id),
  occurrence_key INTEGER NOT NULL,   -- どの回か＝元の回の始まりの時刻（RECURRENCE-ID と同じ考え）。動かしても変えない
  kind TEXT NOT NULL CHECK (kind IN ('cancelled','modified')),
  start_at INTEGER, end_at INTEGER, title TEXT, location TEXT, memo TEXT,  -- modified のときの上書き
  PRIMARY KEY (event_id, occurrence_key),
  -- 時刻を変えるときは開始・終了を必ず両方そろえて保存し、正の長さを保証する。
  -- 件名・場所・メモだけの変更と取消は、時刻を両方 NULL にする（元の回の時刻を使う）
  CHECK ((start_at IS NULL AND end_at IS NULL) OR (start_at IS NOT NULL AND end_at IS NOT NULL AND start_at < end_at))
);
CREATE INDEX event_exceptions_moved ON event_exceptions(start_at);  -- 動かした先の時刻でも探す
```

- 繰り返しの予定は1行で持ち、表示のときに期間を区切って展開する（月間の表示なら、その月だけ）。
- **展開は日本時間で行う**。`DTSTART` を `Asia/Tokyo` の日時として持ち、曜日・第何週・月の境は日本時間で決めてから、各回を整数の時刻に戻す。UTC のまま `BYDAY=2SA` を当てると、第2土曜の朝8時（UTC では金曜23時）がずれる。
- **回の識別子**（`occurrence_key`）は「元の回の始まりの時刻」で固定する。回を動かしても、例外・車の予約・Todo の完了・通知は、すべてこの識別子でその回を指す。
- 表示の期間の外にある元の回を、期間の中へ動かした例外も拾う（`event_exceptions.start_at` でも探す）。テスト：月末の回を翌月の初めに動かし、翌月の表示に出ること。
- 「この回だけ」「この回以降」「すべて」の変更：この回だけ → `event_exceptions`。この回以降 → 元の行の `rrule` に UNTIL を付けて切り、新しい行を作る（Google カレンダーと同じ扱い）。
- **「この回だけ」で時刻を変えるとき**：片方（開始だけ・終了だけ）の変更が来ても、サーバーが元の回の長さと合わせて開始・終了の両方を計算して保存し、`start_at < end_at` を満たさなければ 400 で拒否する（上の CHECK でも止まる）。試験：開始を終了より後にする変更は保存されない。件名だけの変更と取消は時刻を NULL で保存でき、元の時刻のまま表示される。
- **「この回以降」の分割で、取消・例外・予約・通知を引き継ぐ**：分割の取引の中で、旧系列の分割点以降の回と新系列の回を、**元の回の始まりの時刻（`occurrence_key`）と新しい開始時刻の差**で1対1に対応づける（例：開始を1時間遅らせたなら、旧の各回の1時間後が新の回）。この対応で、`event_exceptions`・`car_exceptions`・`car_reservations`（`event_id` と `occurrence_key` を付け替える）・通知の予約を新系列へ移し、旧系列に残った分割点以降の行は消す（旧枠が新系列の重複相手にならない）。曜日や第何週を変えるなど、対応が一意に決まらないときは、自動で決めず、対象の回を示して本人に確認する（確認までその分割は確定しない）。試験：来月の送迎を1回取り消した後、今週以降の開始を1時間遅らせても、その回は取り消されたままで、旧枠が重複相手として残らない。
- 共有範囲は予定の全体で1つ。1回分だけ共有範囲を広げることはしない（企画書「無断で共有範囲を広げない」）。

### 3.4 車の予約

```sql
CREATE TABLE car_reservations (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  user_id TEXT NOT NULL REFERENCES users(id),      -- 予約した人
  event_id TEXT REFERENCES events(id),             -- 紐づく予定（無くてもよい）
  occurrence_key INTEGER,            -- 繰り返しの予定の、どの回か（3.3 の回の識別子）。1回だけの予定は 0
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,           -- 終わりは含まない（15:30 終わりと 15:30 始まりは重ならない）
  status TEXT NOT NULL CHECK (status IN ('active','cancelled','conflict')),
  version INTEGER NOT NULL DEFAULT 1,
  CHECK (start_at < end_at)
);
CREATE INDEX car_active ON car_reservations(family_id, status, start_at);
-- 予定の1つの回に、予約の行は1つだけ（取り消した回も行を残すので、作り直しで復活しない）
CREATE UNIQUE INDEX car_one_per_occurrence ON car_reservations(event_id, occurrence_key)
  WHERE event_id IS NOT NULL;

CREATE TABLE car_rules (              -- 繰り返しの予定に「毎回車を使う」を付けたとき
  event_id TEXT PRIMARY KEY REFERENCES events(id),
  before_min INTEGER NOT NULL DEFAULT 30,
  after_min INTEGER NOT NULL DEFAULT 30,
  rule_version INTEGER NOT NULL DEFAULT 1,     -- 予定の繰り返し・時刻・車の前後を変えたら1つ増やす
  materialized_until INTEGER NOT NULL          -- どこまで car_reservations の行を作ったか
);

CREATE TABLE car_exceptions (         -- 「この回だけ車なし」。まだ行を作っていない先の回にも書ける
  event_id TEXT NOT NULL REFERENCES events(id),
  occurrence_key INTEGER NOT NULL,
  PRIMARY KEY (event_id, occurrence_key)
);
```

**重なりの判定**：2つの区間 [a1, a2) と [b1, b2) は、`a1 < b2 AND b1 < a2` のとき重なる。時刻は整数（3.0）なので、文字列の桁の違いで判定を誤らない。

**新しい予約**：判定と書き込みを**1つの SQL 文**にする。

```sql
INSERT INTO car_reservations (id, family_id, user_id, event_id, occurrence_key, start_at, end_at, status)
SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'active'
WHERE NOT EXISTS (
  SELECT 1 FROM car_reservations
  WHERE family_id = ?2 AND status = 'active'
    AND start_at < ?7 AND ?6 < end_at
);
-- 変わった行が 0 なら重複
```

**予約を動かす**（予定の時間を変えた、予約の時間だけを変えた）：自分の行を除いた重複の判定、本人、版を、**同じ1文の条件**に入れる。先に旧い枠を消してから新しい枠を取る方式は使わない（失敗したときに旧い枠を失うため）。

```sql
UPDATE car_reservations
SET start_at = :new_start, end_at = :new_end, version = version + 1
WHERE id = :id AND user_id = :me AND version = :version AND status = 'active'
  AND NOT EXISTS (
    SELECT 1 FROM car_reservations o
    WHERE o.family_id = :family AND o.status = 'active' AND o.id != :id
      AND o.start_at < :new_end AND :new_start < o.end_at
  );
-- 変わった行が 0 なら、重複か版の不一致（読み直して、どちらかを返す）
```

**予定と予約を一緒に保存するときの順番**（予定だけが先に変わらないようにする）

1. 予定の新規：`car_reservations.event_id` は `events(id)` を参照するので、**予約より先に予定の行を作る**（外部キーを有効にした SQLite では、親が無いまま予約を入れるとその場で制約違反になる）。順番は、(a) 予定の行を**仮に**作る（`events.status='pending'` など、家族の一覧・同期・通知に出ない状態）→ (b) 予約を書く（上の INSERT）→ (c) 予約が1行書けたら予定を確定（`pending` → 通常）。(b) が0行（重複）なら、仮の予定の行を消して 409 を返し、予定も予約も残さない。(c) が失敗したら、予約と仮の予定の両方を消す。利用者が「車を予約せず予定だけ保存」を明示的に選んだときだけ、予約なしで予定を確定する。仮の行は一覧・同期・Cron に出さず、一定時間たった `pending` は Cron が消す。外部キー検査を取引の末尾まで遅らせる案（`DEFERRABLE INITIALLY DEFERRED`）は、D1 での動作の保証を確かめてから、上の案の代わりに選べる（PR 2-4 の前の確認）。
2. 予定の変更：予定の更新と予約の移動を、**両方の条件が成立したときだけ確定する1つの単位**にする。(a) 予約を動かす（上の UPDATE）→ (b) 予定を版つきで更新する。(a) が0行なら 409 で予定は変えない。(a) が1行で (b) が0行（版の不一致）なら、予約を**動かす前の時刻・版へ戻す**（戻す UPDATE も `id`・動かした後の版を条件にする）。戻す間に別の人に旧枠を取られたときは、予約を `conflict` にして本人に判断を求め、予定は旧時刻のまま確定しない。**試験（PR 2-4）**：予定の版を不一致にした変更で、予定と予約の**両方の時刻・版が変更前と同じ**であること。予約の移動が0行のとき、予定の時刻・版が変わらないこと。
3. D1 の `batch` がまとめて1つの取引として扱われるなら、1と2の「戻す」処理は要らなくなる。**この保証は公式で確かめていない**（[security-privacy-cost.md](security-privacy-cost.md) の0章）。PR 2-4 の前に確かめる。
4. SQL の引数の書き方は、プレースホルダーに統一する（位置の `?1`・`?2` か、名前の `:new_start`。`?new_start` のような書き方は構文エラーになる）。

**同時の書き込み**：D1 が1つの DB への書き込みを順番に処理するかは**未確認**。PR 2-4 の前に、(1) 公式の説明で保証の範囲を確かめ、(2) 実環境で並行の書き込みの試験をする。この2つは分けて記録する。保証が無く、試験でも二重予約が起きたら、方式を考え直す（例：家族ごとの Durable Object で予約の書き込みを1つずつにする）。考え直すときは設計の PR にする。

**繰り返しの予定の車**

- `car_rules` を持ち、先の一定の期間の回だけ `car_reservations` の行を作る（期間は「決めてほしいこと」2）。期間の先は Cron が毎日足す。
- 回の行は `(event_id, occurrence_key)` で1つだけ。Cron は `INSERT … ON CONFLICT DO NOTHING` で足すので、本人が取り消した回（`cancelled` の行が残る）は復活しない。時刻を変えた回も、同じ行を動かす（2件目は作れない）。
- Cron は、足す直前に `car_rules.rule_version`・`event_exceptions`（取り消し・動かした回）・`car_exceptions`（この回だけ車なし）を同じ処理の中で読み直し、`materialized_until` の更新は「読んだ時の `rule_version` のまま」を条件にする。途中で規則が変わったら、その回の処理を捨てて次の回にやり直す。同じ日に2回動いても、結果が変わらない。
- **予約の追加の条件にも、規則の版と最新の例外を入れる**：読み直しの後に「この回だけ車なし」が保存されると、まだ予約の行が無く一意制約が働かず、古い予約が足されてしまう。そこで、Cron の `INSERT` 自体を「`car_rules.rule_version` が読んだ版のまま、かつ `car_exceptions`・`event_exceptions`（取消）にその回が無い」を `WHERE` に含む1文にする。「この回だけ車なし」の保存は `car_exceptions` を追加した後、その回に `active`・`conflict` の予約があれば同じ取引で `cancelled` にし、かつ `car_rules.rule_version` を1つ増やす（足す側の版の条件が必ず外れ、古い追加が通らない）。進捗（`materialized_until`）の更新が0行のときは、その処理で足した行も残さない（同じ取引にする。取引が使えない場合は足した行を消す）。試験（PR 2-4）：Cron の読み直しの直後に「この回だけ車なし」を保存しても、その回の予約が残らない。進捗の更新が失敗したら古い行が残らない。
- まだ行を作っていない先の回の「この回だけ車なし」は `car_exceptions` に書き、期間に入っても作らない。
- 足すときに重なった回は `conflict` にする（自動で消したり動かしたりしない）。**初版は通知より先なので**、`conflict` の回は、ホームと予定の一覧に「車の予約が重なっています」と出し、本人がその回を開いて、時間を変える・この回は車なしにする、で解消できるようにする（PR 2-5c）。
  - **解消の更新経路**：上の「予約を動かす」UPDATE は `status = 'active'` 限定で、`conflict` の行は動かせず、INSERT も同じ回の一意制約に当たる。そこで、`conflict` の行を対象にした**確定の更新**を別に定める。本人・版・重複の条件を同じ1文に入れ、条件を満たしたときだけ同じ行を `conflict` → `active`（空き枠へ時刻を変えた）か `cancelled`（この回は車なし）にして版を進める。0行なら、重複か版の不一致を読み直して返す。
  - **未確定の回の見え方**：`conflict` の回は、本人の解消画面にだけ出す。家族の一覧・409 の判定・ホームの車の切り替えには、`active` の確定枠だけを使う。試験：時刻を空き枠に変えると `conflict` が `active` になる。`conflict` の回が家族の画面・API に確定枠として出ない。
- 期間の外の単発の予約と、繰り返しの予約のどちらを優先するかは「決めてほしいこと」9。

**予定の変更・取消との連動**：予定の時間を変えたら、紐づく予約を「同じ差だけずらす」案を出し、重なれば重複の画面を出す。予定を消したら、紐づく予約も消す。繰り返しの1回だけ取り消したら、その回の予約だけ `cancelled`。

**Google 側で予定が変わって車が重なる場合**（連携の段階）：新しい予約は確定せず、変更前の予約を残したまま本人に判断を求める（企画書の4）。

### 3.5 Todo

```sql
CREATE TABLE todos (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  kind TEXT NOT NULL CHECK (kind IN ('shared','personal','assigned')),
  owner_user_id TEXT NOT NULL REFERENCES users(id),     -- 作った人。個人用なら見られるのはこの人だけ
  assignee_member_id TEXT REFERENCES members(id),       -- 担当者指定のとき
  title TEXT NOT NULL,
  memo TEXT,
  priority INTEGER NOT NULL CHECK (priority BETWEEN 0 AND 3),  -- 低・中・高・緊急
  due_at INTEGER,
  repeat TEXT CHECK (repeat IN ('daily','weekly','monthly')),
  show_on_calendar INTEGER NOT NULL DEFAULT 0,
  event_id TEXT REFERENCES events(id),                  -- 予定への紐づけ
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER
);

CREATE TABLE todo_items (             -- サブタスク
  id TEXT PRIMARY KEY,
  todo_id TEXT NOT NULL REFERENCES todos(id),
  title TEXT NOT NULL,
  position INTEGER NOT NULL,
  done INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE todo_completions (       -- 完了履歴。繰り返しは回ごとに1行
  todo_id TEXT NOT NULL REFERENCES todos(id),
  occurrence_key TEXT NOT NULL,      -- 繰り返しの回（例：2026-W51）。1回だけなら 'once'
  completed_by_user_id TEXT NOT NULL REFERENCES users(id),
  completed_at INTEGER NOT NULL,
  undone_at INTEGER,                    -- 取り消したとき
  PRIMARY KEY (todo_id, occurrence_key)
);
```

- 毎週の「上履きを洗う」を完了すると、その週の回だけ `todo_completions` に入り、翌週の回は未完了のまま（企画書の例）。
- 個人用の Todo を共通の予定に紐づけても、家族の画面の予定の詳細には出さない（4章の出し分け）。

### 3.6 添付（写真・原本）

```sql
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  parent_type TEXT NOT NULL CHECK (parent_type IN ('todo','print','item','home')),
  parent_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,              -- 推測されにくいランダムなキー
  thumb_r2_key TEXT,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  deleted_at INTEGER
);
```

- 添付の見える範囲は**親に従う**（個人用の Todo の写真は本人だけ）。添付だけで範囲を持たせない（ずれを防ぐ）。

### 3.7 ゴミ出し

```sql
CREATE TABLE garbage_rules (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  name TEXT NOT NULL,                -- 燃えるゴミ など
  rrule TEXT NOT NULL,               -- 例：FREQ=MONTHLY;BYDAY=2WE,4WE
  notify_evening TEXT,               -- 前夜の通知の時刻（例：20:00）
  notify_morning TEXT                -- 当日の朝
);
CREATE TABLE garbage_exceptions (     -- 祝日・年末年始の例外
  rule_id TEXT NOT NULL REFERENCES garbage_rules(id),
  date TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('skip','move')),
  moved_to TEXT,
  PRIMARY KEY (rule_id, date)
);
```

### 3.8 日用品と買い物リスト

```sql
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  name TEXT NOT NULL,
  image_attachment_id TEXT,
  shop_url TEXT,
  location TEXT,                     -- 保管場所
  mode TEXT NOT NULL CHECK (mode IN ('count','level')),
  count INTEGER, reorder_point INTEGER,       -- 個数の管理
  level TEXT CHECK (level IN ('enough','low','out')),  -- 3段階
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER
);

CREATE TABLE item_barcodes (          -- 家族の商品台帳。1つの JAN は家族の中で1品目
  family_id TEXT NOT NULL REFERENCES families(id),
  jan TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES items(id),
  PRIMARY KEY (family_id, jan)
);

CREATE TABLE shopping_entries (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  item_id TEXT REFERENCES items(id), -- 日用品でない物は NULL（手入力）
  title TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL CHECK (source IN ('auto','manual')),
  status TEXT NOT NULL CHECK (status IN ('open','done','removed')),
  done_by_user_id TEXT, done_at INTEGER,
  version INTEGER NOT NULL DEFAULT 1    -- 完了・取消のたびに進める（古い操作を0行にするため）
);
-- 未購入の同じ品目はリストに1行だけ
CREATE UNIQUE INDEX shopping_open_item ON shopping_entries(family_id, item_id)
  WHERE status = 'open' AND item_id IS NOT NULL;

CREATE TABLE purchases (              -- 購入履歴（店舗・価格は持たない）。完了のたびに新しい行
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id),
  shopping_entry_id TEXT REFERENCES shopping_entries(id),
  quantity INTEGER NOT NULL,
  prev_count INTEGER, prev_level TEXT,       -- 完了の前の在庫（取消で戻すため）
  item_version_after INTEGER NOT NULL,       -- 完了で在庫を変えた後の品目の版
  purchased_by_user_id TEXT NOT NULL,
  purchased_at INTEGER NOT NULL,
  undone_at INTEGER
);
-- 1つの買い物の行に、有効な（取り消していない）購入は1つだけ
CREATE UNIQUE INDEX purchases_one_active ON purchases(shopping_entry_id)
  WHERE undone_at IS NULL AND shopping_entry_id IS NOT NULL;
```

- **同時の完了**：`UPDATE shopping_entries SET status='done', version = version + 1, … WHERE id=? AND status='open' AND version=:要求の版` が1行を変えたときだけ、在庫と `purchases` を書く。同じ `batch` で書き、有効な購入の部分 UNIQUE で二重を防ぐ。後から押した人には「すでに完了しています」と出す。
- **行の版**：`shopping_entries` に `version` を持ち、**完了・取消のたびに1つ進める**。完了・取消の要求は、画面を開いたときの版を付けて送る。取消の後に、もう一方の端末から**取消前の古い版**の完了が届いても、版が違うので0行になり、再び加算されない（購入の二重の加算を防ぐ）。取消も、要求の購入 ID が**その行の今の有効な購入**であることを条件にする（古い取消が新しい購入に作用しない）。新しく読み直した後の版での再完了だけを通す。試験（PR 2-9）：A が完了 → A が取消 → B の古い版の完了は0行（在庫は変わらない）。B が読み直して完了すると有効な購入が1件で、在庫は1回分だけ増える。古い購入 ID の取消は新しい購入に効かない。
- **取消**：完了から一定の時間（「決めてほしいこと」3）は「取り消す」を出す。取消は、`purchases.undone_at` を付け、買い物の行を `open` に戻し、在庫を戻す。
  - 在庫を戻す条件：品目の `version` が `item_version_after` のまま（完了の後にだれも在庫を変えていない）なら、`prev_count`・`prev_level` に戻す。「在庫なし」と「残り少ない」は購入でどちらも「十分」になるので、元の段階はこの列で覚える。
  - 完了の後に在庫が変わっていたら、上書きしない。**購入した数を一律に引かない**：誤って2個購入として加算した後に、家族が棚卸しで実数（0個）に直していると、引けば −2個になる。実数への訂正と、消費による減少では戻し方が違う。選択肢は2つ（人が選ぶ。「決めてほしいこと」10）。
    - A（勧め）：版が変わっていたら、個数も3段階も**手動の確認**にする（「在庫を確かめてください」と出し、在庫は変えない）。単純で、数を壊さない。
    - B：在庫の増減の履歴（`stock_events` のように、実数への訂正と消費を区別して残す）を持ち、**完了の後の変化が消費だけで、引いても0未満にならない**と分かる場合だけ自動で引く。実数への訂正が間にあれば手動の確認にする。手間は減るが、履歴の表と試験が増える。
    - どちらでも、**訂正済みの個数を壊さない**ことを試験にする：在庫0で2個購入 → 実数0に訂正 → 取消で在庫が −2 にならない（0のまま、または手動の確認）。
  - 取消で行を `open` に戻すとき、同じ品目の未購入の行がすでにある（取消までの間に自動で足された）なら、戻さずにその行を残す（重複させない）。
- **もう一度の完了**：取り消した行をもう一度完了すると、`purchases` に**新しい行**を足す。有効な購入が1行だけであることは、上の部分 UNIQUE で守る。
- **自動の追加**：在庫を減らして「残り少ない」以下になったとき、`INSERT … ON CONFLICT DO NOTHING`（上の部分 UNIQUE）で1行だけ足す。
- **バーコード**：読み取った JAN で `item_barcodes` を探し、あればその品目を開くだけ（在庫は変えない）。無ければ品名を入れて紐づける。

### 3.9 学校プリント

```sql
CREATE TABLE schools (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  name TEXT NOT NULL
);
CREATE TABLE member_schools (
  member_id TEXT NOT NULL REFERENCES members(id),
  school_id TEXT NOT NULL REFERENCES schools(id),
  PRIMARY KEY (member_id, school_id)
);

CREATE TABLE prints (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  uploaded_by_user_id TEXT NOT NULL REFERENCES users(id),
  school_id TEXT REFERENCES schools(id),
  content_hash TEXT NOT NULL,        -- 再取り込みの重複の判定
  status TEXT NOT NULL CHECK (status IN ('uploaded','analyzing','needs_review','reviewed','failed')),
  summary TEXT,
  ai_model TEXT, ai_input_tokens INTEGER, ai_output_tokens INTEGER,  -- 費用の記録
  deleted_at INTEGER
);
CREATE TABLE print_members (          -- 兄弟共通のお便りは複数
  print_id TEXT NOT NULL REFERENCES prints(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  PRIMARY KEY (print_id, member_id)
);
CREATE TABLE print_fields (           -- AI が抜き出した項目。人が直す
  id TEXT PRIMARY KEY,
  print_id TEXT NOT NULL REFERENCES prints(id),
  kind TEXT NOT NULL CHECK (kind IN ('event','submission','belongings','lunch','meeting_place','fee','child_candidate')),
  payload TEXT NOT NULL,             -- JSON（日時・期限・品目など）
  status TEXT NOT NULL CHECK (status IN ('needs_check','confirmed','registered','ignored')),
  registered_type TEXT, registered_id TEXT   -- 登録した予定・Todo・準備の項目
);
```

- 「日付不明」「弁当の記載なし」は `needs_check` のまま。人が直すまで登録のボタンを出さない。
- **削除の権限は閲覧と分ける**：原本を見られる人と、原本を消せる人を別に決める（「決めてほしいこと」5）。
  - 削除の前の「登録済みの予定○件・Todo ○件」は、**消そうとしている人が見られる物だけ**を数える。
  - 「一緒に消す」は、予定・Todo の1件ごとに、その人が変えられるか（予定の本人か、など）を確かめ直し、変えられない物は残す。
  - `print_fields.registered_id` は、見る人がその登録先を見られないときは返さない（4章の関連先の決まり）。
  - **案 C（取り込んだ人だけに見せる）での権限**：共有状態は `prints.shared_with`（`owner_only` または共有した大人の `user_id` の一覧）で持つ。見られる人・削除できる人・再解析（`/analyze`）と外部への送信を起こせる人を、**この状態から1か所の関数で決める**。C では、共有する前は取り込んだ人だけが閲覧・削除・解析・送信できる。共有した後も、削除と送信は取り込んだ人だけ（共有された大人は閲覧のみ）が基本とし、明示的に許可した大人にだけ削除・送信を認める案も選べる（人が決める。「決めてほしいこと」5 の C）。**閲覧できない人は、解析の送信も利用枠の確保もしない**（権限の確認を、送信と枠の確保より前にする）。試験：閲覧できない大人が `/analyze` を呼んでも、外部への送信が0回で、月の利用枠が減らず、404 になる。
- 持ち物と弁当は、行事の**前夜の準備**（明日の準備）に入る。提出物は**期限の Todo** になる（企画書の連携の例）。

### 3.10 明日の準備と通知

```sql
CREATE TABLE prep_items (             -- 明日の準備の持ち物のチェック
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  date TEXT NOT NULL,                -- 対象の日
  member_id TEXT REFERENCES members(id),
  title TEXT NOT NULL,
  source_type TEXT, source_id TEXT,  -- プリントの項目など
  checked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE wake_settings (          -- 起床目安の計算に使う、人ごとの時間
  member_id TEXT PRIMARY KEY REFERENCES members(id),
  travel_min INTEGER, prep_min INTEGER, buffer_min INTEGER
);

CREATE TABLE wake_choices (           -- 起床目安の基準にする朝の予定（人ごと・日ごと）
  member_id TEXT NOT NULL REFERENCES members(id),
  date TEXT NOT NULL,                -- 対象の日（日本時間の YYYY-MM-DD）
  chosen_by_user_id TEXT NOT NULL REFERENCES users(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  occurrence_key INTEGER NOT NULL,   -- 3.3 の回の識別子
  PRIMARY KEY (member_id, date)
);

CREATE TABLE notification_settings (
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                -- prep_evening / garbage_evening / garbage_morning / event
  enabled INTEGER NOT NULL DEFAULT 1,
  time TEXT,                         -- 例：21:00
  PRIMARY KEY (user_id, kind)
);

CREATE TABLE notification_jobs (      -- 送る予定の通知（送信箱）
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  ref_type TEXT, ref_id TEXT,
  fire_at INTEGER NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,   -- 例：prep:<user>:2026-12-17（重複を防ぐ）
  status TEXT NOT NULL CHECK (status IN ('pending','sent','cancelled','failed')),
  sent_at INTEGER
);
CREATE INDEX notification_due ON notification_jobs(status, fire_at);
```

- **起床目安**：`wake_choices` で、だれの・どの日の・どの予定の回を基準にするかを本人（子どもは保護者）が選ぶ。選ぶまでは目安を出さない。選んだ予定が取り消された・時刻が変わった・共有範囲が変わって選んだ人が見られなくなったときは、選び直しを求める（古い時刻で計算しない）。目安は**選んだ人だけ**に出し、家族の画面・通知には出さない（非公開の予定の時刻が推測できるため）。
- Cron（勧め：5分ごと）が `pending` で `fire_at` を過ぎた物を送る。送る直前に、元の物（予定・ゴミの例外など）がまだ有効か、共有範囲が変わっていないかを読み直す。日付が変わった・消えた物は `cancelled` にする（企画書「日付変更時は古い通知を取り消す」）。
- 明日の準備とゴミ出しが同じ夜に重なるときは、明日の準備の通知にゴミをまとめ、ゴミの個別の前夜の通知は送らない（重複への配慮。「決めてほしいこと」4）。
- **通知の文は受け取る人ごとに作る**。プッシュ通知の文は、**本人宛てでも件名・場所・子どもの名前を入れない**（例：「明日の準備を確認してください」「予定の通知があります」）。端末をロックしたままでも通知は読めるため。タップしてアプリを開き、ログインを確かめた画面でだけ、その人が見られる範囲の詳細を出す。

## 4. 共有範囲の出し分け（いちばん大事な所）

### 4.1 決まり

| 物 | 本人 | ほかの家族（大人） | 子ども（将来） |
|---|---|---|---|
| 予定：完全非公開 | すべて | **出さない**（存在も） | 出さない |
| 予定：時間帯のみ共有 | すべて | 時間と「予定あり」だけ。**本人（予定を登録した人）の色・1文字を出すかは「決めてほしいこと」12**（A：出さない、B：出す）。件名・場所・メモ・カテゴリの絵・**対象の家族（子どもなど）の色や1文字**を出さない | 同左 |
| 予定：内容まで共有 | すべて | 件名・日時・共有者・対象の家族・カテゴリ・場所・メモ（Google 由来の予定は件名・日時・共有者だけ） | 同左（場所・メモは後で決める） |
| 車の予約 | すべて | 時間と「車の予約あり」の定型文。**予約者を出すかは「決めてほしいこと」6**。紐づく予定の ID・回（`event_id`・`occurrence_key`）・中身は出さない | 同左 |
| Todo：家族共通・担当者指定 | すべて | すべて。ただし紐づく予定は、見る人に見える場合だけ（4.2 の3） | 後で決める |
| Todo：個人用 | すべて | **出さない**（紐づく予定の詳細・写真・履歴・件数・通知も） | 出さない |
| プリントの原本と解析 | すべて | 「決めてほしいこと」5 | 出さない |

- 車の予約の項目は、**ふだんの一覧と、重複のとき（409）の応答で同じ**にする。重複の画面だけ予約者や元の予定が見える、ということを作らない。`occurrence_key` は元の予定の始まりの時刻なので、予約の枠とは別の時刻を漏らす。家族向けには返さない。
- 非公開の予定に車を付けるとき、保存の前に「車の予約（13:30〜15:30）は家族に見えます」と出す（予約者を出す案なら「あなたの名前と時間が見えます」）。

### 4.2 守り方

1. **家族向けの読み取りは、必ず「見る人に合わせて削る関数」を通す**。予定なら `projectEventFor(viewer, event)` が `full`・`busy`・`null`（出さない）を返し、API の応答はこの結果だけから作る。`events` の行をそのまま JSON にしない。
2. SQL の段階でも絞る：ほかの家族の `private` の予定は `WHERE NOT (visibility = 'private' AND owner_user_id != :viewer)` で読まない。削る関数と二重にする。
3. **関連先も見る人ごとに判定する**。家族共通の Todo の `event_id`、プリントの `registered_id`、明日の準備の `source_id` など、別の物を指す参照は、見る人がその先を見られないなら**参照ごと返さない**（`null`）。後から予定を完全非公開にしたとき、共通の Todo から予定があることをたどれないようにする。
   - **ID を隠すだけでなく、状態・種類・紐づけの事実も隠す**。共有プリントから一方が個人用 Todo を作ったとき、`registered_id` を隠しても `status=registered` と `registered_type` が残ると、もう一方に登録の事実が分かる。関連の開示は本体とは別に判定し、見る人に先が非公開なら、`status`・`registered_type`・`registered_id` を**すべて「未登録」と区別できない応答**（`status` は未登録のまま、種類と ID は `null`）にする。
   - **時間帯のみの予定は、内容との対応を返さない**。時間帯だけ見える予定と、家族共通の Todo「歯医者の準備」や原本の項目を結び付けて返すと、時間枠の用件が特定できる。見る人が予定を `busy`（時間帯のみ）でしか見られないときは、Todo・プリントの項目からその予定への参照も、予定側からそれらへの参照も返さない（`null`）。
   - 試験：個人用 Todo に登録済みのプリントは、ほかの家族の応答では「未登録」と区別できない。時間帯のみの予定に紐づく共通 Todo は、家族の応答でその予定への対応が出ない。
4. **見られない物と、無い物を同じ応答にする**。見る人に見えない予定・Todo を ID で指定されたら、403 ではなく、無いときと同じ 404 を返す（403 と 404 の違いで存在が分かるため）。予定の変更で「本人でない」の 403 を返すのは、その人に予定が見えている（時間帯のみ・内容まで共有）ときだけ。
5. **集計の前に除く**。個人用の Todo・完全非公開の予定は、件数・進捗・履歴・添付の数・明日の準備の項目・通知の回数を数える**前に**、見る人ごとに除く。テスト：ほかの家族の個人用の Todo が「ある場合」と「0件の場合」で、家族の側の応答と通知の回数がまったく同じであること。
6. 通知・明日の準備・ホームの要約・カレンダーの表示も、同じ削る関数を使う（専用の近道を作らない）。
7. 応答に `Cache-Control: no-store` を付け、CDN やブラウザーの共有キャッシュに残さない。Service Worker は API の応答を保存しない。
8. テスト：共有範囲の組み合わせ（3つの範囲 × 本人・家族 × 予定・通知・準備・ホーム・車・Todo の関連先）を表にして、API のテストで「出してはいけない文字列（件名・子どもの名前など）と参照の ID が応答に無い」ことを確かめる。

### 4.3 端末の控えの失効

端末の控え（IndexedDB、[requirements.md](requirements.md) の6.4）は、共有を取り消した後も古い件名が残る心配がある。家族が一度「内容まで共有」の予定を開いた後、本人が完全非公開にすると、次の一覧にはその行自体が来ないので、「来た行で上書きする」だけでは古い件名が残る。

- **期間ごとに置き換える**：一覧を読み直したら、その期間の控えを**全部入れ替える**（来なかった行は消す）。詳細・明日の準備・ホームの控えも、同じ期間の物は消す。
- **取り消しの知らせは、非公開の存在を漏らさない作りにする**。削除した ID を家族全員の同期にそのまま載せると、一度も共有していない予定・個人用 Todo を消しただけで、相手に ID が届く。一方、現在の可視性だけで絞ると、共有をやめた行を相手の端末から消せない。2案を比べる（人が選ぶ。「決めてほしいこと」11）。
  - A（勧め）：**以前その人に渡した参照だけを失効させる**。サーバーは、見る人ごとに「この人に渡した ID」（`sync_grants(viewer_user_id, kind, id)` のような記録、または期間ごとの版）を持ち、取り消しの知らせは**その人に渡したことのある ID だけ**を返す。一度も共有していない物の削除は、相手には何も届かない。記録は個人用・完全非公開の物の ID を含まないよう、渡した範囲だけを持つ。
  - B：**個別の ID を渡さず、対象範囲を再取得させる**。共有範囲が狭まった・消えたことを「この期間（種類）を読み直してください」とだけ知らせ、端末は上の「期間ごとに置き換える」で入れ替える。ID は漏れないが、読み直しの通信が増える（通知の回数・料金は費用文書の見積もりに入れる）。
  - 試験：非公開のまま削除したとき、家族側の同期結果が**削除前後で変わらない**。共有から非公開に変えたとき、家族側の端末から古い詳細が消える。
- ログアウト・401・家族から抜けたときは、控えを全部消す。古い控えに戻らない。
- 通信が切れている間は、すぐには消せない。ほかの家族の物の控えをどう持つかは「決めてほしいこと」7。

## 5. API の権限の設計

すべての API はセッションの Cookie で利用者を決め、その利用者の `family_id` の物だけを扱う（別の家族の ID を指定しても 404）。

| API（例） | だれが | 守ること |
|---|---|---|
| `GET /api/me` | ログインした人 | 本人と家族のプロフィール |
| `GET /api/events?from&to` | 家族の全員 | 4章の出し分け。繰り返しの展開は期間の中だけ（動かした回の例外も拾う） |
| `POST /api/events`・`PATCH`・`DELETE` | 予定の本人だけ | 見えない予定は 404、見えるが本人でなければ 403。`version` が違えば 409。車を付けた保存の順番は 3.4 |
| `POST /api/car-reservations`・`PATCH` | 家族の大人（変更は予約した本人） | 1文の条件付きの書き込み（3.4）。重複なら 409 と、重なった予約（4.1 の車の予約の項目だけ）。**予定・回に紐づけるとき**は、サーバーで次を確かめる：同じ家族の予定であること、**その予定を編集できる人**であること（配偶者が登録した閲覧専用の予定に、別の人が予約を付けられない）、回が有効であること（繰り返しなら存在する回、取消でない回）。予定付きなら `occurrence_key` を**必須**にし（単発は 0）、サーバーで決める（クライアントの値を信用せず、NULL で別時刻の2行が入らない）。見えない予定と存在しない予定は、同じ 404 を返す |
| `GET /api/todos` | 家族の全員 | 個人用は本人の物だけ。関連先は 4.2 の3 |
| `PATCH /api/todos/:id`・完了 | 共通・担当者指定は家族の大人、個人用は本人 | 見えない Todo は 404。完了は `todo_completions` の主キーで二重を防ぐ |
| `POST /api/shopping/:id/done`・取消 | 家族の大人 | 3.8 の1回だけの反映と取消 |
| `GET /api/files/:id` | 親を見られる人 | 親の権限を確かめてから R2 から渡す。見えなければ 404。`Cache-Control: private, no-store` |
| `GET /api/home-image?state=home|away` | 家族の全員（承認済み） | 本番は R2 から。仮公開はダミー。ログインしていなければ画像の中身を返さない |
| `POST /api/prints`・`/analyze` | 家族の大人（案 C では取り込んだ人と、許可された大人だけ。3.9） | 閲覧の権限を確かめてから、送る前の確認と月の上限の確保（[security-privacy-cost.md](security-privacy-cost.md) の5・6章） |
| `DELETE /api/prints/:id` | 「決めてほしいこと」5 | 3.9 の削除の権限 |
| `GET /api/sync?since` | 家族の全員 | 4.3 の取り消しの知らせ |
| `POST /api/devices` | 本人 | 本人の端末だけ登録・削除 |
| `POST /api/invitations` | 管理者 | 宛先のメールつき、有効期限つき、1回だけ使える（2章） |

- 書き込みの API は、Cookie に `SameSite=Lax` を付けたうえで、`Origin` の確認をする（別のサイトからの書き込みを防ぐ）。
- 管理者（`admin`）ができるのは家族の設定と招待だけ。ほかの人の非公開の予定や個人用の Todo は、管理者でも見られない。

## 6. 決めてほしいこと

1. **子どもが将来アカウントを持ったときに見える範囲**
   - → **決定：A**（2026-12-16 いそ）
   - A（勧め）：今は決めず、子どものアカウントを作る段階で決める（DB は `members.role = 'child'` で分けられるようにしておく）
   - B：今、決める（子どもには「内容まで共有」の予定と、家族共通の Todo だけを見せる、など）
2. **繰り返しの予定の車の予約を、どこまで先まで作るか**（短いほど行の数と作り直しの負担が減り、長いほど先の重なりに早く気づける）
   - → **決定：B**（2026-12-16 いそ）
   - A：3か月先まで（行は少ないが、半年後の重なりは3か月前まで分からない）
   - B（勧め）：6か月先まで
   - C：1年先まで（いちばん早く気づけるが、行が多い）
3. **購入完了の取消ができる時間**
   - → **決定：A**（2026-12-16 いそ）
   - A（勧め）：10分
   - B：その日のうち
4. **明日の準備とゴミ出しの通知が重なるとき**
   - → **決定：A**（2026-12-16 いそ）
   - A（勧め）：明日の準備の通知にまとめ、ゴミの前夜の個別の通知は送らない（朝の通知は送る）
   - B：両方送る
5. **プリントの原本と解析を見られる人、消せる人**
   - → **決定：A**（2026-12-16 いそ）
   - A（勧め）：見られるのは家族の大人の全員、原本を消せるのは取り込んだ人だけ
   - B：見られるのも消せるのも家族の大人の全員（一緒に消せるのは、その人が変えられる予定・Todo だけ）
   - C：見られるのは取り込んだ人だけ（共有するときに選ぶ）。共有状態の持ち方と、共有後の削除・再解析・外部送信の権限は 3.9。既定は「共有後も、削除と送信は取り込んだ人だけ」。別案は「明示的に許可した大人にも認める」
6. **車の予約で家族に見せる物**（両案とも、紐づく予定の ID・回・中身は出さない。ふだんの一覧と重複の画面で同じ項目）
   - → **決定：B**（2026-12-16 いそ）
   - A：時間と「車の予約あり」だけ。予約者も出さない（非公開の予定を守る。調整は口頭で）
   - B：時間と予約者を出す（だれに相談すればよいか分かる）。非公開の予定に車を付けるとき、名前が見えることを保存の前に示す
7. **ほかの家族の物の、端末の控え**（通信が切れている間は、共有を取り消しても控えを消せない）
   - → **決定：A**（2026-12-16 いそ）
   - A：ほかの家族の物の詳細（件名など）は端末に保存しない。通信が無いときは、ほかの家族の予定は「予定あり」の時間だけ出す
   - B：期限つき（例：24時間）で保存し、期限までは共有を取り消した後も見え得ることを、共有範囲を変える画面で示す
8. **招待した相手の確かめ方**（2章）
   - → **決定：A**（2026-12-16 いそ）
   - A（勧め）：招待のときに相手の Google のメールを入れ、ログインした人の確かめ済みのメールと一致したときだけ入れる
   - B：一致を求めず、管理者がログインした人を見て承認する
9. **繰り返しの予定の車と、先の期間の外の単発の予約が重なるとき**
   - → **決定：A**（2026-12-16 いそ）
   - A：期間の外の単発の予約も、繰り返しの車の規則と重なるなら確定させない
   - B：先に確定した単発の予約を優先し、繰り返しの側のその回は `conflict`（未確定）と表示して本人に直してもらう
10. **購入の取消の後に在庫が変わっていたとき**（3.8）
   - → **決定：A**（2026-12-16 いそ）
    - A（勧め）：個数も3段階も手動の確認にする（在庫は変えない）
    - B：増減の履歴を持ち、消費だけが間にあって0未満にならない場合だけ自動で引く
11. **共有をやめた物を、家族の端末から消す知らせの作り**（4.3）
   - → **決定：A**（2026-12-16 いそ）
    - A（勧め）：以前その人に渡した参照だけを失効させる（渡した ID の記録を持つ）
    - B：個別の ID は渡さず、対象範囲を読み直させる（通信が増える）
12. **「時間帯のみ共有」の予定で、登録者の色・頭文字を出すか**（[requirements.md](requirements.md) の7章 5）
   - → **決定：A**（2026-12-16 いそ）
    - A（勧め）：出さない（「14:00〜15:00 予定あり」だけ）
    - B：出す（家族の調整はしやすいが、だれの予定かは伝わる）。保存前に説明を出す

## 7. レビュー対応

### 重点レビュー（2回目）2026-12-16 / 対象のコミット `9d84de0642e8a7334d632d49119828261a38184e` / レビュー ID 6366353250

| 指摘 | 対応 | 直した場所 |
|---|---|---|
| P1-1 新規の予定と予約の順番 | 予定を仮に作り、予約を書き、確定する順にした。重複なら仮の行を消す | 3.4 の保存の順番の1 |
| P1-2 予定の更新が0行のとき | 両方の条件が成立したときだけ確定。予約を戻す手順と試験を追加。SQL の引数を `:name` に統一 | 3.4 |
| P1-3 規則・例外の照合 | Cron の追加の条件に規則の版と例外を含め、「車なし」の保存で版を進める | 3.4 の繰り返しの車 |
| P1-4 この回以降の分割 | 回の対応づけで取消・例外・予約・通知を新系列へ移す | 3.3 |
| P1-5 競合した回の解消 | `conflict` から `active`・`cancelled` への確定の更新と、未確定の見え方を追加 | 3.4 |
| P1-6 紐づけの権限 | 編集権限・有効な回・回の必須化を API の表に追加 | 5 章 |
| P1-7 取り消しの知らせ | 2案（渡した参照の失効／範囲の再取得）を比べ、「決めてほしいこと」11 に追加 | 4.3 |
| P1-8 関連先の状態・紐づけ | 状態・種類も隠し、時間帯のみの予定との対応を返さない | 4.2 の3 |
| P1-9 招待の承認 | 案 B の遷移と、プロフィール作成の失敗時の扱いを追加 | 2 章 |
| P1-10 古い完了操作 | 行の版を完了・取消ごとに進め、古い版を0行にする | 3.8 |
| P1-11 在庫の訂正後の取消 | 2案を書き、「決めてほしいこと」10 に追加 | 3.8 |
| P1-12 仮公開と実送信の環境 | 両案の境界と用意する時点を明記 | 1 章、security-privacy-cost.md、roadmap.md |
| P1-13 並行試験 | 1回でも二重予約なら採用を止める。試験を PR 2-4 の中・取り込み条件にそろえた | tech-selection.md ほか |
| P1-14 例外回の時刻 | CHECK 制約と、時刻を両端そろえて保存する決まりを追加 | 3.3 |
| P1-15 原本の削除・解析の権限 | 案 C の共有状態と権限、閲覧できない人は送信・枠の確保をしない | 3.9、5 章 |
| P1-16 時間帯のみの登録者の印 | A・B の2案にして「決めてほしいこと」12 に追加。受け入れ例と合わせた | requirements.md、4.1 |
| 必須-1 古い版の合格条件 | 3つの合格条件に分けた | kondate-integration.md |
| 必須-2 初版の組み合わせ | 5-B なら 3-5 を初版に含める説明を追加 | roadmap.md |
