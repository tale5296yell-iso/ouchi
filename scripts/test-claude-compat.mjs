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
