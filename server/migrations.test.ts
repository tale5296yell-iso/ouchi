import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { migratedSqlite } from './test/d1'

/*
 * migrations/ の SQL を順に SQLite（D1 と同じ方言）に当て、表の決まりが効くかを確かめる。
 * 本番 D1 への移行は本人が許可した本番公開時だけ。仮公開では適用しない。
 */
const dir = path.resolve(import.meta.dirname, '../migrations')

const migrated = migratedSqlite

const now = 1_800_000_000

describe('移行', () => {
  it('ファイル名は 4 桁の通し番号で始まり、重ならない', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql'))
    const nums = files.map((f) => f.slice(0, 4))
    expect(files.every((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))).toBe(true)
    expect(new Set(nums).size).toBe(nums.length)
  })

  it('0011 から後の移行は足すだけ（本番の家族のデータが入った後。表・列の削除や書き換えが無い）', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql') && f >= '0011')
    for (const f of files) {
      const sql = readFileSync(path.join(dir, f), 'utf8')
        .replace(/--.*$/gm, '')
        .replace(/'[^']*'/g, "''")
        .toUpperCase()
      // 0019 の新表の外部キーは、取込取消で元の品が消えた時に関連を外すもの。
      // 移行時に実行する削除文は引き続き禁止。新表の定義末尾だけを区別する。
      let statements = sql
      if (f === '0019_event_shopping.sql') {
        expect(sql.trim()).toMatch(/^CREATE TABLE EVENT_SHOPPING \([^;]+\);$/)
        statements = sql.replace(
          /REFERENCES KONDATE_SHOPPING_ITEMS\(FAMILY_ID, ID\) ON DELETE CASCADE\s*\);\s*$/,
          'REFERENCES KONDATE_SHOPPING_ITEMS(FAMILY_ID, ID));',
        )
      }
      if (f === '0020_event_packing.sql') {
        // トリガーの発火条件だけを除外。本文で既存行に書き込めないことも確認する。
        expect(sql.match(/BEGIN\s+SELECT RAISE\(ABORT, ''\);\s+END;/g)).toHaveLength(4)
        statements = sql
          .replace(/CREATE TRIGGER FREEZE_PREP_(UPDATE|DELETE) BEFORE \1 ON PREP_ITEMS/g, '')
          .replace(
            'CREATE TRIGGER PROTECT_EVENT_PACKING BEFORE UPDATE OF UPDATED_AT, RRULE, START_AT, END_AT, VISIBILITY, DELETED_AT ON EVENTS',
            '',
          )
        expect(statements).not.toMatch(/\bINSERT\s+INTO\b/)
      }
      expect(statements, f).not.toMatch(/\b(DROP|DELETE|UPDATE|RENAME|REPLACE)\b/)
      for (const m of sql.matchAll(/ALTER\s+TABLE\s+\w+\s+(\w+)/g)) expect(m[1], f).toBe('ADD')
    }
  })

  it('こんだての年齢は 0〜17 歳か未登録', () => {
    const db = migrated()
    db.exec(`
      INSERT INTO families VALUES ('f1', 'いその家', 'Asia/Tokyo', 0, 0);
      INSERT INTO members (id, family_id, role, display_name, color, short_label, created_at, updated_at)
        VALUES ('m1', 'f1', 'child', 'こ', '#000', 'こ', 0, 0);
    `)
    db.exec("UPDATE members SET age = 17 WHERE id = 'm1'")
    db.exec("UPDATE members SET age = NULL WHERE id = 'm1'")
    expect(() => db.exec("UPDATE members SET age = 18 WHERE id = 'm1'")).toThrow()
  })

  it('最初の表が作られる', () => {
    const db = migrated()
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => r.name)
    expect(names).toEqual([
      'attachments',
      'car_exceptions',
      'car_reservations',
      'car_rules',
      'devices',
      'event_exceptions',
      'event_members',
      'event_packing',
      'event_packing_guard',
      'event_reminders',
      'event_shopping',
      'events',
      'families',
      'garbage_exceptions',
      'garbage_rules',
      'invitations',
      'kondate_ai_calls',
      'kondate_counters',
      'kondate_import_rows',
      'kondate_imports',
      'kondate_item_barcodes',
      'kondate_item_details',
      'kondate_meal_entries',
      'kondate_ng_foods',
      'kondate_purchases',
      'kondate_recipes',
      'kondate_settings',
      'kondate_shopping_items',
      'login_failures',
      'login_handoffs',
      'members',
      'notification_jobs',
      'notification_settings',
      'oauth_states',
      'prep_items',
      'sessions',
      'todo_completions',
      'todo_items',
      'todos',
      'users',
      'wake_choices',
      'wake_settings',
      'weather_cache',
      'weather_settings',
    ])
  })

  it('家族と大人と子どもを入れられ、1つのアカウントは1人のプロフィールにだけ結び付く', () => {
    const db = migrated()
    db.prepare('INSERT INTO families VALUES (?, ?, ?, ?, ?)').run(
      'f1',
      'いその家',
      'Asia/Tokyo',
      now,
      now,
    )
    db.prepare(
      'INSERT INTO users (id, google_sub, email, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('u1', 'sub1', 'a@example.com', 'いそ', now, now)
    const member = db.prepare(
      'INSERT INTO members (id, family_id, user_id, role, display_name, color, short_label, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    member.run('m1', 'f1', 'u1', 'admin', 'いそ', '#123456', 'い', now, now)
    member.run('m2', 'f1', null, 'child', '子', '#654321', 'こ', now, now)
    expect(() => member.run('m3', 'f1', 'u1', 'adult', '別', '#000000', 'べ', now, now)).toThrow(
      /UNIQUE/,
    )
  })

  it('決まりに合わない値は書けない', () => {
    const db = migrated()
    db.prepare('INSERT INTO families VALUES (?, ?, ?, ?, ?)').run(
      'f1',
      'いその家',
      'Asia/Tokyo',
      now,
      now,
    )
    expect(() =>
      db
        .prepare(
          'INSERT INTO members (id, family_id, role, display_name, color, short_label, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run('m1', 'f1', 'owner', 'x', '#000000', 'x', now, now),
    ).toThrow(/CHECK/)
    expect(() =>
      db
        .prepare(
          'INSERT INTO members (id, family_id, role, display_name, color, short_label, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run('m2', 'nai', 'adult', 'x', '#000000', 'x', now, now),
    ).toThrow(/FOREIGN KEY/)
    expect(() =>
      db
        .prepare(
          'INSERT INTO invitations (id, family_id, token_hash, role, status, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run('i1', 'f1', 'h', 'adult', 'accepted', now, now, now),
    ).toThrow(/CHECK/)
  })
})

describe('予定の表（0006）', () => {
  it('長さ0・逆転した予定と、知らない共有範囲は入らない', () => {
    const db = migrated()
    db.exec(`
      INSERT INTO families VALUES ('f1', 'いその家', 'Asia/Tokyo', 0, 0);
      INSERT INTO users (id, google_sub, email, display_name, created_at, updated_at)
        VALUES ('u1', 'local:u1', '', 'いそ', 0, 0);
    `)
    const ins = db.prepare(
      `INSERT INTO events (id, family_id, owner_user_id, visibility, title, start_at, end_at, created_at, updated_at)
       VALUES (?, 'f1', 'u1', ?, 'x', ?, ?, 0, 0)`,
    )
    expect(() => ins.run('a', 'full', now, now)).toThrow()
    expect(() => ins.run('b', 'full', now + 60, now)).toThrow()
    expect(() => ins.run('c', 'public', now, now + 60)).toThrow()
    ins.run('d', 'busy', now, now + 60)
  })
})
