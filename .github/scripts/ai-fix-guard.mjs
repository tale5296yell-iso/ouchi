const sha = (value) => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)
const id = (value) => Number.isSafeInteger(value) && value > 0

// GitHub REST のレビューと行コメントから、今回の Codex の指摘だけを抽出する。
// 過去の指摘の commit_id は追随することがある。元の版とレビュー ID で結び付ける。
// 指摘なしの通常コメントは、呼び出し元で版と実行元を検証して扱う。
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
