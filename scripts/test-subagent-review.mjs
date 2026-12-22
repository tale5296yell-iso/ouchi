// GitHub や外部の AI を利用せず、実際の統合検査に架空の PR を渡す。
import assert from 'node:assert/strict'
import {
  chmodSync,
  linkSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkMerge, plan } from '../.github/scripts/merge-check.mjs'

const repo = 'owner/demo'
const number = 19
const base = 'd'.repeat(40)
const head = 'e'.repeat(40)
const bot = { type: 'Bot', login: 'chatgpt-codex-connector[bot]' }
const report = {
  repo,
  pr: number,
  base,
  head,
  reviewer: '/root/check_1',
  independent: true,
  complete: true,
  required: 0,
  summary: '一覧と詳細の項目、用語と画面遷移を確認した。',
}

function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'codex-review-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'review.json')
  writeFileSync(file, JSON.stringify(report), { mode: 0o600 })
  return { file, dir }
}

function check(
  subagentReview,
  {
    labels = [],
    reviews = [],
    comments = [],
    active = false,
    claude = false,
    inline = [],
    lines = 30,
    files = [{ filename: 'src/page.ts' }],
    ready = true,
  } = {},
) {
  const root = 'repos/' + repo
  const pr = root + '/pulls/' + number
  const project = { full_name: repo, default_branch: 'main' }
  const pull = {
    number,
    state: 'open',
    draft: false,
    mergeable: true,
    url: pr,
    issue_url: root + '/issues/' + number,
    base: { repo: project, ref: 'main' },
    head: { repo: project, ref: 'codex/demo', sha: head },
    labels: labels.map((name) => ({ name })),
    comments: comments.length,
    review_comments: inline.length,
    additions: lines,
    deletions: 0,
    changed_files: files.length,
    commits: 1,
  }
  const runs = []
  const data = new Map([
    [pr, pull],
    [root + '/commits/main', { sha: base }],
    [pr + '/files?per_page=100', files],
    [
      root + '/contents/.github/ai-review-paths.txt?ref=' + base,
      {
        type: 'file',
        encoding: 'base64',
        content: Buffer.from('save.ts\n.github/*').toString('base64'),
      },
    ],
    [pull.issue_url + '/comments?per_page=100', comments],
    [pr + '/reviews?per_page=100', reviews],
    [pr + '/comments?per_page=100', inline],
    [pr + '/commits?per_page=100', [{ sha: head }]],
    [root + '/actions/runs?head_sha=' + head + '&per_page=100', runs],
  ])
  if (ready) {
    for (const [name, steps] of [
      ['check', ['確認', '確認した組 ' + base + ' ' + head]],
      ['preview', ['確認用の版を上げる']],
      ...(claude ? [['ai-review', ['Claude の完了を確認（必須あり）']]] : []),
    ]) {
      const id = runs.length + 1
      const info = { status: 'completed', conclusion: 'success', head_sha: head, run_attempt: 1 }
      runs.push({
        ...info,
        id,
        head_repository: project,
        pull_requests: [{ number }],
        path: '.github/workflows/' + name + '.yml',
        event: 'pull_request',
      })
      data.set(root + '/actions/runs/' + id + '/jobs?per_page=100', [
        {
          ...info,
          name: name === 'ai-review' ? 'Claude のレビュー' : name,
          run_id: id,
          steps: steps.map((step) => ({ ...info, name: step })),
        },
      ])
    }
  }
  if (active)
    runs.push({
      status: 'in_progress',
      head_sha: head,
      path: '.github/workflows/ai-review.yml',
      event: 'pull_request',
    })
  return checkMerge({
    repo,
    number,
    base,
    approved: head,
    subagentReview,
    get(path) {
      assert.ok(data.has(path), '未定義の読み取り ' + path)
      return data.get(path)
    },
  })
}

test('実装者を問わず標準のみ独立したサブエージェントの確認が必要', () => {
  for (const ref of ['codex/a', 'claude/b', 'topic']) {
    const inspect = (filename, labels = [], additions = 30) =>
      plan({
        files: [{ filename }],
        labels,
        threshold: 30,
        risk: (f) => f === 'save.ts',
        pull: { changed_files: 1, additions, deletions: 0, head: { ref } },
      })
    assert.equal(inspect('src/ui.ts').needSubagent, true)
    assert.deepEqual(inspect('src/ui.ts').required, [])
    for (const item of [inspect('src/ui.ts', [], 29), inspect('docs/guide.md')]) {
      assert.equal(item.needSubagent, false)
      assert.deepEqual(item.required, [])
    }
    for (const item of [
      inspect('save.ts', [], 1),
      inspect('docs/a.md', ['review:full']),
      inspect('src/ui.ts', ['ai-review:full']),
    ]) {
      assert.equal(item.needSubagent, false)
      assert.deepEqual(item.required, ['codex', 'claude'])
    }
    assert.deepEqual(inspect('.github/workflows/check.yml').required, ['codex'])
  }
})

test('標準の記録は対象版・担当・所見と必須指摘ゼロを照合する', (t) => {
  const { file } = fixture(t)
  assert.deepEqual(check(file), [])
  assert.throws(() => check(), /絶対パス/)
  writeFileSync(file, JSON.stringify(report).replace('{', '{"required":1,'))
  assert.throws(() => check(file), /安全に/)
  writeFileSync(file, JSON.stringify({ ...report, summary: '確認 "A:B" : 問題なし' }))
  assert.deepEqual(check(file), [])
  for (const mismatch of [
    { repo: 'else/demo' },
    { pr: 20 },
    { base: head },
    { head: base },
    { reviewer: '/root' },
    { independent: false },
    { complete: false },
    { summary: '  ' },
    { required: 1 },
    { required: '0' },
    { extra: true },
  ]) {
    writeFileSync(file, JSON.stringify({ ...report, ...mismatch }))
    assert.throws(() => check(file), /独立した担当/)
  }
})

test('相対・作業ツリー・リンク・不正な権限の記録を拒否する', (t) => {
  const { file, dir } = fixture(t)
  assert.throws(() => check('relative.json'), /絶対パス/)
  if (process.platform !== 'win32') {
    const link = join(dir, 'link')
    symlinkSync(file, link)
    assert.throws(() => check(link), /安全に/)
    chmodSync(file, 0o644)
    assert.throws(() => check(file), /安全に/)
    chmodSync(file, 0o600)
    chmodSync(dir, 0o755)
    assert.throws(() => check(file), /安全に/)
    chmodSync(dir, 0o700)
  }
  writeFileSync(join(dir, '.git'), 'gitdir: fake')
  assert.throws(() => check(file), /安全に/)
  const separate = fixture(t)
  linkSync(separate.file, join(separate.dir, 'copy'))
  assert.throws(() => check(separate.file), /安全に/)
})

test('旧依頼・未解決・検査不足・重要箇所を手元の記録で置き換えられない', (t) => {
  const { file } = fixture(t)
  assert.deepEqual(check(undefined, { lines: 2 }), [])
  for (const previous of [
    { labels: ['ai-review:claude'], claude: true },
    { labels: ['ai-review:codex'] },
    { claude: true },
    { inline: [{ user: bot, original_commit_id: base, body: 'P1: 未解決' }] },
  ]) {
    assert.ok(check(undefined, { lines: 29, ...previous }).length)
    assert.ok(check(undefined, { files: [{ filename: 'docs/change.md' }], ...previous }).length)
  }
  assert.throws(() => check(file, { labels: ['人の確認待ち'] }), /停止中/)
  for (const options of [
    { labels: ['review:full'] },
    { files: [{ filename: 'ui.ts', previous_filename: 'save.ts', status: 'renamed' }] },
  ])
    assert.throws(() => check(file, options), /使えません/)
  for (const options of [
    { active: true },
    { claude: true },
    { reviews: [{ user: bot, state: 'COMMENTED', commit_id: base, body: 'P1: 未解決' }] },
    { inline: [{ user: bot, original_commit_id: base, body: 'P1: 未解決' }] },
    { ready: false },
    { labels: ['ai-review:claude'] },
    { labels: ['ai-review:codex'] },
    { reviews: [{ state: 'CHANGES_REQUESTED', commit_id: base }] },
    {
      comments: [
        {
          user: bot,
          issue_url: 'repos/owner/demo/issues/19',
          body:
            '<!-- codex-review-state:v1 {"code_review":{"commit_sha":"' +
            head +
            '","status":"running"}} -->',
        },
      ],
    },
  ]) {
    assert.ok(check(file, options).length)
  }
})
