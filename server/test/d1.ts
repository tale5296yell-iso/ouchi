import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

/*
 * テスト用の D1 の代わり。Node の SQLite（D1 と同じ方言）に migrations/ を当て、
 * Worker が使う D1 の形（prepare・bind・first・all・run・batch）だけをまねる。
 */
const dir = path.resolve(import.meta.dirname, '../../migrations')

export function migratedSqlite(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  for (const f of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(path.join(dir, f), 'utf8'))
  }
  return db
}

class Stmt {
  private db: DatabaseSync
  private sql: string
  private args: SQLInputValue[]
  constructor(db: DatabaseSync, sql: string, args: SQLInputValue[] = []) {
    this.db = db
    this.sql = sql
    this.args = args
  }
  bind(...args: unknown[]) {
    return new Stmt(this.db, this.sql, args as SQLInputValue[])
  }
  async first<T>() {
    return (this.db.prepare(this.sql).get(...this.args) ?? null) as T | null
  }
  async all<T>() {
    return { results: this.db.prepare(this.sql).all(...this.args) as T[], success: true }
  }
  async run() {
    const statement = this.db.prepare(this.sql)
    // 読み取りを含む batch でも、同じトランザクションで結果を返す。
    if (statement.columns().length) return { results: statement.all(...this.args), success: true }
    const r = statement.run(...this.args)
    return { success: true, meta: { changes: Number(r.changes) } }
  }
}

export function testD1(db = migratedSqlite()) {
  const d1 = {
    prepare: (sql: string) => new Stmt(db, sql),
    batch: async (stmts: Stmt[]) => {
      db.exec('BEGIN')
      try {
        const out = []
        for (const s of stmts) out.push(await s.run())
        db.exec('COMMIT')
        return out
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
  return { d1: d1 as unknown as D1Database, db }
}
