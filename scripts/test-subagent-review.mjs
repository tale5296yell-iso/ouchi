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
    history = [{ sha: head }],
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
    commits: history.length,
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
    [pr + '/commits?per_page=100', history],
    ...history
      .slice(0, -1)
      .map(({ sha }) => [`${root}/actions/runs?head_sha=${sha}&per_page=100`, []]),
    [root + '/actions/runs?head_sha=' + head + '&per_page=100', runs],
  ])
  if (ready) {
    for (const [name, steps] of [
      ['check', ['確認', '確認した組 ' + base + ' ' + head]],
      ['preview', ['確認用の版を上げる']],
      ...(claude
        ? [['ai-review', claude === 'error' ? [] : ['Claude の完了を確認（必須あり）']]]
        : []),
    ]) {
      const id = runs.length + 1
      const info = { status: 'completed', conclusion: 'success', head_sha: head, run_attempt: 1 }
      if (name === 'ai-review' && claude === 'error') info.conclusion = 'failure'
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
      assert.deepEqual(item.required, ['codex'])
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

test('旧 Claude ラベルと終了したエラーは除外し、独立確認と Codex、未解決指摘を維持する', (t) => {
  const { file } = fixture(t)
  const labels = ['ai-review:claude']
  const approved = {
    user: bot,
    id: 1,
    pull_request_url: 'repos/owner/demo/pulls/19',
    commit_id: head,
    state: 'APPROVED',
  }
  for (const claude of [false, 'error']) {
    assert.deepEqual(check(file, { labels, claude }), [])
    assert.throws(() => check(undefined, { labels, claude }), /絶対パス/)
    for (const options of [
      { files: [{ filename: 'save.ts' }] },
      { labels: ['review:full', 'ai-review:full'] },
      { files: [{ filename: '.github/workflows/ai-review.yml' }] },
    ]) {
      const required = { claude, ...options }
      assert.match(check(undefined, required).join(), /Codex/)
      const clean = { ...required, reviews: [approved] }
      assert.deepEqual(check(undefined, clean), [])
      assert.match(check(undefined, { ...clean, claude: true }).join(), /未解決/)
      assert.ok(check(undefined, { ...clean, active: true }).length)
      assert.ok(check(undefined, { ...clean, ready: false }).length)
      assert.ok(check(undefined, { ...clean, reviews: [{ ...approved, commit_id: base }] }).length)
    }
  }
})

test('Codex の必須指摘を自動修正したら、修正前の根拠と新しい版の Codex の確認を照合する', () => {
  const previous = 'a'.repeat(40)
  const action = { type: 'Bot', login: 'github-actions[bot]' }
  const url = 'repos/owner/demo/pulls/19'
  const review = {
    user: bot,
    pull_request_url: url,
    id: 1,
    commit_id: previous,
    state: 'COMMENTED',
  }
  const approval = { ...review, id: 2, commit_id: head, state: 'APPROVED' }
  const options = {
    labels: ['ai-review:full', 'AIの直し-v2-1'],
    history: [{ sha: previous }, { sha: head, parents: [{ sha: previous }] }],
    comments: [{ user: action, body: `<!-- ai-fix:v2 1 ${previous} ${head} -->` }],
    reviews: [review, approval],
    inline: [
      {
        user: bot,
        pull_request_url: url,
        pull_request_review_id: 1,
        id: 3,
        original_commit_id: previous,
        body: 'P1: 修正が必要',
      },
    ],
  }
  assert.deepEqual(check(undefined, options), [])
  assert.match(check(undefined, { ...options, inline: [] }).join(), /修正前/)
  assert.match(check(undefined, { ...options, reviews: [review] }).join(), /Codex/)
})
