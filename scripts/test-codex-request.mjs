// GitHub の時刻と応答だけを使って、両者確認の再依頼を再現する。通信・書き込みなし。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { run } from '../.github/scripts/ai-fix.mjs'

const user = { type: 'Bot', login: 'chatgpt-codex-connector[bot]' }
const repo = { full_name: 'example/demo' }
const head = 'a'.repeat(40)
const url = 'https://api.github.com/repos/example/demo/pulls/1'
const before = '2026-01-01T09:57:00Z'
const requested = '2026-01-01T10:00:00Z'
const after = '2026-01-01T10:02:00Z'
const receipt = {
  user,
  id: 101,
  created_at: after,
  body: "<!-- codex-review-receipt:v1 -->\nDidn't find any major issues\n**Reviewed commit:** `aaaaaaaaaa`",
}
function summary(patch = {}) {
  const code_review = {
    status: 'completed',
    commit_sha: head,
    has_any_findings: false,
    has_unresolved_findings: false,
    ...patch,
  }
  return {
    user,
    id: 1,
    created_at: before,
    updated_at: after,
    body:
      '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ' +
      JSON.stringify({ code_review }) +
      ' -->',
  }
}
const review = {
  user,
  id: 5,
  state: 'COMMENTED',
  pull_request_url: url,
  commit_id: head,
  submitted_at: after,
}

async function collect(notes, { tick, reviews = [], env = {} } = {}) {
  const pull = {
    url,
    number: 1,
    state: 'open',
    draft: false,
    base: { repo },
    head: { repo, sha: head, ref: 'codex/demo' },
    labels: [{ name: 'ai-review:full' }],
  }
  const settings = {
    REPO: repo.full_name,
    HEAD_SHA: head,
    CODEX_BOT: user.login,
    MAX_ROUNDS: '2',
    COLLECT: 'true',
    REVIEW_MODE: 'full',
    CODEX_REQUEST_ID: '100',
    CODEX_REQUESTED_AT: requested,
    CLAUDE_RESULT: JSON.stringify({ complete: true, head, required: [] }),
    HAS_PAT: 'false',
    ...env,
  }
  let waits = 0
  let reason = ''
  function api(path, method, data) {
    if (method === 'POST' && path.endsWith('/labels')) {
      assert.deepEqual(data.labels, ['人の確認待ち'])
      return [{ name: '人の確認待ち' }]
    }
    if (method === 'POST' && path.endsWith('/comments')) {
      assert.match(data.body, /^自動修正を停止/)
      reason = data.body
      return
    }
    assert.equal(method, undefined)
    if (path.endsWith('/pulls/1')) return pull
    if (path.includes('/issues/1/comments?')) return notes
    if (path.includes('/reviews?')) return reviews
    if (path.includes('/pulls/1/comments?'))
      return [
        {
          user,
          id: 7,
          pull_request_url: url,
          pull_request_review_id: 5,
          original_commit_id: head,
          body: '[P1] 必須の指摘',
        },
      ]
    assert.fail(path)
  }
  await run('prepare', settings, { pull_request: pull }, api, async (ms) => {
    assert.equal(ms, 15000)
    waits++
    tick?.(waits, pull)
  })
  return { waits, reason }
}

test('同じ版の古い報告・完了・行指摘を取り違えず、今回の報告と集計更新を待つ', async () => {
  const notes = [
    { ...receipt, id: 99, created_at: before },
    { ...summary(), updated_at: before },
  ]
  const result = await collect(notes, {
    reviews: [{ ...review, submitted_at: before }],
    tick(i) {
      if (i === 3) notes.push(receipt)
      if (i === 6) notes[1] = summary()
    },
  })
  assert.deepEqual(result, { waits: 6, reason: '' })
})

test('集計の更新が先でも新しい報告を待ち、期限の最後でも照合する', async () => {
  const notes = [summary(), { ...receipt, id: 99, created_at: requested }]
  const result = await collect(notes, {
    tick(i) {
      if (i === 40) notes.push(receipt)
    },
  })
  assert.deepEqual(result, { waits: 40, reason: '' })
})

test('別の版、過去の投稿、未解決、第三者、届かなかった報告は成功にしない', async () => {
  for (const notes of [
    [receipt, summary({ commit_sha: `${'a'.repeat(39)}b` })],
    [receipt, summary({ has_unresolved_findings: true })],
    [receipt, summary({ status: 'running' })],
    [receipt, { ...summary(), updated_at: requested }],
    [{ ...receipt, created_at: before }, summary()],
    [{ ...receipt, user: { ...user, type: 'User' } }, summary()],
    [summary()],
  ]) {
    const result = await collect(notes)
    assert.equal(result.waits, 40)
    assert.match(result.reason, /期限内/)
  }
})

test('新たな必須指摘を定型報告より優先し、修正の権限がないときは停止する', async () => {
  const result = await collect([receipt, summary()], { reviews: [review] })
  assert.match(result.reason, /トークン/)
})

test('依頼の情報が足りない場合は旧版の報告を採用せず、待機中に版が変われば終了する', async () => {
  for (const env of [{ CODEX_REQUEST_ID: '' }, { CODEX_REQUESTED_AT: '' }]) {
    const result = await collect([receipt, summary()], { env })
    assert.match(result.reason, /依頼の番号または時刻/)
  }
  const changed = await collect([receipt], {
    tick(_, pull) {
      pull.head.sha = 'b'.repeat(40)
    },
  })
  assert.deepEqual(changed, { waits: 1, reason: '' })
})
