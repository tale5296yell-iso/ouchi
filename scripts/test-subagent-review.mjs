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
import { checkMerge } from '../.github/scripts/merge-check.mjs'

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
  provider: 'codex',
  reviewer: '/root/check_1',
  ownerApproval: null,
  independent: true,
  complete: true,
  required: 0,
  summary: '一覧と詳細の項目、用語と画面遷移を確認した。',
}

function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'independent-review-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'review.json')
  writeFileSync(file, JSON.stringify(report), { mode: 0o600 })
  return { file, dir }
}

function check(
  subagentReview,
  {
    ref = 'codex/demo',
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
    base: { repo: project, ref: 'main', sha: base },
    head: { repo: project, ref, sha: head },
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
        content: Buffer.from('save.ts\nAGENTS.md').toString('base64'),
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

const scope = '本人が保存処理・検査手順と関連する文書の変更を確認した。'
const sides = [
  { provider: 'codex', reviewer: '/root/check_1' },
  { provider: 'claude', reviewer: 'claude:agent-A_1' },
]
for (const side of sides) {
  const ref = side.provider + '/demo'
  const other = sides.find((entry) => entry !== side)
  const record = { ...report, ...side }
  const inspect = (file, options) => check(file, { ref, ...options })
  test(side.provider + ' の実装は1行でも独立確認し、通常の Markdown だけ省略する', (t) => {
    const { file } = fixture(t)
    writeFileSync(file, JSON.stringify(record))
    for (const lines of [0, 1, 29, 30, 900]) {
      assert.deepEqual(inspect(file, { lines }), [])
      assert.throws(() => inspect(undefined, { lines }), /絶対パス/)
    }
    const docs = { files: [{ filename: 'docs/guide.md' }], ready: false }
    assert.deepEqual(inspect(undefined, docs), [])
    assert.throws(() => inspect(file, docs), /使えません/)
    const script = { files: [{ filename: 'docs/demo.js' }], ready: false }
    assert.deepEqual(inspect(file, script), [])
    assert.throws(() => inspect(undefined, script), /絶対パス/)
    const rename = [{ filename: 'notes.md', previous_filename: 'src/page.ts', status: 'renamed' }]
    assert.throws(() => inspect(undefined, { files: rename }), /絶対パス/)
  })

  test(side.provider + ' の11項目を対象版・担当側・独立性・必須指摘まで照合する', (t) => {
    const { file } = fixture(t)
    writeFileSync(file, JSON.stringify(record).replace('{', '{"required":1,'))
    assert.throws(() => inspect(file), /安全に/)
    writeFileSync(file, JSON.stringify({ ...record, summary: '確認 "A:B" : 問題なし' }))
    assert.deepEqual(inspect(file), [])
    for (const mismatch of [
      { provider: undefined, ownerApproval: undefined },
      { provider: undefined },
      { ownerApproval: undefined },
      { ownerApproval: scope },
      { provider: other.provider },
      { reviewer: other.reviewer },
      other,
      { repo: 'else/demo' },
      { pr: 20 },
      { base: head },
      { head: base },
      { reviewer: '/root' },
      { reviewer: 'claude:' },
      { reviewer: 'claude:/root/check' },
      { independent: false },
      { complete: false },
      { summary: '  ' },
      { required: 1 },
      { required: '0' },
      { extra: true },
    ]) {
      writeFileSync(file, JSON.stringify({ ...record, ...mismatch }))
      assert.throws(() => inspect(file), /独立した担当|本人確認欄/)
    }
  })

  test(side.provider + ' の重要変更は規模・文書・外部の合格にかかわらず本人確認も必要', (t) => {
    const { file } = fixture(t)
    const guide = [{ filename: 'docs/guide.md' }]
    for (const options of [
      { files: [{ filename: 'save.ts' }] },
      { files: [{ filename: 'AGENTS.md' }], ready: false },
      { files: [{ filename: '.github/workflows/check.yml' }] },
      { files: [{ filename: 'notes.md', previous_filename: 'AGENTS.md', status: 'renamed' }] },
      { files: [{ filename: 'notes.md', previous_filename: '.github/workflows/ci.yml' }] },
      { files: guide, labels: ['review:full'] },
      { files: guide, labels: ['ai-review:full'] },
    ]) {
      const config = { lines: 1, ...options }
      assert.throws(() => inspect(undefined, config), /絶対パス/)
      for (const ownerApproval of [
        null,
        true,
        '   ',
        '本人確認済み',
        'OK',
        'ＯＫ！',
        'false',
        '-',
        '済',
      ]) {
        writeFileSync(file, JSON.stringify({ ...record, ownerApproval }))
        assert.throws(() => inspect(file, config), /本人確認欄/)
      }
      writeFileSync(file, JSON.stringify({ ...record, ownerApproval: scope }))
      assert.deepEqual(inspect(file, config), [])
      assert.throws(() => check(file, { ...config, ref: other.provider + '/demo' }), /担当側/)
      assert.match(inspect(file, { ...config, claude: true, ready: true }).join(), /未解決/)
      assert.match(inspect(file, { ...config, active: true }).join(), /進行中/)
      const reviews = [{ state: 'CHANGES_REQUESTED', commit_id: head }]
      assert.match(inspect(file, { ...config, reviews }).join(), /変更要求/)
    }
  })
}

test('担当不明なら文書でも保留する', () => {
  for (const ref of ['topic', 'Codex/task', 'claude/', 'codex-other/task', 'work/claude/test']) {
    assert.throws(() => check(undefined, { ref, files: [{ filename: 'docs/guide.md' }] }), /担当側/)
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

test('未解決・検査不足・本人の保留を手元の記録で置き換えられない', (t) => {
  const { file } = fixture(t)
  for (const previous of [
    { labels: ['ai-review:claude'], claude: true },
    { claude: true },
    { inline: [{ user: bot, original_commit_id: base, body: 'P1: 未解決' }] },
  ]) {
    assert.ok(check(file, { lines: 29, ...previous }).length)
    assert.ok(check(undefined, { files: [{ filename: 'docs/change.md' }], ...previous }).length)
  }
  for (const label of ['人の確認待ち', 'review:skip'])
    assert.throws(() => check(file, { labels: [label] }), /停止中/)
  for (const options of [
    { active: true },
    { claude: true },
    { reviews: [{ user: bot, state: 'COMMENTED', commit_id: base, body: 'P1: 未解決' }] },
    { inline: [{ user: bot, original_commit_id: base, body: 'P1: 未解決' }] },
    { ready: false },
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

test('旧ラベルや終了したエラーだけで再依頼を求めず、外部の合格も独立確認と区別する', (t) => {
  const { file } = fixture(t)
  const approved = {
    user: bot,
    id: 1,
    pull_request_url: 'repos/owner/demo/pulls/19',
    commit_id: head,
    state: 'APPROVED',
  }
  for (const label of ['ai-review:claude', 'ai-review:codex']) {
    const options = { labels: [label], claude: 'error' }
    assert.deepEqual(check(file, options), [])
    assert.throws(() => check(undefined, { ...options, reviews: [approved] }), /絶対パス/)
    const full = { ...options, labels: ['review:full'], reviews: [approved] }
    assert.throws(() => check(file, full), /本人確認欄/)
    writeFileSync(file, JSON.stringify({ ...report, ownerApproval: scope }))
    assert.deepEqual(check(file, full), [])
    assert.match(check(file, { ...full, ready: false }).join(), /テスト/)
    writeFileSync(file, JSON.stringify(report))
  }
})

test('旧自動修正の根拠と未解決の指摘を現版の独立確認で上書きできない', (t) => {
  const { file } = fixture(t)
  writeFileSync(file, JSON.stringify({ ...report, ownerApproval: scope }))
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
  assert.deepEqual(check(file, options), [])
  assert.match(check(file, { ...options, inline: [] }).join(), /修正前/)
  assert.match(check(file, { ...options, reviews: [review] }).join(), /Codex/)
})

function codexSummary(commit_sha, unresolved) {
  const code_review = {
    commit_sha,
    status: 'completed',
    has_any_findings: unresolved,
    has_unresolved_findings: unresolved,
  }
  return {
    user: bot,
    issue_url: 'repos/owner/demo/issues/19',
    body: '<!-- codex-review-state:v1 ' + JSON.stringify({ code_review }) + ' -->',
  }
}

test('先頭を合格済みの版に戻しても、履歴外の正式レビューに残る必須の行指摘は保留', () => {
  const removed = 'b'.repeat(40)
  const common = { user: bot, pull_request_url: 'repos/owner/demo/pulls/19' }
  const options = {
    files: [{ filename: 'docs/guide.md' }],
    comments: [codexSummary(head, false)],
    reviews: [{ ...common, id: 1, state: 'COMMENTED', commit_id: removed }],
    inline: [
      {
        ...common,
        id: 2,
        pull_request_review_id: 1,
        body: 'P1: 未解決',
        original_commit_id: removed,
        commit_id: head,
      },
    ],
  }
  assert.match(check(undefined, options).join(), /未解決/)
})

test('履歴外の未解決集計だけでも、差し替え前の合格や先頭を戻した版の合格を使わない', () => {
  const old = 'a'.repeat(40)
  const removed = 'b'.repeat(40)
  for (const approved of [old, head]) {
    for (const ref of [removed, removed.slice(0, 10)]) {
      const options = {
        files: [{ filename: 'docs/guide.md' }],
        history: [{ sha: old }, { sha: head }],
        comments: [codexSummary(approved, false), codexSummary(ref, true)],
      }
      assert.match(check(undefined, options).join(), /未解決/)
      options.comments[1] = codexSummary(ref, false)
      assert.deepEqual(check(undefined, options), [])
    }
  }
})

test('履歴外に残る旧依頼は、同じ版の最後の依頼より後の公式回答を照合する', () => {
  const removed = 'b'.repeat(40)
  const request = {
    id: 10,
    user: { type: 'User' },
    issue_url: 'repos/owner/demo/issues/19',
    body: '@codex review\n対象の版 ' + removed,
    created_at: '2026-12-28T01:00:00Z',
  }
  const before = '2026-12-28T00:59:00Z'
  const after = '2026-12-28T01:01:00Z'
  const next = { ...request, id: 11, created_at: '2026-12-28T01:02:00Z' }
  const approval = {
    user: bot,
    pull_request_url: 'repos/owner/demo/pulls/19',
    id: 1,
    state: 'APPROVED',
    commit_id: removed,
    submitted_at: after,
  }
  const checkDocs = (comments, reviews = []) =>
    check(undefined, { files: [{ filename: 'docs/guide.md' }], comments, reviews })
  const done = { ...codexSummary(removed, false), created_at: after }
  const current = { ...codexSummary(head, false), created_at: after }
  for (const rest of [[], [current]]) {
    const start = [request, ...rest]
    for (const extra of [
      [],
      [{ ...done, created_at: before }],
      [{ ...done, user: { type: 'User' } }],
      [{ ...done, issue_url: 'elsewhere' }],
      [done, next],
      [{ ...done, ...codexSummary(removed, true) }],
    ])
      assert.match(checkDocs([...start, ...extra]).join(), /Codex/)
    assert.deepEqual(checkDocs([...start, done]), [])
    const short = { ...done, ...codexSummary(removed.slice(0, 10), false) }
    assert.deepEqual(checkDocs([...start, short]), [])
    const collision = codexSummary(removed.slice(0, 39) + 'f', false)
    assert.match(checkDocs([...start, short, collision]).join(), /Codex/)
    assert.deepEqual(checkDocs(start, [approval]), [])
    assert.match(checkDocs([...start, next], [approval]).join(), /Codex/)
  }
})

test('履歴外の行指摘は正式な P2・P3 だけで現版の公式確認がある場合に限り許容する', () => {
  const removed = 'b'.repeat(40)
  const common = { user: bot, pull_request_url: 'repos/owner/demo/pulls/19' }
  const review = { ...common, id: 1, state: 'COMMENTED', commit_id: removed }
  const line = {
    ...common,
    id: 2,
    pull_request_review_id: 1,
    original_commit_id: removed,
    commit_id: head,
  }
  const options = {
    files: [{ filename: 'docs/guide.md' }],
    comments: [codexSummary(head, false)],
    reviews: [review],
    inline: [
      { ...line, body: '**[P2] 提案' },
      { ...line, id: 3, body: 'P3：任意' },
    ],
  }
  assert.deepEqual(check(undefined, options), [])
  options.comments.push(codexSummary(removed, true))
  assert.deepEqual(check(undefined, options), [])
  assert.match(check(undefined, { ...options, comments: [] }).join(), /Codex/)
  assert.match(
    check(undefined, { ...options, comments: [codexSummary(removed, true)] }).join(),
    /Codex/,
  )
  for (const patch of [
    { body: 'P0 必須' },
    { body: 'P1 重大' },
    { body: '優先度不明' },
    { body: 'P20 不明' },
    { pull_request_review_id: 2 },
    { pull_request_url: 'elsewhere' },
    { id: 0 },
  ]) {
    const inline = [options.inline[0], { ...options.inline[1], ...patch }]
    assert.match(check(undefined, { ...options, inline }).join(), /Codex/)
  }
  for (const patch of [
    { state: 'PENDING' },
    { state: 'APPROVED' },
    { pull_request_url: 'elsewhere' },
  ]) {
    assert.match(
      check(undefined, { ...options, reviews: [{ ...review, ...patch }] }).join(),
      /Codex/,
    )
  }
})

test('履歴外の再依頼後の未解決集計に、前回の正式な P2 を流用できない', () => {
  const removed = 'b'.repeat(40)
  const request = {
    id: 10,
    user: { type: 'User' },
    issue_url: 'repos/owner/demo/issues/19',
    body: '@codex review\n対象の版 ' + removed,
    created_at: '2026-12-28T01:00:00Z',
  }
  const previous = { ...request, id: 9, created_at: '2026-12-28T00:58:00Z' }
  const summary = { ...codexSummary(removed, true), created_at: '2026-12-28T01:01:00Z' }
  const common = { user: bot, pull_request_url: 'repos/owner/demo/pulls/19' }
  const review = { ...common, id: 1, state: 'COMMENTED', commit_id: removed }
  const line = {
    ...common,
    id: 2,
    pull_request_review_id: 1,
    original_commit_id: removed,
    body: 'P2: 提案',
  }
  const options = {
    files: [{ filename: 'docs/guide.md' }],
    comments: [previous, request, summary, codexSummary(head, false)],
    inline: [line],
  }
  const before = '2026-12-28T00:59:00Z'
  for (const submitted_at of [before, request.created_at, undefined, '不明']) {
    const reviews = [{ ...review, submitted_at }]
    assert.match(check(undefined, { ...options, reviews }).join(), /未解決/)
  }
  const reviews = [
    { ...review, submitted_at: before },
    { ...review, id: 3, submitted_at: '2026-12-28T01:00:30Z' },
  ]
  const inline = [line, { ...line, id: 4, pull_request_review_id: 3, body: 'P3: 任意' }]
  assert.deepEqual(check(undefined, { ...options, reviews, inline }), [])
  const earlier = { ...summary, created_at: before }
  const laterOnly = { reviews: reviews.slice(1), inline: inline.slice(1) }
  for (const c of [earlier, { ...summary, body: summary.body.split(' -->')[0] }]) {
    const comments = [previous, c, request, codexSummary(head, false)]
    assert.match(check(undefined, { ...options, ...laterOnly, comments }).join(), /未解決/)
  }
})
