// 自動修正の前に、PR 単位の直列処理の中で判定する。通信・書き込みは行わない。
// 対象、確認担当、実行結果、修正履歴は信頼する呼び出し元から渡す。
// 判定が fix 以外なら回数を消費しない。skip はマージの許可を意味しない。
const sha = (value) => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)
const id = (value) => Number.isSafeInteger(value) && value > 0
const stop = (action, reason) => ({ action, reason })
const hold = (reason) => stop('hold', reason)
const skip = (reason) => stop('skip', reason)

// GitHub REST のレビューと行コメントから、今回の Codex の指摘だけを抽出する。
// 過去の指摘の commit_id は追随することがある。元の版とレビュー ID で結び付ける。
// 指摘なしの通常コメントや Claude の完了は、呼び出し元で版と実行元を検証して扱う。
export function codexResult(pull, review, comments, bot = 'chatgpt-codex-connector[bot]') {
  const byBot = (item) => item?.user?.type === 'Bot' && item.user.login === bot
  if (
    !bot ||
    !pull?.url ||
    review?.pull_request_url !== pull.url ||
    !byBot(review) ||
    !id(review.id) ||
    !sha(review.commit_id) ||
    !Array.isArray(comments) ||
    !['COMMENTED', 'CHANGES_REQUESTED'].includes(review.state)
  )
    return null

  const findings = comments.filter(
    (c) =>
      c?.pull_request_review_id === review.id &&
      c.pull_request_url === pull.url &&
      byBot(c) &&
      c.in_reply_to_id == null,
  )
  if (
    !findings.length ||
    findings.some(
      (c) => !id(c.id) || c.original_commit_id !== review.commit_id || typeof c.body !== 'string',
    )
  )
    return null

  // 印がない行だけを対象外にする。本文中で引用した優先度には反応しない。
  const required = []
  for (const c of findings) {
    const level = c.body
      .trimStart()
      .match(/^(?:\*\*)?(?:<sub>)*!?\[?(P[0-3]|必須)(?= Badge\]|\]|\s|[：:])/u)?.[1]
    if (['P0', 'P1', '必須'].includes(level)) required.push(c.id)
  }
  return { head: review.commit_id, complete: true, required: [...new Set(required)] }
}

// mode は重要度と依頼先から呼び出し元が確定する。ラベル単体からは推定しない。
// results は確認担当別の完了結果。required は今回の必須指摘の ID だけ。
// attempts は信頼する修正報告にある {round, head} の配列。実行前に予約した分も含む。
export function decideFix({
  repo,
  number,
  pull,
  head,
  mode,
  source,
  results,
  attempts,
  limit = 2,
}) {
  if (
    typeof repo !== 'string' ||
    !repo ||
    !id(number) ||
    pull?.number !== number ||
    pull.base?.repo?.full_name !== repo ||
    pull.head?.repo?.full_name !== repo
  )
    return hold('対象のリポジトリまたは PR が一致しない')
  if (pull.state !== 'open' || pull.draft !== false) return skip('下書きまたは終了済み')
  if (!Array.isArray(pull.labels) || pull.labels.some((l) => !l?.name))
    return hold('ラベルを確認できない')
  const labels = pull.labels.map((l) => l.name)
  if (labels.includes('人の確認待ち')) return skip('本人の確認待ち')
  if (labels.includes('review:skip')) {
    if (mode === 'full' || labels.includes('review:full')) return hold('重要な変更と省略指定が競合')
    return skip('通常の修正を省略')
  }
  if (!sha(head) || !sha(pull.head.sha)) return hold('対象の版が不明')
  if (pull.head.sha !== head) return skip('古い版への依頼')
  if (
    !['codex', 'claude', 'full'].includes(mode) ||
    (labels.includes('review:full') && mode !== 'full')
  )
    return hold('確認担当が不明または不一致')

  // 両者確認時は、個別の投稿イベントから直さない。完了後の集約側に一本化する。
  if (!['review', 'collector'].includes(source)) return hold('修正の入口が不明')
  if (source !== (mode === 'codex' ? 'review' : 'collector')) return skip('担当外の入口')
  if (!Number.isInteger(limit) || limit < 1 || limit > 2 || !Array.isArray(attempts))
    return hold('修正回数が不明')
  // 旧版の回数ラベルは残す。版を結び付けられる新形式だけを報告と照合する。
  const rounds = labels.filter((l) => l.startsWith('AIの直し-v2-'))
  if (
    rounds.length !== attempts.length ||
    new Set(attempts.map((a) => a?.head)).size !== attempts.length ||
    attempts.some(
      (a, i) => !sha(a?.head) || a.round !== i + 1 || !rounds.includes('AIの直し-v2-' + a.round),
    )
  )
    return hold('修正報告と回数ラベルが不一致')
  if (attempts.some((a) => a.head === head)) return skip('同じ版は処理済み')
  if (attempts.length >= limit) return hold('自動修正の上限')

  const targets = mode === 'full' ? ['codex', 'claude'] : [mode]
  const required = {}
  for (const name of targets) {
    const result = results?.[name]
    // Claude の実行失敗を「指摘なし」とは扱わない。確認できた Codex の分だけ直す。
    if (mode === 'full' && name === 'claude' && result?.failed === true) {
      if (!required.codex) return hold('Claude のレビューに失敗し、Codex の必須指摘はありません。')
      continue
    }
    if (result === undefined || result?.complete === false)
      return stop('wait', '確認結果の到着待ち')
    if (
      result?.head !== head ||
      result.complete !== true ||
      !Array.isArray(result.required) ||
      !result.required.every(id)
    )
      return hold('確認結果の版または指摘が不明')
    if (result.required.length) required[name] = [...new Set(result.required)]
  }
  if (!Object.keys(required).length) return skip('必須の指摘なし')
  return { action: 'fix', round: attempts.length + 1, head, required }
}
