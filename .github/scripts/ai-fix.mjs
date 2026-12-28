// 旧版の自動修正履歴をマージ前に照合する。書き込みや修正の実行は行わない。
const actions = 'github-actions[bot]'
const marker = /^<!-- ai-fix:v2 ([12]) ([0-9a-f]{40}) (-|[0-9a-f]{40}) -->(?=\n|$)/

export function history(comments) {
  return comments
    .flatMap((c) => {
      const m = c.user.login === actions && c.user.type === 'Bot' && c.body.match(marker)
      return m ? [{ round: Number(m[1]), head: m[2], next: m[3], id: c.id }] : []
    })
    .sort((a, b) => a.round - b.round)
}
