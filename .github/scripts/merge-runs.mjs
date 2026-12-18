// 同じ版でも別 PR や push の結果は使わない。PR 情報の欠落時に過去の成功へ戻らない。
function runsFor({ get, repo, number, head }) {
  const runs = get(`repos/${repo}/actions/runs?head_sha=${head}&per_page=100`)
  return (name, event = 'pull_request') =>
    runs
      .filter(
        (run) =>
          run.path === `.github/workflows/${name}.yml` &&
          run.event === event &&
          run.head_sha === head &&
          (!run.pull_requests?.length ||
            run.pull_requests.some((pr) => !pr.number || pr.number === number)),
      )
      .sort((a, b) => b.run_number - a.run_number || b.id - a.id)
}

const succeeded = (item) => item.status === 'completed' && item.conclusion === 'success'
const active = (run) => run.status !== 'completed'

function runJob({ get, repo, head, number }, run, name, base) {
  if (
    !run ||
    active(run) ||
    !['success', 'skipped'].includes(run.conclusion) ||
    !Number.isSafeInteger(run.run_attempt) ||
    run.head_repository?.full_name !== repo ||
    !run.pull_requests?.some(
      (pr) => pr.number === number && pr.head?.sha === head && (!base || pr.base?.sha === base),
    )
  )
    return null
  const jobs = get(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`)
  return jobs.find(
    (job) =>
      job.name === name &&
      job.run_id === run.id &&
      job.run_attempt === run.run_attempt &&
      job.head_sha === head,
  )
}

// 実行全体が成功でも、シークレット不足などで手順が省略されることがある。
function passedSteps(run, job) {
  if (!job || !succeeded(run) || !succeeded(job)) return []
  return job?.steps?.filter(succeeded).map((step) => step.name) ?? []
}

export function inspectRuns(options) {
  const { base, head, needTest, needPreview } = options
  const runs = runsFor(options)
  const reasons = []
  if (needTest) {
    // 実行履歴の PR 情報だけに頼らず、確認時点の組も照合する。
    const run = runs('check')[0]
    const steps = passedSteps(run, runJob(options, run, 'check', base))
    if (!base || !steps.includes('確認') || !steps.includes(`確認した組 ${base} ${head}`)) {
      reasons.push('現版と最新の基点を組み合わせたテストの成功を確認できません。')
    }
  }
  if (needPreview) {
    const run = runs('preview')[0]
    const job = runJob(options, run, 'preview')
    const steps = passedSteps(run, job)
    // 本番とデータを共有する場合の見送り。鍵の不足による省略とは区別する。
    const excluded =
      options.allowPreviewSkip &&
      steps.includes('PR 全体で移行と公開設定の変更を確認') &&
      job.steps.some((s) => s.name === 'シークレットがあるか' && s.conclusion === 'skipped')
    if (!excluded && !steps.includes('確認用の版を上げる')) {
      reasons.push('現版の仮公開のアップロード成功を確認できません。')
    }
  }
  if (runs('ai-review').some(active) || runs('ai-fix', 'pull_request_review').some(active)) {
    reasons.push('現版の AI レビューまたは自動修正が進行中です。')
  }
  return reasons
}

export function claudeEvidence(options) {
  const reviews = runsFor(options)('ai-review')
  if (reviews.some(active)) return 'pending'
  for (const run of reviews) {
    const job = runJob(options, run, 'Claude のレビュー')
    if (!job) return 'invalid'
    if (active(job)) return 'pending'
    // 同じ版の再提出で明示的に省略されたときだけ、直前の同版の判定を探す。
    if (job.conclusion === 'skipped') continue
    const steps = passedSteps(run, job)
    const clean = steps.includes('Claude の完了を確認（必須なし）')
    const findings = steps.includes('Claude の完了を確認（必須あり）')
    if (clean === findings) return 'invalid'
    return clean ? 'clean' : 'findings'
  }
  return 'missing'
}
