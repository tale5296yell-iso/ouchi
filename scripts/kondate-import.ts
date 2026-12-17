/*
 * こんだての移し替えの台本の入口（K-5。docs/plans/kondate-merge.md の 5章）。
 * 当日の手順で使う。中身は server/kondate/import/import.ts（単体テストは server/kondate-import.test.ts）。
 *
 *   node --experimental-strip-types scripts/kondate-import.ts <コマンド> [--名前 値 ...]
 *
 * コマンド：
 *   plan        旧の書き出し（--dump）から、おうちに流す SQL（--out）と期待値（--out の隣の .expected.json）を作る
 *               --family 移す先の家族の ID / --members 対応表（{旧の ID: おうちの members の ID か null}）
 *               --target 移す先の members（[{id, role}] の JSON）/ --import-id / --export-ref
 *   queries     照合のために、おうちの D1 で流す SELECT（JSON）を出す（--family）
 *   verify      期待値（--expected）と、queries の結果（--actual。{名前: 行の配列}）を比べる。合わなければ終了コード 1
 *   rollback    kondate_import_rows の行（--rows）から、入れた行だけを戻す SQL（--out）を作る（--family・--import-id）
 *
 * 値（家族の ID・対応表・書き出し）はファイルで渡し、画面・ログ・リポジトリに出さない。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

import {
  actual,
  actualQueries,
  buildSql,
  compare,
  expected,
  type ImportInput,
  readOld,
  rollbackSql,
  type Snapshot,
} from '../server/kondate/import/import.ts'

const [command, ...rest] = process.argv.slice(2)
const args: Record<string, string> = {}
for (let i = 0; i < rest.length; i += 2)
  args[(rest[i] ?? '').replace(/^--/, '')] = rest[i + 1] ?? ''

function need(name: string): string {
  const v = args[name]
  if (!v) throw new Error(`--${name} が要ります`)
  return v
}
const json = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T
const nowSec = () => Math.floor(Date.now() / 1000)

function input(): ImportInput {
  const old = new DatabaseSync(':memory:')
  old.exec(readFileSync(need('dump'), 'utf8'))
  return {
    data: readOld((sql) => old.prepare(sql).all() as Array<Record<string, unknown>>),
    familyId: need('family'),
    memberMap: json(need('members')),
    importId: need('import-id'),
    exportRef: need('export-ref'),
    now: Number(args.now ?? nowSec()),
    targetMembers: json(need('target')),
  }
}

switch (command) {
  case 'plan': {
    const i = input()
    const out = need('out')
    writeFileSync(out, `${buildSql(i).join('\n')}\n`)
    writeFileSync(out.replace(/\.sql$/, '.expected.json'), JSON.stringify(expected(i)))
    console.log(
      `書いた：${out}（${i.data.recipes.length} レシピ・${i.data.shoppingItems.length} 品目）`,
    )
    break
  }
  case 'queries':
    console.log(JSON.stringify(actualQueries(need('family'))))
    break
  case 'verify': {
    const bad = compare(json<Snapshot>(need('expected')), actual(json(need('actual'))))
    if (bad.length > 0) {
      console.error(`照合が合いません（${bad.length} 件）。止めてください：`)
      for (const b of bad.slice(0, 50)) console.error(`- ${b}`)
      process.exit(1)
    }
    console.log('照合：すべて合いました')
    break
  }
  case 'rollback': {
    const sql = rollbackSql(need('family'), need('import-id'), json(need('rows')), nowSec())
    writeFileSync(need('out'), `${sql.join('\n')}\n`)
    console.log(`書いた：${need('out')}（${sql.length} 文）`)
    break
  }
  default:
    console.error('コマンド：plan・queries・verify・rollback')
    process.exit(2)
}
