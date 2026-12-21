// 既存の統合判定・自動修正との接続を架空の応答で確認。ネットワークは使わない。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claudeResult } from '../.github/scripts/ai-fix.mjs'
import { claudeEvidence } from '../.github/scripts/merge-runs.mjs'

const repo = 'demo/repo'
const head = '1'.repeat(40)
const clean = 'Claude の完了を確認（必須なし）'
const findings = 'Claude の完了を確認（必須あり）'

function evidence(names, conclusion = 'success', patch = {}) {
  const base = { status: 'completed', conclusion, head_sha: head, run_attempt: 1 }
  const job = {
    ...base,
    name: 'Claude のレビュー',
    run_id: 7,
    steps: names.map((name) => ({ name, status: 'completed', conclusion: 'success' })),
  }
  const run = {
    ...base,
    id: 7,
    event: 'pull_request',
    head_repository: { full_name: repo },
    pull_requests: [{ number: 1 }],
    path: '.github/workflows/ai-review.yml',
  }
  const get = (path) =>
    path.includes('/jobs?')
      ? [
          { ...job, name: 'Claude の初回確認' },
          { ...job, name: 'Claude の再確認（1回まで）' },
          { ...job, ...patch },
        ]
      : [run]
  return claudeEvidence({ get, repo, head, number: 1 })
}

test('完了の印が片方だけあるとき、その結論を採用する', () => {
  assert.equal(evidence([clean]), 'clean')
  assert.equal(evidence([findings]), 'findings')
})

test('未完了・矛盾した記録・失敗は統合しない', () => {
  assert.equal(evidence([]), 'invalid')
  assert.equal(evidence([clean, findings]), 'invalid')
  assert.equal(evidence([clean], 'failure'), 'invalid')
})

test('自動修正では必須の本文だけを使い、未完了なら止める', () => {
  const required = ['例のファイルの1行目を確認']
  const raw = JSON.stringify({ head, required, complete: true })
  assert.deepEqual(claudeResult(raw, head).texts, required)
  assert.deepEqual(claudeResult('{}', head), { failed: true })
})

test('別の実行回や別の版の完了記録を使わない', () => {
  for (const patch of [{ run_id: 8 }, { run_attempt: 2 }, { head_sha: '2'.repeat(40) }]) {
    assert.equal(evidence([clean], 'success', patch), 'invalid')
  }
})

// ---- 複数の実行が並ぶときの優先順位と、別 PR・別イベント・別の版の除外 ----

function step(name, conclusion = 'success') {
  return { name, status: 'completed', conclusion }
}

// 実行 1 件分。`steps` はジョブの手順名、`job` と `run` で上書きする。
function entry({ id, number = id, steps = [], run = {}, job = {} }) {
  const base = { status: 'completed', conclusion: 'success', head_sha: head, run_attempt: 1 }
  return {
    run: {
      ...base,
      id,
      run_number: number,
      event: 'pull_request',
      head_repository: { full_name: repo },
      pull_requests: [{ number: 1 }],
      path: '.github/workflows/ai-review.yml',
      ...run,
    },
    jobs: [
      {
        ...base,
        name: 'Claude のレビュー',
        run_id: id,
        steps: steps.map((s) => step(s)),
        ...job,
      },
    ],
  }
}

function evidenceOf(entries, pr = 1) {
  const get = (path) => {
    if (path.includes('/jobs?')) {
      const id = Number(path.match(/runs\/(\d+)\/jobs/)[1])
      return entries.find((e) => e.run.id === id)?.jobs ?? []
    }
    return entries.map((e) => e.run)
  }
  return claudeEvidence({ get, repo, head, number: pr })
}

test('新しい実行を優先し、古い実行の完了記録に戻らない', () => {
  const oldClean = entry({ id: 10, steps: [clean] })
  const newFindings = entry({ id: 11, steps: [findings] })
  assert.equal(evidenceOf([oldClean, newFindings]), 'findings')
  assert.equal(evidenceOf([newFindings, oldClean]), 'findings')
  const oldFindings = entry({ id: 10, steps: [findings] })
  const newClean = entry({ id: 11, steps: [clean] })
  assert.equal(evidenceOf([oldFindings, newClean]), 'clean')
})

test('実行番号が同じなら id の大きい実行を優先する', () => {
  const a = entry({ id: 20, number: 5, steps: [findings] })
  const b = entry({ id: 21, number: 5, steps: [clean] })
  assert.equal(evidenceOf([a, b]), 'clean')
  assert.equal(evidenceOf([b, a]), 'clean')
})

test('進行中の実行が1つでもあれば、古い完了記録があっても待つ', () => {
  const done = entry({ id: 10, steps: [clean] })
  const running = entry({ id: 11, run: { status: 'in_progress', conclusion: null } })
  assert.equal(evidenceOf([done, running]), 'pending')
  // 実行は完了していてもジョブが進行中なら、完了の印として使わない。
  const jobRunning = entry({
    id: 12,
    steps: [clean],
    job: { status: 'in_progress', conclusion: null },
  })
  assert.equal(evidenceOf([jobRunning]), 'pending')
})

test('最新の実行が失敗・取消なら、古い成功へ戻らず止める', () => {
  const done = entry({ id: 10, steps: [clean] })
  for (const conclusion of ['failure', 'cancelled', 'timed_out']) {
    const bad = entry({ id: 11, steps: [clean], run: { conclusion } })
    assert.equal(evidenceOf([done, bad]), 'invalid', conclusion)
  }
})

test('省略された最新の実行は同じ版の直前の判定を探し、無ければ未確認', () => {
  const skippedJob = { conclusion: 'skipped' }
  const done = entry({ id: 10, steps: [findings] })
  const skipped = entry({ id: 11, job: skippedJob })
  assert.equal(evidenceOf([done, skipped]), 'findings')
  assert.equal(evidenceOf([skipped]), 'missing')
  // 直前の実行も使えない記録なら、そこで止める。
  const broken = entry({ id: 9, steps: [clean, findings] })
  assert.equal(evidenceOf([broken, skipped]), 'invalid')
})

test('別の PR・別のイベント・別の workflow の実行は数えない', () => {
  const cases = [
    { pull_requests: [{ number: 2 }] },
    { event: 'push' },
    { event: 'pull_request_review' },
    { path: '.github/workflows/ai-fix.yml' },
    { path: '.github/workflows/check.yml' },
  ]
  for (const run of cases) {
    assert.equal(
      evidenceOf([entry({ id: 10, steps: [clean], run })]),
      'missing',
      JSON.stringify(run),
    )
  }
  // 別 PR の進行中の実行は、この PR の待ちにも影響しない。
  const other = entry({
    id: 11,
    run: { pull_requests: [{ number: 2 }], status: 'in_progress', conclusion: null },
  })
  assert.equal(evidenceOf([entry({ id: 10, steps: [clean] }), other]), 'clean')
})

test('別の版の実行は数えない（実行の版が違う）', () => {
  const other = entry({ id: 10, steps: [clean], run: { head_sha: '2'.repeat(40) } })
  assert.equal(evidenceOf([other]), 'missing')
  // 別の版の進行中の実行にも引きずられない。
  const running = entry({
    id: 11,
    run: { head_sha: '2'.repeat(40), status: 'in_progress', conclusion: null },
  })
  assert.equal(evidenceOf([entry({ id: 10, steps: [findings] }), running]), 'findings')
})

test('PR 情報が無い・別のリポジトリ（fork）の実行は完了の印にしない', () => {
  assert.equal(
    evidenceOf([entry({ id: 10, steps: [clean], run: { pull_requests: [] } })]),
    'invalid',
  )
  const fork = { head_repository: { full_name: 'someone/fork' } }
  assert.equal(evidenceOf([entry({ id: 10, steps: [clean], run: fork })]), 'invalid')
  assert.equal(
    evidenceOf([entry({ id: 10, steps: [clean], run: { head_repository: null } })]),
    'invalid',
  )
})

test('別名のジョブや、手順が省略・失敗した印を使わない', () => {
  // 初回確認・再確認など別のジョブに印があっても、レビュー本体のジョブだけを見る。
  assert.equal(
    evidenceOf([entry({ id: 10, steps: [clean], job: { name: 'Claude の初回確認' } })]),
    'invalid',
  )
  const e = entry({ id: 10 })
  for (const conclusion of ['skipped', 'failure', 'cancelled']) {
    e.jobs[0].steps = [step(clean, conclusion)]
    assert.equal(evidenceOf([e]), 'invalid', conclusion)
  }
  // 手順は成功でも、ジョブが失敗なら採用しない。
  assert.equal(
    evidenceOf([entry({ id: 10, steps: [clean], job: { conclusion: 'failure' } })]),
    'invalid',
  )
})

test('ジョブの実行 id・実行回・版のどれかが違えば採用しない', () => {
  for (const job of [{ run_id: 99 }, { run_attempt: 2 }, { head_sha: '3'.repeat(40) }]) {
    assert.equal(
      evidenceOf([entry({ id: 10, steps: [clean], job })]),
      'invalid',
      JSON.stringify(job),
    )
  }
  // run_attempt が数値でない実行は使わない。
  const bad = entry({ id: 10, steps: [clean], run: { run_attempt: undefined } })
  assert.equal(evidenceOf([bad]), 'invalid')
})

test('実行が1つも無ければ未確認', () => {
  assert.equal(evidenceOf([]), 'missing')
})

// ---- 従来の単独回答の形式に対する claudeResult の互換回帰 ----

const other = '2'.repeat(40)
const raw = (patch = {}) =>
  JSON.stringify({ head, required: ['指摘A'], complete: true, ...patch })

test('単独回答：必須指摘が複数行でも、順番と本文を保つ', () => {
  const required = ['1つ目の指摘', '2つ目の指摘\n続きの行', '3つ目の指摘']
  const r = claudeResult(raw({ required }), head)
  assert.deepEqual(r, { head, complete: true, required: [1, 2, 3], texts: required })
})

test('単独回答：必須なしで完了なら、空の一覧で完了を返す', () => {
  assert.deepEqual(claudeResult(raw({ required: [] }), head), {
    head,
    complete: true,
    required: [],
    texts: [],
  })
})

test('単独回答：別の版の結果は採用せず例外で止める', () => {
  assert.throws(() => claudeResult(raw({ head: other }), head))
  assert.throws(() => claudeResult(raw({ head: undefined }), head))
})

test('単独回答：未完了は failed。必須指摘があっても採用しない', () => {
  assert.deepEqual(claudeResult(raw({ complete: false }), head), { failed: true })
  assert.deepEqual(claudeResult(raw({ complete: false, required: [] }), head), {
    failed: true,
  })
})

test('単独回答：空白だけ・空文字の必須指摘が1つでもあれば例外', () => {
  for (const bad of ['', '   ', '\n\t ']) {
    assert.throws(() => claudeResult(raw({ required: ['有効な指摘', bad] }), head))
  }
})

test('単独回答：必須が配列でない、要素が文字列でない場合は例外', () => {
  for (const required of ['文字列', null, undefined, { 0: 'x' }, 1]) {
    assert.throws(() => claudeResult(raw({ required }), head))
  }
  for (const bad of [1, null, {}, ['x'], true]) {
    assert.throws(() => claudeResult(raw({ required: ['有効', bad] }), head))
  }
})

test('単独回答：complete が真偽値でなければ例外（文字列の "true" も不可）', () => {
  for (const complete of ['true', 1, null, undefined]) {
    assert.throws(() => claudeResult(raw({ complete }), head))
  }
})

test('単独回答：出力なし・空・空オブジェクトは failed。空白だけは例外', () => {
  for (const v of ['', '{}', ' {} \n', undefined, null]) {
    assert.deepEqual(claudeResult(v, head), { failed: true })
  }
  assert.throws(() => claudeResult('  ', head))
})

test('単独回答：JSON として読めない出力は例外', () => {
  assert.throws(() => claudeResult('not json', head))
})
