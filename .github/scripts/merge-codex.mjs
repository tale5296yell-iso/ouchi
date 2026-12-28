// GitHub REST の取得結果だけを使う。古い行コメントの commit_id は現版に追随し得る。
import { codexResult } from './ai-fix-guard.mjs'

const summary =
  /^(?:<!-- codex-pull-request-review-summary -->\r?\n)?<!-- codex-review-state:v1 ([^\r\n]+) -->(?:\r?\n|$)/
const full = (sha) => typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha)

export function codexEvidence({
  pull,
  head,
  bot = 'chatgpt-codex-connector[bot]',
  comments,
  reviews,
  lines,
  commits,
}) {
  if (
    !pull?.url ||
    !pull.issue_url ||
    !bot ||
    ![comments, reviews, lines, commits].every(Array.isArray) ||
    !commits.every(full) ||
    !commits.includes(head) ||
    new Set(commits).size !== commits.length ||
    (pull.commits !== undefined && pull.commits !== commits.length)
  )
    return 'missing'
  const byBot = (item) => item?.user?.type === 'Bot' && item.user.login === bot
  // 同じ版に再依頼した場合は、新しい回答だけを合格の根拠にする。
  // 古い必須指摘や未解決の記録は、時刻だけを理由に捨てない。
  let requested = null
  for (const c of comments) {
    if (c.issue_url !== pull.issue_url || c.user?.type !== 'User') continue
    const match = c.body?.match(/^@codex review\r?\n対象の版 ([a-f0-9]{40})(?:\s|$)/)
    if (match?.[1] !== head) continue
    if (!Number.isSafeInteger(c.id) || c.id <= 0 || !Number.isFinite(Date.parse(c.created_at)))
      return 'invalid'
    if (!requested || c.id > requested.id) requested = c
  }
  const fresh = (date) => !requested || Date.parse(date) > Date.parse(requested.created_at)
  let freshOptional = false
  let clean = false
  let unresolved = null // 現版の集計が届くまでは解消済みと扱わない。
  const optional = new Set()
  let findings = false

  // 指摘なしの定型文だけでは未解決の指摘が残る場合がある。冒頭の機械用記録を照合する。
  for (const c of comments) {
    if (!byBot(c) || c.issue_url !== pull.issue_url || typeof c.body !== 'string') continue
    const m = c.body.match(summary)
    if (!m) continue
    let state
    try {
      state = JSON.parse(m[1]).code_review
    } catch {
      return 'missing'
    }
    const ref = state?.commit_sha
    if (typeof ref !== 'string' || !/^[0-9a-f]{10,40}$/.test(ref)) return 'missing'
    if (!head.startsWith(ref)) continue
    if (
      ref !== head &&
      (pull.commits !== commits.length || commits.filter((sha) => sha.startsWith(ref)).length !== 1)
    )
      return 'missing'
    if (['running', 'pending', 'queued', 'in_progress'].includes(state.status)) return 'pending'
    if (
      state.status !== 'completed' ||
      typeof state.has_any_findings !== 'boolean' ||
      typeof state.has_unresolved_findings !== 'boolean'
    )
      return 'invalid'
    unresolved ||= state.has_unresolved_findings
    if (!unresolved && fresh(c.updated_at ?? c.created_at)) clean = true
  }

  for (const r of reviews) {
    if (!byBot(r) || r.pull_request_url !== pull.url || r.commit_id !== head) continue
    if (r.state === 'PENDING') return 'pending'
    if (r.state === 'DISMISSED') continue
    if (!Number.isSafeInteger(r.id) || r.id <= 0) return 'missing'
    if (r.state === 'CHANGES_REQUESTED') findings = true
    else if (r.state === 'APPROVED') {
      if (lines.some((l) => byBot(l) && l.pull_request_review_id === r.id)) return 'missing'
      if (fresh(r.submitted_at)) clean = true
    } else if (r.state === 'COMMENTED') {
      const result = codexResult(pull, r, lines, bot)
      if (!result) return 'invalid'
      if (result.required.length) findings = true
      else {
        optional.add(r.id)
        if (fresh(r.submitted_at)) freshOptional = true
      }
    } else return 'missing'
  }
  if (findings) return 'findings'
  if (optional.size) {
    // 必須の印がないだけでは足りない。現版の全指摘が正式レビューに紐づく P2/P3 の場合だけ例外。
    const minor = /^(?:\*\*)?(?:<sub>)*!?\[?P[23](?= Badge\]|\]|\s|[：:])/u
    // 未解決の集計は版をまたぐ。旧版の必須指摘や、軽微と確認できない記録を見落とさない。
    if (unresolved !== false) {
      const earlier = new Set()
      for (const r of reviews) {
        if (!byBot(r) || r.pull_request_url !== pull.url || r.commit_id === head) continue
        if (r.state === 'CHANGES_REQUESTED') return 'findings'
        if (r.state !== 'COMMENTED') continue
        const result = codexResult(pull, r, lines, bot)
        if (!result || result.required.length) return 'findings'
        earlier.add(r.id)
      }
      for (const l of lines) {
        if (!byBot(l) || l.original_commit_id === head || l.in_reply_to_id != null) continue
        if (!earlier.has(l.pull_request_review_id) || !minor.test(l.body.trimStart()))
          return 'findings'
      }
    }
    for (const l of lines) {
      if (!byBot(l) || l.original_commit_id !== head || l.in_reply_to_id != null) continue
      if (
        l.pull_request_url !== pull.url ||
        !optional.has(l.pull_request_review_id) ||
        !minor.test(l.body.trimStart())
      )
        return 'invalid'
    }
    return clean || freshOptional ? 'clean' : 'pending'
  }
  if (unresolved) return 'findings'
  return clean ? 'clean' : requested ? 'pending' : 'missing'
}
