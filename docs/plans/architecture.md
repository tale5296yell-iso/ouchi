# システム構成と DB 設計：おうち

- 状態：**案**（いその承認待ち）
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
- 環境は3つ：開発（端末の中の `wrangler dev`）、仮公開（PR ごと、**ダミーの画像とダミーのデータ**）、本番。仮公開は本番の D1・R2 を使わない。
- 家と車の画像は、本番では R2 に置き、Worker がログインを確かめてから渡す。静的アセット（`public/` など）に入れない。仮公開はリポジトリのダミーの画像を使う。

## 2. 利用者まわりの区別

企画書の「家族のプロフィール、本人のアカウント、通知先の端末を区別する」を、次の4つに分ける。

| 物 | 表 | 説明 | 例 |
|---|---|---|---|
| 家族 | `families` | データの境。すべての表に `family_id` を持たせる | いその家 |
| アカウント | `users` | Google でログインする人。Google の `sub` で見分ける | いそ、配偶者 |
| プロフィール | `members` | 家族の中の人。アカウントが無くてもよい（子ども） | いそ、配偶者、長男、長女 |
| 通知先の端末 | `devices` | Web Push の宛先。1つのアカウントに複数 | いその Android、配偶者の iPhone |

- 予定の「だれの予定か」「対象の子ども」は `members` を指す。「だれが見られるか・変えられるか」は `users`（アカウント）で決める。
- 子どもが将来アカウントを持つときは、その `members` の行に `user_id` を付けるだけでよい。

## 3. DB 設計（D1）

SQL は案。型は SQLite の物。すべての表に `created_at`・`updated_at`（UTC の ISO 文字列）を持たせるが、下では省く。消す物は `deleted_at` で論理削除し、プリントの原本など「消した」と言った物は、後で中身（R2 の物と本文）を本当に消す（[security-privacy-cost.md](security-privacy-cost.md) の4章）。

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
  role TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_by_user_id TEXT REFERENCES users(id)
);

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,          -- Cookie の値のハッシュ
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,     -- Web Push の宛先
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT NOT NULL,               -- 「いその Android」など、本人が分かる名前
  last_seen_at TEXT,
  disabled_at TEXT                   -- 配信が 404/410 で失敗したら止める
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
  revoked_at TEXT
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
  start_at TEXT NOT NULL,            -- 終日なら YYYY-MM-DD
  end_at TEXT NOT NULL,              -- 終わりは含まない
  rrule TEXT,                        -- 繰り返し（RFC 5545）。NULL なら1回だけ
  rrule_until TEXT,                  -- 展開の範囲を絞るための写し
  source TEXT NOT NULL DEFAULT 'local' CHECK (source IN ('local','google')),
  google_calendar_id TEXT, google_event_id TEXT, google_etag TEXT,
  version INTEGER NOT NULL DEFAULT 1,   -- 同時の更新の判定
  deleted_at TEXT
);
CREATE INDEX events_family_range ON events(family_id, start_at);

CREATE TABLE event_members (          -- だれの予定か（子どもの送迎など、複数可）
  event_id TEXT NOT NULL REFERENCES events(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  PRIMARY KEY (event_id, member_id)
);

CREATE TABLE event_exceptions (       -- 繰り返しの特定の回だけの変更・取消
  event_id TEXT NOT NULL REFERENCES events(id),
  original_start TEXT NOT NULL,      -- どの回か（RECURRENCE-ID と同じ考え）
  kind TEXT NOT NULL CHECK (kind IN ('cancelled','modified')),
  start_at TEXT, end_at TEXT, title TEXT, location TEXT, memo TEXT,  -- modified のときの上書き
  PRIMARY KEY (event_id, original_start)
);
```

- 繰り返しの予定は1行で持ち、表示のときに期間を区切って展開する（月間の表示なら、その月だけ）。
- 「この回だけ」「この回以降」「すべて」の変更：この回だけ → `event_exceptions`。この回以降 → 元の行の `rrule` に UNTIL を付けて切り、新しい行を作る（Google カレンダーと同じ扱い）。
- 共有範囲は予定の全体で1つ。1回分だけ共有範囲を広げることはしない（企画書「無断で共有範囲を広げない」）。

### 3.4 車の予約

```sql
CREATE TABLE car_reservations (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  user_id TEXT NOT NULL REFERENCES users(id),      -- 予約した人
  event_id TEXT REFERENCES events(id),             -- 紐づく予定（無くてもよい）
  occurrence_start TEXT,             -- 繰り返しの予定の、どの回か
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,              -- 終わりは含まない（15:30 終わりと 15:30 始まりは重ならない）
  status TEXT NOT NULL CHECK (status IN ('active','cancelled','conflict')),
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX car_active ON car_reservations(family_id, status, start_at);

CREATE TABLE car_rules (              -- 繰り返しの予定に「毎回車を使う」を付けたとき
  event_id TEXT PRIMARY KEY REFERENCES events(id),
  before_min INTEGER NOT NULL DEFAULT 30,
  after_min INTEGER NOT NULL DEFAULT 30,
  materialized_until TEXT NOT NULL   -- どこまで car_reservations の行を作ったか
);
```

**重なりの判定**：2つの区間 [a1, a2) と [b1, b2) は、`a1 < b2 AND b1 < a2` のとき重なる。

**二重予約を防ぐ書き方**：D1（SQLite）には区間の重なりを禁止する制約が無い。そこで、判定と書き込みを**1つの SQL 文**にする。

```sql
INSERT INTO car_reservations (id, family_id, user_id, event_id, occurrence_start, start_at, end_at, status)
SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'active'
WHERE NOT EXISTS (
  SELECT 1 FROM car_reservations
  WHERE family_id = ?2 AND status = 'active'
    AND start_at < ?7 AND ?6 < end_at
);
-- 変わった行が 0 なら重複。重なった予約を読み直して画面に返す
```

- D1 は1つの DB への書き込みを順番に処理する見込みなので、夫婦が同時に予約しても、後の方は「重複」になる。**これは公式で確かめていない**。最初の車の予約の PR で、並行して書き込むテストで確かめる。
- 繰り返しの予定の車：`car_rules` を持ち、先の一定の期間（勧めは 6か月。「決めてほしいこと」2）の回だけ `car_reservations` の行を作る。期間の先は Cron が毎日足す。足すときに重なったら、その回は `conflict` にして本人に知らせる（自動で消したり動かしたりしない）。
- 予定の変更・取消との連動：予定の時間を変えたら、紐づく予約を「同じ差だけずらす」案を出し、重なれば重複の画面を出す。予定を消したら、紐づく予約も消す。繰り返しの1回だけ取り消したら、その回の予約だけ `cancelled`。
- Google 側で予定が変わって車が重なる場合（連携の段階）：新しい予約は確定せず、変更前の予約を残したまま本人に判断を求める（企画書の4）。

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
  due_at TEXT,
  repeat TEXT CHECK (repeat IN ('daily','weekly','monthly')),
  show_on_calendar INTEGER NOT NULL DEFAULT 0,
  event_id TEXT REFERENCES events(id),                  -- 予定への紐づけ
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT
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
  completed_at TEXT NOT NULL,
  undone_at TEXT,                    -- 取り消したとき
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
  deleted_at TEXT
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
  deleted_at TEXT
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
  done_by_user_id TEXT, done_at TEXT,
  undo_until TEXT                    -- 取消ができる期限
);
-- 未購入の同じ品目はリストに1行だけ
CREATE UNIQUE INDEX shopping_open_item ON shopping_entries(family_id, item_id)
  WHERE status = 'open' AND item_id IS NOT NULL;

CREATE TABLE purchases (              -- 購入履歴（店舗・価格は持たない）
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id),
  shopping_entry_id TEXT UNIQUE REFERENCES shopping_entries(id),  -- 1つの完了で1回だけ
  quantity INTEGER NOT NULL,
  purchased_by_user_id TEXT NOT NULL,
  purchased_at TEXT NOT NULL,
  undone_at TEXT
);
```

- **同時の完了**：`UPDATE shopping_entries SET status='done', … WHERE id=? AND status='open'` が1行を変えたときだけ、在庫と `purchases` を書く。同じ `batch` で書き、`purchases.shopping_entry_id` の UNIQUE で二重を防ぐ。後から押した人には「すでに完了しています」と出す。
- **取消**：完了から一定の時間（勧め：10分）は「取り消す」を出し、在庫を戻して `purchases.undone_at` を付ける。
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
  deleted_at TEXT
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
  fire_at TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,   -- 例：prep:<user>:2026-12-17（重複を防ぐ）
  status TEXT NOT NULL CHECK (status IN ('pending','sent','cancelled','failed')),
  sent_at TEXT
);
CREATE INDEX notification_due ON notification_jobs(status, fire_at);
```

- Cron（勧め：5分ごと）が `pending` で `fire_at` を過ぎた物を送る。送る直前に、元の物（予定・ゴミの例外など）がまだ有効か、共有範囲が変わっていないかを読み直す。日付が変わった・消えた物は `cancelled` にする（企画書「日付変更時は古い通知を取り消す」）。
- 明日の準備とゴミ出しが同じ夜に重なるときは、明日の準備の通知にゴミをまとめ、ゴミの個別の前夜の通知は送らない（重複への配慮。「決めてほしいこと」4）。
- **通知の文は受け取る人ごとに作る**。ロック画面に出る文には件名などの詳細を入れず（例：「明日の準備を確認してください」）、タップで専用の画面を開く。

## 4. 共有範囲の出し分け（いちばん大事な所）

### 4.1 決まり

| 物 | 本人 | ほかの家族（大人） | 子ども（将来） |
|---|---|---|---|
| 予定：完全非公開 | すべて | **出さない**（存在も） | 出さない |
| 予定：時間帯のみ共有 | すべて | 時間と「予定あり」だけ（件名・場所・メモ・カテゴリの絵・だれの予定かの子どもを出さない） | 同左 |
| 予定：内容まで共有 | すべて | 件名・日時・共有者・カテゴリ・場所・メモ（Google 由来の予定は件名・日時・共有者だけ） | 同左（場所・メモは後で決める） |
| 車の予約 | すべて | 時間と「車の予約あり」と予約者（紐づく予定の中身は出さない） | 同左 |
| Todo：家族共通・担当者指定 | すべて | すべて | 後で決める |
| Todo：個人用 | すべて | **出さない**（紐づく予定の詳細・写真・履歴・通知も） | 出さない |
| プリントの原本と解析 | すべて | すべて（家族の保護者で共有） | 出さない |

- 非公開の予定に車を付けるとき、保存の前に「車の予約（13:30〜15:30）は家族に見えます」と出す（4.3 の予約者と時間が見えるため）。
- 共有範囲を狭めたとき（内容まで → 時間帯のみ）、すでに家族の端末に残っている控えは、次の読み込みで上書きされる。通知の送信箱の文も作り直す。

### 4.2 守り方

1. **家族向けの読み取りは、必ず「見る人に合わせて削る関数」を通す**。予定なら `projectEventFor(viewer, event)` が `full`・`busy`・`null`（出さない）を返し、API の応答はこの結果だけから作る。`events` の行をそのまま JSON にしない。
2. SQL の段階でも絞る：ほかの家族の `private` の予定は `WHERE NOT (visibility = 'private' AND owner_user_id != :viewer)` で読まない。削る関数と二重にする。
3. 通知・明日の準備・ホームの要約・カレンダーの表示も、同じ削る関数を使う（専用の近道を作らない）。
4. 応答に `Cache-Control: no-store` を付け、CDN やブラウザーの共有キャッシュに残さない。Service Worker は API の応答を保存しない。端末の控え（IndexedDB）は利用者ごとに分け、ログアウトで消す。
5. テスト：共有範囲の組み合わせ（3つの範囲 × 本人・家族 × 予定・通知・準備・ホーム・車）を表にして、API のテストで「出してはいけない文字列（件名など）が応答に無い」ことを確かめる。

## 5. API の権限の設計

すべての API はセッションの Cookie で利用者を決め、その利用者の `family_id` の物だけを扱う（別の家族の ID を指定しても 404）。

| API（例） | だれが | 守ること |
|---|---|---|
| `GET /api/me` | ログインした人 | 本人と家族のプロフィール |
| `GET /api/events?from&to` | 家族の全員 | 4章の出し分け。繰り返しの展開は期間の中だけ |
| `POST /api/events`・`PATCH`・`DELETE` | 予定の本人だけ | `owner_user_id` が本人でなければ 403。`version` が違えば 409 |
| `POST /api/car-reservations` | 家族の大人 | 1文の条件付きの書き込み（3.4）。重複なら 409 と重なった予約（出し分けた物） |
| `GET /api/todos` | 家族の全員 | 個人用は本人の物だけ |
| `PATCH /api/todos/:id`・完了 | 共通・担当者指定は家族の大人、個人用は本人 | 完了は `todo_completions` の主キーで二重を防ぐ |
| `POST /api/shopping/:id/done` | 家族の大人 | 3.8 の1回だけの反映 |
| `GET /api/files/:id` | 親を見られる人 | 親の権限を確かめてから R2 から渡す。`Cache-Control: private, no-store` |
| `GET /api/home-image?state=home|away` | 家族の全員 | 本番は R2 から。仮公開はダミー |
| `POST /api/prints`・`/analyze` | 家族の大人 | 送る前の確認（[security-privacy-cost.md](security-privacy-cost.md) の5章） |
| `POST /api/devices` | 本人 | 本人の端末だけ登録・削除 |
| `POST /api/invitations` | 管理者 | 有効期限つき、1回だけ使える |

- 書き込みの API は、Cookie に `SameSite=Lax` を付けたうえで、`Origin` の確認をする（別のサイトからの書き込みを防ぐ）。
- 管理者（`admin`）ができるのは家族の設定と招待だけ。ほかの人の非公開の予定や個人用の Todo は、管理者でも見られない。

## 6. 決めてほしいこと

1. **子どもが将来アカウントを持ったときに見える範囲**
   - A（勧め）：今は決めず、子どものアカウントを作る段階で決める（DB は `members.role = 'child'` で分けられるようにしておく）
   - B：今、決める（子どもには「内容まで共有」の予定と、家族共通の Todo だけを見せる、など）
2. **繰り返しの予定の車の予約を、どこまで先まで作るか**
   - A（勧め）：6か月先まで（毎日の Cron で足す）
   - B：3か月先まで（重なりに早く気づけるが、先の予約が見えにくい）
   - C：1年先まで
3. **購入完了の取消ができる時間**
   - A（勧め）：10分
   - B：その日のうち
4. **明日の準備とゴミ出しの通知が重なるとき**
   - A（勧め）：明日の準備の通知にまとめ、ゴミの前夜の個別の通知は送らない（朝の通知は送る）
   - B：両方送る
5. **プリントの原本と解析を見られる人**
   - A（勧め）：家族の保護者（大人）の全員
   - B：取り込んだ人だけ（共有するときに選ぶ）
