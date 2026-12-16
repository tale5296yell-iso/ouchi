// ビルドの成果物（dist/）に、設計の資料（docs/design/）の素材が混ざっていないかを確かめる。
//
// 家と車の絵などは、ログインの後に API から配る（静的なファイルに入れない。CLAUDE.md・AGENTS.md）。
// 1. dist/ のどのファイルも、docs/design/ のどのファイルとも中身が同じでない（ハッシュで比べる）
// 2. src/・public/・index.html から docs/ を参照していない（変換・埋め込みされて 1 をすり抜けないように）
// 見つかったら終了コード 1 で止まる。
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('..', import.meta.url).pathname

function walk(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const problems = []

const distDir = join(root, 'dist')
if (!existsSync(distDir)) {
  console.error('dist/ がありません。先にビルドする')
  process.exit(1)
}

const designHashes = new Map(
  walk(join(root, 'docs/design')).map((p) => [sha(p), relative(root, p)]),
)
for (const p of walk(distDir)) {
  const from = designHashes.get(sha(p))
  if (from) problems.push(`${relative(root, p)} は ${from} と同じ中身`)
}

const sources = [
  ...walk(join(root, 'src')),
  ...walk(join(root, 'public')),
  join(root, 'index.html'),
]
for (const p of sources) {
  if (!/\.(tsx?|jsx?|css|html|json|svg)$/.test(p)) continue
  // import・url()・src=・href= で docs/ を指していないか（説明の文に書いた docs/ は対象外）
  const ref = /(?:from\s*|import\(\s*|url\(\s*|(?:src|href)\s*=\s*)['"]?[^'")\s]*docs\//
  if (ref.test(readFileSync(p, 'utf8'))) {
    problems.push(`${relative(root, p)} が docs/ を参照している`)
  }
}

if (problems.length > 0) {
  console.error('素材の検査で止めました（家と車の絵などは静的なファイルに入れない）:')
  for (const m of problems) console.error(`- ${m}`)
  process.exit(1)
}
console.log(`素材の検査：問題なし（dist/ のファイル ${walk(distDir).length} 個）`)
