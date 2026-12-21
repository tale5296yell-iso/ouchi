// ai-fix:review-mode-v1
// ai-fix:codex-request-v1
// 実行元は ai-fix.yml。PR の中のコードを実行せず、基点の版からこの2ファイルを読む。
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { codexResult, decideFix } from './ai-fix-guard.mjs'

const actions = 'github-actions[bot]'
const human = '人の確認待ち'
const mask = (text) => text.replaceAll('@', '＠')
const marker = /^<!-- ai-fix:v2 ([12]) ([0-9a-f]{40}) (-|[0-9a-f]{40}) -->(?=\n|$)/

export function history(comments) {
  return comments
    .flatMap((c) => {
      const m = c.user.login === actions && c.user.type === 'Bot' && c.body.match(marker)
      return m ? [{ round: Number(m[1]), head: m[2], next: m[3], id: c.id }] : []
    })
    .sort((a, b) => a.round - b.round)
}

// GitHub の時刻だけを比較する。集計コメントは再依頼のたびに同じ投稿が更新される。
const timestamp = (value) =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)
    ? Date.parse(value)
    : Number.NaN

export function cleanReceipt(comments, bot, head, requestedAt) {
  let found = false
  for (const c of comments) {
    if (c.user.login !== bot || c.user.type !== 'Bot' || !(timestamp(c.updated_at) > requestedAt))
      continue
    const m = c.body.match(
      /^(?:<!-- codex-pull-request-review-summary -->\r?\n)?<!-- codex-review-state:v1 ([^\r\n]+) -->(?:\r?\n|$)/,
    )
    if (!m) continue
    try {
      const s = JSON.parse(m[1]).code_review
      if (s.commit_sha !== head) continue
      if (
        s.status !== 'completed' ||
        s.has_any_findings !== false ||
        s.has_unresolved_findings !== false
      )
        return false
      found = true
    } catch {
      return false
    }
  }
  return found
}

// 同じ実行で得た構造化出力だけを使う。自由記述の過去のコメントは使わない。
export function claudeResult(raw, head) {
  // 呼び出し元は、失敗・出力なしのときだけ空オブジェクトを渡す。
  if (!raw || raw.trim() === '{}') return { failed: true }
  const invalid = () => {
    throw Error('Claude の結果を確認できない')
  }
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    // 構文エラーのメッセージに回答本文の一部が含まれることがある。
    invalid()
  }
  const valid = (part) =>
    part?.head === head &&
    typeof part.complete === 'boolean' &&
    Array.isArray(part.required) &&
    part.required.every((x) => typeof x === 'string' && x.trim())
  let texts
  if (Array.isArray(data)) {
    // 初回4分野・再確認・全体確認の順。欠けた分野だけを再確認で補える。
    const scopes = ['storage', 'api', 'ui', 'regression', 'retry', 'overall']
    if (data.length !== scopes.length || !/^[0-9a-f]{40}$/.test(head)) invalid()
    const missing = scopes.slice(0, 4).filter((_, i) => data[i] === null)
    if ((data[4] === null) !== (missing.length === 0)) invalid()
    for (const [i, part] of data.entries()) {
      if (part === null && i < 5) continue
      if (!valid(part) || !part.complete || part.scope !== scopes[i]) invalid()
      if (part.scope === 'retry') {
        if (
          !Array.isArray(part.covers) ||
          part.covers.length !== missing.length ||
          !missing.every((scope) => part.covers.includes(scope))
        )
          invalid()
      } else if (Object.hasOwn(part, 'covers')) invalid()
    }
    texts = data.flatMap((part) => part?.required ?? [])
  } else {
    // 分野別の結果が単体で届いても、従来の一括確認として処理しない。
    if (!valid(data) || Object.hasOwn(data, 'scope') || Object.hasOwn(data, 'covers')) invalid()
    if (!data.complete) return { failed: true }
    texts = data.required
  }
  return {
    head,
    complete: true,
    required: texts.map((_, i) => i + 1),
    texts,
  }
}

function api(path, method, payload) {
  const args = ['api', path]
  if (method) args.push('--method', method, '--input', '-')
  else if (path.includes('per_page=')) args.push('--paginate', '--slurp')
  const value = JSON.parse(
    execFileSync('gh', args, {
      encoding: 'utf8',
      input: JSON.stringify(payload),
      maxBuffer: 32 * 1024 * 1024,
    }),
  )
  return method || !path.includes('per_page=') ? value : value.flat()
}

export async function run(stage, env, event, request = api, pause = sleep) {
  const { REPO: repo, HEAD_SHA: head, CODEX_BOT: bot } = env
  const number = event.pull_request.number
  const base = 'repos/' + repo
  const pr = base + '/pulls/' + number
  const issue = base + '/issues/' + number
  const comments = () => request(issue + '/comments?per_page=100')
  const add = (name) => {
    const labels = request(issue + '/labels', 'POST', { labels: [name] })
    if (!labels.some((l) => l.name === name)) throw Error('ラベルを確認できません')
  }
  const note = (body) => request(issue + '/comments', 'POST', { body: mask(body) })
  const out = (name, value) => appendFileSync(env.GITHUB_OUTPUT, name + '=' + value + '\n')
  const limit = Number(env.MAX_ROUNDS)
  const collector = env.COLLECT === 'true'
  // 旧ワークフローの呼び出しや、担当と入口が異なる入力では何もしない。
  const mode = env.REVIEW_MODE
  if (collector ? !['claude', 'full'].includes(mode) : mode !== 'codex') return
  const getPull = () => request(pr)
  const current = (pull) =>
    pull.state === 'open' &&
    !pull.draft &&
    pull.head.sha === head &&
    pull.head.repo?.full_name === repo &&
    pull.base.repo.full_name === repo &&
    pull.head.ref === event.pull_request.head.ref &&
    !pull.labels.some((l) => ['review:skip', human].includes(l.name))
  const full = (pull) => pull.labels.some((l) => ['ai-review:full', 'review:full'].includes(l.name))
  const matchesMode = (p, attempts) => {
    if (full(p)) return mode === 'full'
    if (!p.head.ref.startsWith('codex/')) return mode === 'codex'
    // Codex 作で Codex の投稿を受けるのは、初回の自動修正後に再確認を依頼した版だけ。
    if (attempts.some((a) => a.round === 1 && a.next === head))
      return mode === 'codex' && p.labels.some((l) => l.name === 'ai-review:codex')
    return mode === 'claude' && p.labels.some((l) => l.name === 'ai-review:claude')
  }
  const stop = (reason) => {
    const p = getPull()
    if (
      p.state === 'open' &&
      !p.draft &&
      !p.labels.some((l) => [human, 'review:skip'].includes(l.name)) &&
      p.head.repo?.full_name === repo &&
      p.base.repo.full_name === repo &&
      p.number === number
    ) {
      add(human)
      note(
        '自動修正を停止しました。' +
          reason +
          ' 対象版 ' +
          head +
          '。実行記録と修正回数を確認してください。',
      )
    }
  }
  if (stage === 'failure') {
    const latest = getPull()
    if (
      latest.state !== 'open' ||
      latest.draft ||
      latest.labels.some((l) => l.name === 'review:skip') ||
      latest.head.repo?.full_name !== repo ||
      latest.base.repo.full_name !== repo
    )
      return
    const tag = '<!-- ai-fix:failure ' + head + ' -->'
    if (!latest.labels.some((l) => l.name === human)) add(human)
    if (
      !comments().some(
        (c) => c.user.login === actions && c.user.type === 'Bot' && c.body.startsWith(tag),
      )
    )
      note(
        tag +
          '\n自動修正に失敗しました。対象版 ' +
          head +
          ' の送信結果・修正回数を確認してください。',
      )
    return
  }
  if (!['prepare', 'finish'].includes(stage)) throw Error('未知の処理')
  const pull = getPull()
  if (!current(pull)) {
    if (stage !== 'prepare') throw Error('修正中に版または状態が変わりました')
    return
  }
  if (stage !== 'prepare') {
    const log = history(comments())
    const last = log.at(-1)
    if (
      last?.id !== Number(env.NOTE) ||
      last.head !== head ||
      last.round !== Number(env.ROUND) ||
      !pull.labels.some((l) => l.name === 'AIの直し-v2-' + last.round) ||
      !matchesMode(pull, log)
    )
      throw Error('予約後に状態が変わりました')
    const next = env.NEXT_SHA || '-'
    if (next !== '-' && !/^[a-f0-9]{40}$/.test(next)) throw Error('修正後の版が不正です')
    const summary = readFileSync(env.RUNNER_TEMP + '/summary.md', 'utf8').trim()
    if (!summary) throw Error('修正結果が空です')
    const prefix = '<!-- ai-fix:v2 ' + last.round + ' ' + head + ' ' + next + ' -->'
    const partial = env.RESOLVED === 'false'
    const reason = partial
      ? '未解決の指摘があります。直せた分を残し、残りは本人に確認します。'
      : next === '-'
        ? '変更がないため本人に確認します。'
        : last.round >= limit
          ? '自動修正の上限です。本人が確認してください。'
          : ''
    const body = [
      prefix,
      '## AI の直し（' + last.round + '回目）',
      env.WARNING,
      reason,
      mask(summary).slice(0, 30000),
    ]
      .filter(Boolean)
      .join('\n')
    request(base + '/issues/comments/' + last.id, 'PATCH', { body })
    if (reason) add(human)
    out('hold', reason ? 'yes' : 'no')
    return
  }
  if (mode !== 'full' && full(pull)) return
  if (mode === 'full' && !full(pull)) return stop('両者の確認指定が変わりました。')
  const source = collector ? 'collector' : 'review'
  const attempts = history(comments())
  if (!matchesMode(pull, attempts)) return
  const decide = (p, results) =>
    decideFix({ repo, number, pull: p, head, mode, source, results, attempts, limit })
  const pre = decide(pull, {})
  if (pre.action === 'hold') return stop(pre.reason)
  if (pre.action !== 'wait') return

  const results = {}
  if (collector) results.claude = claudeResult(env.CLAUDE_RESULT, head)
  if (mode === 'claude' && results.claude.failed) return stop('Claude の単独確認を完了できません。')
  const requestId = Number(env.CODEX_REQUEST_ID)
  const requestedAt = timestamp(env.CODEX_REQUESTED_AT)
  if (
    mode === 'full' &&
    (!Number.isSafeInteger(requestId) || requestId <= 0 || !Number.isFinite(requestedAt))
  )
    return stop('今回の Codex 依頼の番号または時刻が不明です。')
  let lines = []
  let sawReceipt = false
  // 順序の異なる投稿と集計更新を、従来どおり最長40回の待機で照合する。
  const polls = mode === 'claude' ? 0 : collector ? 41 : 3
  for (let i = 0; i < polls; i++) {
    if (i) await pause(collector ? 15000 : 3000)
    if (!current(getPull())) return
    const reviews = request(pr + '/reviews?per_page=100')
    const review = reviews
      .filter(
        (r) =>
          r.user.login === bot &&
          r.user.type === 'Bot' &&
          r.commit_id === head &&
          (collector ? timestamp(r.submitted_at) > requestedAt : r.id === event.review.id),
      )
      .at(-1)
    if (review) {
      lines = request(pr + '/comments?per_page=100')
      results.codex = codexResult(pull, review, lines, bot)
      if (results.codex) break
    } else if (collector) {
      const notes = comments()
      // 同じ版への再依頼では、前回の定型報告も完了記録も残る。新しい両方が必要。
      const receipt = notes.some(
        (c) =>
          c.user?.login === bot &&
          c.user.type === 'Bot' &&
          Number.isSafeInteger(c.id) &&
          c.id > requestId &&
          timestamp(c.created_at) >= requestedAt &&
          c.body.startsWith('<!-- codex-review-receipt:v1 -->') &&
          c.body.includes("Didn't find any major issues") &&
          c.body.includes('**Reviewed commit:** `' + head.slice(0, 10) + '`'),
      )
      sawReceipt ||= receipt
      if (receipt && cleanReceipt(notes, bot, head, requestedAt)) {
        results.codex = { head, complete: true, required: [] }
        break
      }
    }
  }
  const fresh = getPull()
  if (!current(fresh) || !matchesMode(fresh, attempts)) return
  if (mode === 'full' && !results.codex)
    return stop(
      sawReceipt
        ? '今回の Codex の指摘なしの報告と対象版の完了記録を期限内に照合できません。'
        : '今回の Codex のレビューまたは指摘なしの報告を期限内に確認できません。',
    )
  const decision = decide(fresh, results)
  if (decision.action === 'skip') return
  if (decision.action !== 'fix') return stop(decision.reason)
  if (env.HAS_PAT !== 'true') return stop('再テストを起動できるトークンがありません。')

  const feedback = [
    ...lines
      .filter((c) => decision.required.codex?.includes(c.id))
      .map((c) => c.path + '\n' + c.body),
    ...(results.claude?.texts ?? []),
  ]
  writeFileSync(env.RUNNER_TEMP + '/feedback.md', feedback.join('\n\n'))
  const label = 'AIの直し-v2-' + decision.round
  const warning = results.claude?.failed
    ? 'Claude のレビューは失敗。Codex の指摘だけを直します。両者の再確認が必要です。'
    : ''
  out('warning', warning)
  const reservation = note(
    '<!-- ai-fix:v2 ' + decision.round + ' ' + head + ' - -->\n自動修正を開始します。' + warning,
  )
  add(label)
  out('round', decision.round)
  out('note', reservation.id)
  out('go', 'yes')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(
    process.argv[2],
    process.env,
    JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')),
  )
}
