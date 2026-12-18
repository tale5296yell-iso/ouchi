/*
 * U2 の画面比較（home-u2.md の 12.4、CLAUDE.md の「画面のデザインレビュー」）。
 * 決まった場面を、変更の前（main のビルド）と後（今のビルド）で撮り、左右に並べた1枚にまとめる。
 * 架空のデータと代わりの家・車の絵だけを使う。画像は手元に置き、リポジトリ・PR には置かない。
 *
 *   pnpm build
 *   node scripts/shots-u2.mjs <出力先> [--base <main のビルドのフォルダー>] [--path /] [--only 1310,1410-sheet*]
 *
 * main のビルドの作り方の例：
 *   git worktree add /tmp/ouchi-main origin/main && (cd /tmp/ouchi-main && pnpm install && pnpm build)
 *   node scripts/shots-u2.mjs out --base /tmp/ouchi-main/dist
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const args = process.argv.slice(2)
const outDir = path.resolve(args[0] ?? 'shots-u2')
const opt = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const base = opt('--base')
const target = opt('--path') ?? '/'
/** 撮る場面を絞る（id。カンマ区切り。末尾の * は前方一致） */
const only = opt('--only')?.split(',')

/** 場面（home-u2.md の 12.4） */
export const SCENES = [
  { id: '1310', label: '13:10 予約まであと20分', env: { SHOTS_TIME: '13:10' } },
  { id: '1410', label: '14:10 予約中', env: { SHOTS_TIME: '14:10' } },
  {
    id: '1410-next',
    label: '14:10 連続する予約',
    env: { SHOTS_TIME: '14:10', SHOTS_SCENE: 'next-car' },
  },
  { id: '2010', label: '20:10 明日の持ち物', env: { SHOTS_TIME: '20:10' } },
  {
    id: '2010-done',
    label: '20:10 準備完了',
    env: { SHOTS_TIME: '20:10', SHOTS_SCENE: 'prep-done' },
  },
  { id: '1310-w320', label: '13:10 幅320px', env: { SHOTS_TIME: '13:10', SHOTS_WIDTH: '320' } },
  {
    id: '1310-text',
    label: '13:10 文字の拡大（1.3倍）',
    env: { SHOTS_TIME: '13:10', SHOTS_TEXT: '1.3' },
  },
  {
    id: '1410-next-w320',
    label: '14:10 連続する予約・幅320px',
    env: { SHOTS_TIME: '14:10', SHOTS_SCENE: 'next-car', SHOTS_WIDTH: '320' },
  },
  {
    id: '1410-next-text',
    label: '14:10 連続する予約・文字の拡大（1.3倍）',
    env: { SHOTS_TIME: '14:10', SHOTS_SCENE: 'next-car', SHOTS_TEXT: '1.3' },
  },
  {
    id: '1410-next-w320-text',
    label: '14:10 連続する予約・幅320px・文字1.3倍',
    env: { SHOTS_TIME: '14:10', SHOTS_SCENE: 'next-car', SHOTS_WIDTH: '320', SHOTS_TEXT: '1.3' },
  },
  {
    id: '1310-w320-text',
    label: '13:10 幅320px・文字1.3倍',
    env: { SHOTS_TIME: '13:10', SHOTS_WIDTH: '320', SHOTS_TEXT: '1.3' },
  },
  {
    id: '1310-allergy',
    label: '13:10 アレルギーの警告',
    env: { SHOTS_TIME: '13:10', SHOTS_SCENE: 'allergy' },
  },
  {
    id: '1310-allergy-w320-text',
    label: '13:10 アレルギーの警告・幅320px・文字1.3倍',
    env: { SHOTS_TIME: '13:10', SHOTS_SCENE: 'allergy', SHOTS_WIDTH: '320', SHOTS_TEXT: '1.3' },
  },
  {
    id: '2310-midnight',
    label: '23:10 日付をまたぐ予約（〜明日 0:00）',
    env: { SHOTS_TIME: '23:10', SHOTS_SCENE: 'midnight' },
  },
  {
    id: '2310-midnight-w320-text',
    label: '23:10 日付をまたぐ予約・幅320px・文字1.3倍',
    env: { SHOTS_TIME: '23:10', SHOTS_SCENE: 'midnight', SHOTS_WIDTH: '320', SHOTS_TEXT: '1.3' },
  },
  {
    id: '1540-event-soon',
    label: '15:40 次の予定が3時間以内（主役 5）',
    env: { SHOTS_TIME: '15:40' },
  },
  // U2-3 のシート（変更の前には無いので、後だけを撮る）
  {
    id: '1310-sheet-car',
    label: '13:10 家族の車の予約のシート',
    env: { SHOTS_TIME: '13:10' },
    path: '/#詳しく',
    afterOnly: true,
  },
  {
    id: '1410-next-sheet-car',
    label: '14:10 自分の車の予約のシート（紐づく予定あり）',
    env: { SHOTS_TIME: '14:10', SHOTS_SCENE: 'next-car' },
    path: '/#次の予約',
    afterOnly: true,
  },
  {
    id: '1540-sheet-event',
    label: '15:40 自分の予定のシート',
    env: { SHOTS_TIME: '15:40' },
    path: '/#詳しく',
    afterOnly: true,
  },
  {
    id: '1410-sheet-family-event',
    label: '14:10 家族の予定（内容まで共有）のシート',
    env: { SHOTS_TIME: '14:10' },
    path: '/#スイミング',
    afterOnly: true,
  },
  {
    id: '1410-sheet-busy',
    label: '14:10 家族の予定（時間帯のみ）のシート',
    env: { SHOTS_TIME: '14:10' },
    path: '/#予定あり',
    afterOnly: true,
  },
  {
    id: '1410-next-sheet-car-w320-text',
    label: '14:10 自分の車の予約のシート・幅320px・文字1.3倍',
    env: { SHOTS_TIME: '14:10', SHOTS_SCENE: 'next-car', SHOTS_WIDTH: '320', SHOTS_TEXT: '1.3' },
    path: '/#次の予約',
    afterOnly: true,
  },
  {
    id: '2010-w320-text',
    label: '20:10 夜の持ち物・幅320px・文字1.3倍',
    env: { SHOTS_TIME: '20:10', SHOTS_WIDTH: '320', SHOTS_TEXT: '1.3' },
  },
  {
    id: '2010-done-w320-text',
    label: '20:10 準備完了・幅320px・文字1.3倍',
    env: { SHOTS_TIME: '20:10', SHOTS_SCENE: 'prep-done', SHOTS_WIDTH: '320', SHOTS_TEXT: '1.3' },
  },
  {
    id: '2010-reduced',
    label: '20:10 動きを減らす設定',
    env: { SHOTS_TIME: '20:10', SHOTS_REDUCED: '1' },
  },
]

function shoot(dist, dir, scene) {
  mkdirSync(dir, { recursive: true })
  const r = spawnSync('node', ['scripts/shots.mjs', dir, scene.path ?? target], {
    env: { ...process.env, SHOTS_DIST: dist, SHOTS_WAIT: '800', SHOTS_VIEWPORT: '1', ...scene.env },
    stdio: 'inherit',
  })
  if (r.status !== 0) throw new Error(`撮影に失敗しました：${scene.id}`)
  const png = readdirSync(dir).find((f) => f.endsWith('.png'))
  return png ? path.join(dir, png) : null
}

const rows = []
for (const scene of SCENES.filter(
  (x) =>
    !only || only.some((o) => (o.endsWith('*') ? x.id.startsWith(o.slice(0, -1)) : x.id === o)),
)) {
  const after = shoot('dist', path.join(outDir, 'after', scene.id), scene)
  const before =
    base && !scene.afterOnly ? shoot(base, path.join(outDir, 'before', scene.id), scene) : null
  rows.push({ scene, before, after })
}

// 左右に並べた1枚（変更の前・後）。Playwright で HTML を撮って作る
const require = createRequire(import.meta.url)
const { chromium } = (() => {
  try {
    return require('playwright')
  } catch {
    return require(path.join(process.execPath, '../../lib/node_modules/playwright'))
  }
})()
const cell = (p) =>
  p && existsSync(p) ? `<img src="file://${p}">` : '<div class="none">（変更の前なし）</div>'
const html = `<!doctype html><meta charset="utf-8"><style>
body{font:14px system-ui,sans-serif;margin:16px;background:#f2f0ea;color:#223}
h2{font-size:15px;margin:18px 0 6px}.row{display:flex;gap:16px;align-items:flex-start}
.col{display:flex;flex-direction:column;gap:4px}.col b{font-size:12px;color:#556}
img{width:300px;border:1px solid #ccc;border-radius:8px;background:#fff}
.none{width:300px;height:120px;display:grid;place-items:center;border:1px dashed #bbb;border-radius:8px;color:#889}
</style><h1 style="font-size:18px">U2 の画面比較（架空のデータ・代わりの家）</h1>
${rows
  .map(
    (r) =>
      `<h2>${r.scene.label}</h2><div class="row">${r.scene.afterOnly ? '' : `<div class="col"><b>変更の前（main）</b>${cell(r.before)}</div>`}<div class="col"><b>変更の後</b>${cell(r.after)}</div></div>`,
  )
  .join('')}`
writeFileSync(path.join(outDir, 'index.html'), html)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 680, height: 900 } })
await page.goto(`file://${path.join(outDir, 'index.html')}`)
await page.waitForLoadState('load')
await page.screenshot({ path: path.join(outDir, 'sheet.png'), fullPage: true })
await browser.close()
console.log(`まとめ：${path.join(outDir, 'sheet.png')}`)
