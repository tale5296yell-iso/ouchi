import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/*
 * migrations/ の SQL を順に SQLite（D1 と同じ方言）に当て、表の決まりが効くかを確かめる。
 * 本物の D1 には、仮公開と本番の公開の前に wrangler が当てる（.github/workflows/preview.yml・deploy.yml）。
 */
const dir = path.resolve(import.meta.dirname, '../migrations')

function migrated(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  for (const f of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(path.join(dir, f), 'utf8'))
  }
  return db
}

const now = 1_800_000_000

describe('移行', () => {
  it('ファイル名は 4 桁の通し番号で始まり、重ならない', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql'))
    const nums = files.map((f) => f.slice(0, 4))
    expect(files.every((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))).toBe(true)
    expect(new Set(nums).size).toBe(nums.length)
  })

  it('最初の表が作られる', () => {
    const db = migrated()
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => r.name)
    expect(names).toEqual(['families', 'invitations', 'members', 'sessions', 'users'])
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
    db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?)').run(
      'u1',
      'sub1',
      'a@example.com',
      'いそ',
      now,
      now,
    )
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
