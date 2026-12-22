-- 旧品は登録元を復元できないため、旧表を読み取り専用で保全する。
CREATE TABLE event_packing (
  id TEXT PRIMARY KEY NOT NULL,
  family_id TEXT NOT NULL REFERENCES families(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  occurrence_key INTEGER NOT NULL CHECK (occurrence_key >= 0),
  member_id TEXT REFERENCES members(id),
  kind TEXT NOT NULL CHECK (kind IN ('item', 'submit', 'lunch')),
  title TEXT NOT NULL,
  checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX event_packing_scope ON event_packing(family_id, event_id, occurrence_key);

-- 新版の予定変更と同一の取引内でだけ使う。車の返却など版だけの更新は対象外。
CREATE TABLE event_packing_guard (
  event_id TEXT PRIMARY KEY NOT NULL REFERENCES events(id),
  version INTEGER NOT NULL
);
CREATE TRIGGER protect_event_packing BEFORE UPDATE OF updated_at, rrule, start_at, end_at, visibility, deleted_at ON events
WHEN EXISTS (SELECT 1 FROM event_packing WHERE family_id = OLD.family_id AND event_id = OLD.id)
 AND NOT EXISTS (SELECT 1 FROM event_packing_guard WHERE event_id = OLD.id AND version = OLD.version)
BEGIN
  SELECT RAISE(ABORT, 'event_packing_guard');
END;

CREATE TRIGGER freeze_prep_insert BEFORE INSERT ON prep_items
BEGIN
  SELECT RAISE(ABORT, 'prep_items_frozen');
END;
CREATE TRIGGER freeze_prep_update BEFORE UPDATE ON prep_items
BEGIN
  SELECT RAISE(ABORT, 'prep_items_frozen');
END;
CREATE TRIGGER freeze_prep_delete BEFORE DELETE ON prep_items
BEGIN
  SELECT RAISE(ABORT, 'prep_items_frozen');
END;
