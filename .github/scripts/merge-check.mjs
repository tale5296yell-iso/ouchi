// 統合担当が、確認済みの基点から実行する。GitHub には読み取りだけを行う。
import { execFileSync } from 'node:child_process'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from 'node:fs'
import { dirname, isAbsolute, join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'
import { history } from './ai-fix.mjs'
import { codexEvidence } from './merge-codex.mjs'
import { claudeEvidence, inspectRuns } from './merge-runs.mjs'

const sha = (value) => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)
const doc = (path) => path.endsWith('.md')
const workflow = (path) => path.startsWith('.github/workflows/')
function requireThat(ok, reason) {
  if (!ok) throw Error(reason)
}

// 1ページの成功だけで判断しない。制限や欠落は保留にする。
function readPage(path) {
  return JSON.parse(
    execFileSync('gh', ['api', '--method', 'GET', path], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  )
}

// クラウド環境の旧版 gh でも動くよう、ページを明示して取得する。
export function ghGet(path, read = readPage) {
  if (!path.includes('per_page=100')) return read(path)
  const rows = []
  let total
  for (let i = 1; i <= 100; i++) {
    const page = read(path + '&page=' + i)
    const items = Array.isArray(page) ? page : (page.workflow_runs ?? page.jobs)
    requireThat(Array.isArray(items), '一覧の形式が不明です')
    if (!Array.isArray(page)) {
      if (i === 1) total = page.total_count
      requireThat(
        Number.isSafeInteger(total) && total === page.total_count,
        '実行件数が変わりました',
      )
    }
    rows.push(...items)
    if (items.length < 100 || rows.length === total) {
      requireThat(total === undefined || rows.length === total, '実行一覧に漏れがあります')
      return rows
    }
  }
  throw Error('一覧の件数が多すぎます')
}

function fileNames(files, count) {
  requireThat(
    Array.isArray(files) &&
      files.length &&
      files.length === count &&
      new Set(files.map((f) => f.filename)).size === count,
    '変更一覧が不完全です',
  )
  const names = files.flatMap((f) =>
    f.status === 'renamed' || f.previous_filename !== undefined
      ? [f.filename, f.previous_filename]
      : [f.filename],
  )
  requireThat(
    names.every((x) => typeof x === 'string' && x && !/[\r\n]/.test(x)),
    '変更パスが不明です',
  )
  return names
}

function readRisk(file) {
  requireThat(
    file.type === 'file' && file.encoding === 'base64' && file.content,
    '基点の重要箇所一覧を取得できません',
  )
  const patterns = Buffer.from(file.content, 'base64')
    .toString('utf8')
    .split(/\r?\n/)
    .filter((p) => p && !p.startsWith('#'))
  // 既存の Bash と同じく * は / を含む。未知の構文で重要度を下げない。
  const tests = patterns.map((p) => {
    requireThat(!/[[\]\\]/.test(p), '重要箇所のパターンを確認してください')
    return new RegExp(
      '^' +
        p
          .replace(/[.+^$(){}|]/g, '\\$&')
          .replaceAll('*', '.*')
          .replaceAll('?', '.') +
        '$',
      'u',
    )
  })
  return (name) => tests.some((t) => t.test(name))
}

// 進行担当が独立した担当から直接受け取った結果を、PR の外で照合する。
// この記録は署名ではない。実際の担当と独立性は進行担当が会話で確認する。
function checkSubagent(file, { repo, number, approved, base, provider, needOwnerApproval }) {
  requireThat(
    typeof file === 'string' && isAbsolute(file),
    '独立レビューの記録を絶対パスで指定してください',
  )
  const owner = (entry, mode) =>
    process.platform === 'win32' ||
    (entry.uid === process.getuid() && (entry.mode & 0o777) === mode)
  let report
  try {
    // リンク経由や作業ツリー内の記録を採用しない。読み出し前に実体を照合する。
    const dir = dirname(file)
    requireThat(realpathSync.native(file) === normalize(file), '実体のパスが異なります')
    for (let path = dir; ; path = dirname(path)) {
      const entry = lstatSync(path)
      requireThat(entry.isDirectory() && !entry.isSymbolicLink(), '保存場所が不正です')
      // 一部のクラウド環境では /tmp にも空の .git マウントが置かれる。
      const marker = join(path, '.git')
      const git = lstatSync(marker, { throwIfNoEntry: false })
      requireThat(!git || (git.isDirectory() && !readdirSync(marker).length), '作業ツリーの中です')
      if (path === dir) requireThat(owner(entry, 0o700), '専用フォルダを確認してください')
      if (dirname(path) === path) break
    }
    const before = lstatSync(file)
    requireThat(before.isFile() && !before.isSymbolicLink(), '通常ファイルが必要です')
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const entry = fstatSync(fd)
      requireThat(
        entry.isFile() &&
          entry.dev === before.dev &&
          entry.ino === before.ino &&
          entry.nlink === 1 &&
          owner(entry, 0o600) &&
          entry.size > 0 &&
          entry.size <= 65536,
        'ファイルが不正です',
      )
      const raw = readFileSync(fd, 'utf8')
      report = JSON.parse(raw)
      // 型とキー数は下で照合。平坦な記録の文字列以外にある区切りも数え、重複キーを拒否する。
      const separators = raw.replace(/"(?:[^"\\]|\\.)*"/g, '').split(':').length - 1
      requireThat(separators === Object.keys(report).length, '確認記録のキーが重複しています')
    } finally {
      closeSync(fd)
    }
  } catch {
    throw Error(
      '独立レビューの記録を安全に読み取れません。リポジトリ外の専用フォルダ・権限・形式を確認してください',
    )
  }
  const reviewer =
    provider === 'codex' ? /^\/root(?:\/[a-z0-9_]+)+$/ : /^claude:[a-zA-Z0-9][a-zA-Z0-9_-]*$/
  requireThat(
    report?.repo === repo &&
      report.pr === number &&
      report.base === base &&
      report.head === approved &&
      report.provider === provider &&
      typeof report.reviewer === 'string' &&
      reviewer.test(report.reviewer) &&
      report.independent === true &&
      report.complete === true &&
      report.required === 0 &&
      typeof report.summary === 'string' &&
      report.summary.trim() &&
      Object.keys(report).length === 11,
    '独立レビューの対象版・担当側・独立した担当・所見・完了と必須指摘の解消を確認してください',
  )
  // 本人の意思や確認範囲の妥当性は進行担当が照合する。空欄や承認の一言だけで代用しない。
  const approval = report.ownerApproval
  const generic =
    /^(?:ok|yes|no|true|false|approved?|pending|none|null|n\/?a|なし|不要|保留|未定|(?:本人)?(?:未)?(?:承認|確認|許可)(?:済み?)?)$/i
  requireThat(
    needOwnerApproval
      ? typeof approval === 'string' &&
          /\p{L}.*\p{L}/su.test(approval) &&
          !generic.test(approval.normalize('NFKC').replace(/[\s。.!！]/gu, ''))
      : approval === null,
    '本人確認欄には重要変更なら本人が確認した範囲を具体的に記載し、通常変更なら null を指定してください',
  )
}

export function plan({ files, pull, labels, risk, fixed }) {
  const ref = pull.head?.ref
  const provider = typeof ref === 'string' && /^(codex|claude)\/.+$/u.exec(ref)?.[1]
  requireThat(provider, '開発の担当側を示す codex/ または claude/ ブランチが必要です')
  const names = fileNames(files, pull.changed_files)
  const rules = names.some(workflow)
  const full =
    rules || names.some(risk) || labels.includes('review:full') || labels.includes('ai-review:full')
  // テスト・仮公開は各ワークフローの除外条件を維持。docs/ 内の実装も独立確認は省略しない。
  const skipBuild = names.every((name) => doc(name) || name.startsWith('docs/'))
  requireThat(
    [pull.additions, pull.deletions].every((n) => Number.isSafeInteger(n) && n >= 0),
    '変更規模が不明です',
  )
  return {
    provider,
    needOwnerApproval: full,
    needSubagent: full || Boolean(fixed) || !names.every(doc),
    needTest: !skipBuild,
    needPreview: !skipBuild,
    allowPreviewSkip:
      rules || names.some((n) => n.startsWith('migrations/') || n.startsWith('wrangler.')),
  }
}

// 現版から直接の親へたどる。別系統、テスト、改名前を含む重要箇所は省略不可。
function previousDoc(get, root, head, commits, risk) {
  if (commits[0] === head) return null
  const c = get(root + '/commits/' + head)
  if (
    c.sha !== head ||
    c.parents?.length !== 1 ||
    !commits.includes(c.parents[0].sha) ||
    !c.files?.length ||
    c.files.length >= 300
  )
    return null
  return fileNames(c.files, c.files.length).every((f) => doc(f) && !risk(f) && !workflow(f))
    ? c.parents[0].sha
    : null
}

// 履歴の差し替えで一覧から消えた版についても、依頼の完了と行指摘を別々に照合する。
function checkCodexHistory({ pull, commits, comments, reviews, lines, bot, evidence }) {
  const byCodex = (item) =>
    item.user?.type === 'Bot' && item.user.login === (bot || 'chatgpt-codex-connector[bot]')
  const pending = new Map()
  const requests = new Map()
  const answered = (version, time) => {
    if (Date.parse(time) > pending.get(version)) pending.delete(version)
  }
  for (const c of comments) {
    if (c.user?.type !== 'User' || c.issue_url !== pull.issue_url) continue
    const version = c.body?.match(/^@codex review\r?\n対象の版 ([a-f0-9]{40})(?:\s|$)/)?.[1]
    if (!version || commits.includes(version)) continue
    const date = Date.parse(c.created_at)
    if (!Number.isSafeInteger(c.id) || c.id <= 0 || !Number.isFinite(date)) return false
    if (!requests.has(version)) requests.set(version, [])
    requests.get(version).push(date)
    pending.set(version, Math.max(pending.get(version) ?? -Infinity, date))
  }

  const current = evidence(pull.head.sha)
  const botReviews = new Map(reviews.filter(byCodex).map((r) => [r.id, r]))
  const minor = /^(?:\*\*)?(?:<sub>)*!?\[?P[23](?= Badge\]|\]|\s|[：:])/u
  const optionalReviews = new Set()
  // 同じ版でも再依頼の前後は別の確認。時刻が境界と同じなら判別できない。
  const period = (version, time) => {
    const dates = requests.get(version)
    if (!dates) return version
    const t = Date.parse(time)
    if (!Number.isFinite(t) || dates.includes(t)) return null
    return version + ':' + dates.filter((date) => date < t).length
  }
  const optionalPeriods = new Set()
  let inHistory = false
  for (const line of lines) {
    if (!byCodex(line) || line.in_reply_to_id != null) continue
    const review = botReviews.get(line.pull_request_review_id)
    if (!review || review.commit_id !== line.original_commit_id) return false
    if (commits.includes(line.original_commit_id)) continue
    // 先頭を過去の合格版に戻しても、履歴外の必須・不明な指摘は消せない。
    if (
      current !== 'clean' ||
      review.state !== 'COMMENTED' ||
      line.pull_request_url !== pull.url ||
      !Number.isSafeInteger(line.id) ||
      line.id <= 0 ||
      typeof line.body !== 'string' ||
      !minor.test(line.body.trimStart())
    )
      return false
    optionalReviews.add(review.id)
    const key = period(review.commit_id, review.submitted_at)
    if (key) optionalPeriods.add(key)
  }
  const known = new Set([...commits, ...pending.keys()])
  for (const r of botReviews.values()) {
    if (r.state === 'DISMISSED') continue
    if (commits.includes(r.commit_id)) {
      inHistory = true
      continue
    }
    if (
      !sha(r.commit_id) ||
      r.pull_request_url !== pull.url ||
      !Number.isSafeInteger(r.id) ||
      r.id <= 0 ||
      (r.state !== 'APPROVED' && !optionalReviews.has(r.id))
    )
      return false
    known.add(r.commit_id)
    answered(r.commit_id, r.submitted_at)
  }
  // 行がなく集計だけが残る場合もある。短縮版は旧依頼・正式レビューの対象も含めて照合する。
  const summaries = []
  for (const c of comments) {
    if (!byCodex(c) || c.issue_url !== pull.issue_url || typeof c.body !== 'string') continue
    const marker = c.body.match(
      /^(?:<!-- codex-pull-request-review-summary -->\r?\n)?<!-- codex-review-state:v1 ([^\r\n]+) -->(?:\r?\n|$)/,
    )
    if (!marker) {
      if (/^<!-- codex-(?:pull-request-review-summary|review-state:)/.test(c.body)) return false
      continue
    }
    let state
    try {
      state = JSON.parse(marker[1]).code_review
    } catch {
      return false
    }
    const ref = state?.commit_sha
    if (typeof ref !== 'string' || !/^[0-9a-f]{10,40}$/.test(ref)) return false
    if (sha(ref)) known.add(ref)
    summaries.push({ state, time: c.updated_at ?? c.created_at })
  }
  for (const { state, time } of summaries) {
    const matches = [...known].filter((version) => version.startsWith(state.commit_sha))
    if (matches.length > 1) return false
    if (commits.includes(matches[0])) {
      inHistory = true
      continue
    }
    if (
      state.status !== 'completed' ||
      typeof state.has_any_findings !== 'boolean' ||
      typeof state.has_unresolved_findings !== 'boolean' ||
      (state.has_unresolved_findings &&
        !(state.has_any_findings && optionalPeriods.has(period(matches[0], time))))
    )
      return false
    if (matches.length) answered(matches[0], time)
  }
  if (pending.size) return false
  // 旧ラベルだけでは再確認を求めない。履歴内の確認は新しい版を優先する。
  for (const version of commits.slice().reverse()) {
    const status = version === pull.head.sha ? current : evidence(version)
    if (status !== 'missing') return status === 'clean'
  }
  return !inHistory
}

function checkReviews({ get, repo, number, pull, labels, files, risk, bot }) {
  const root = 'repos/' + repo
  const pr = root + '/pulls/' + number
  const list = (path) => get(path + '?per_page=100')
  const comments = list(root + '/issues/' + number + '/comments')
  const reviews = list(pr + '/reviews')
  const lines = list(pr + '/comments')
  const log = list(pr + '/commits')
  const commits = log.map((c) => c.sha)
  const head = pull.head.sha
  requireThat(
    commits.length === pull.commits &&
      commits.at(-1) === head &&
      commits.every(sha) &&
      new Set(commits).size === commits.length,
    'コミットの履歴が不完全です',
  )
  requireThat(
    comments.length === pull.comments && lines.length === pull.review_comments,
    '確認中にコメント件数が変わりました',
  )
  const attempts = history(comments)
  // 変更なし・途中失敗でも予約した回数は消さない。反映された修正だけをたどる。
  requireThat(
    attempts.length <= 2 &&
      attempts.length === labels.filter((l) => l.startsWith('AIの直し-v2-')).length &&
      new Set(attempts.map((a) => a.head)).size === attempts.length &&
      attempts.every(
        (a, i) =>
          a.round === i + 1 &&
          labels.includes('AIの直し-v2-' + a.round) &&
          commits.includes(a.head),
      ),
    '自動修正の記録・版・回数を確認してください',
  )
  const fixes = attempts.filter((a) => {
    if (a.next === '-') return false
    const saved = log.find((c) => c.sha === a.next)
    // 送信前に次の版が記録される。送信失敗の報告があれば未反映として扱う。
    if (
      !saved &&
      comments.some(
        (c) =>
          c.user.type === 'Bot' &&
          c.user.login === 'github-actions[bot]' &&
          c.body.split('\n')[0] === '<!-- ai-fix:failure ' + a.head + ' -->',
      )
    )
      return false
    requireThat(
      saved?.parents?.length === 1 && saved.parents[0].sha === a.head,
      '自動修正の版が履歴と一致しません',
    )
    return true
  })
  const evidence = (target) =>
    codexEvidence({ pull, head: target, bot, comments, reviews, lines, commits })
  const legacy = (target) => claudeEvidence({ get, repo, number, head: target })
  const reasons = []
  const fixed = fixes.at(-1)
  // 修正後に人がコードを足した場合は、その版で実装者に応じた確認に戻す。
  let cursor = head
  while (fixed && cursor && cursor !== fixed.next)
    cursor = previousDoc(get, root, cursor, commits, risk)
  const follow = Boolean(fixed && cursor === fixed.next)
  const policy = plan({ files, pull, labels, risk, fixed: follow })
  if (reviews.some((r) => r.state === 'CHANGES_REQUESTED' && r.commit_id === head))
    reasons.push('現版に変更要求があります')
  // 自動修正の根拠は Codex の指摘で照合する。旧方式では Claude の指摘も根拠になる。
  if (follow) {
    const first = fixes[0].next === fixed.head ? fixes[0] : fixed
    for (const fix of new Set([first, fixed])) {
      if (evidence(fix.head) !== 'findings' && legacy(fix.head) !== 'findings')
        reasons.push(fix.round + '回目の修正前の確認記録が不足しています')
    }
  }
  if (!checkCodexHistory({ pull, commits, comments, reviews, lines, bot, evidence }))
    reasons.push('旧 Codex の確認状況または未解決の指摘を確認してください')
  // 旧運用で届いた必須指摘を、追加コミットやレビューの失敗だけで解消扱いにしない。
  // 自動修正済みなら、修正後の版から確認する。Claude の新たな完了記録は求めない。
  const start = follow ? commits.indexOf(fixed.next) : 0
  for (const version of commits.slice(start).reverse()) {
    const status = legacy(version)
    if (status === 'missing' || status === 'invalid') continue
    if (status !== 'clean')
      reasons.push('旧レビューの進行中の処理または未解決の必須指摘を確認してください')
    break
  }
  if (reviews.some((r) => r.state === 'CHANGES_REQUESTED' && r.commit_id !== head))
    reasons.push('以前の変更要求の解消を確認してください')
  return { policy, reasons }
}

export function checkMerge({ repo, number, approved, base, subagentReview, bot, get = ghGet }) {
  requireThat(
    /^[\w.-]+\/[\w.-]+$/.test(repo) &&
      Number.isSafeInteger(number) &&
      number > 0 &&
      sha(approved) &&
      sha(base),
    'リポジトリ、PR 番号、本人が許可した版と基点の完全な ID が必要です',
  )
  const root = 'repos/' + repo
  const pr = root + '/pulls/' + number
  const read = () => {
    const p = get(pr)
    const branch = p.base.repo.default_branch
    requireThat(p.mergeable !== null, 'GitHub が競合を計算中です。数秒後にもう一度検査してください')
    requireThat(
      p.number === number &&
        p.state === 'open' &&
        p.draft === false &&
        p.mergeable === true &&
        p.head.repo?.full_name === repo &&
        p.base.repo.full_name === repo &&
        p.base.ref === branch &&
        p.head.ref &&
        p.head.sha === approved,
      '対象・版・下書き・競合の状態を確認してください',
    )
    requireThat(
      p.base.sha === base && get(root + '/commits/' + encodeURIComponent(branch)).sha === base,
      '基点が更新されました。組み合わせを再検査してください',
    )
    return p
  }
  const pull = read()
  const labels = pull.labels.map((l) => l.name).sort()
  requireThat(
    !labels.some((l) => ['review:skip', '人の確認待ち'].includes(l)),
    '自動処理を停止中です。本人の確認が必要です',
  )
  const files = get(pr + '/files?per_page=100')
  const risk = readRisk(get(root + '/contents/.github/ai-review-paths.txt?ref=' + base))
  // 同じ実行やジョブを複数の条件で使う場合だけ再利用する。PR と基点は再取得する。
  const cache = new Map()
  const once = (path) => {
    if (!cache.has(path)) cache.set(path, get(path))
    return cache.get(path)
  }
  const { policy, reasons } = checkReviews({
    get: once,
    repo,
    number,
    pull,
    labels,
    files,
    risk,
    bot,
  })
  if (policy.needSubagent)
    checkSubagent(subagentReview, { repo, number, approved, base, ...policy })
  else requireThat(subagentReview === undefined, 'この変更には独立レビューの記録は使えません')
  reasons.push(...inspectRuns({ ...policy, get: once, repo, number, head: approved, base }))
  const last = read()
  requireThat(
    last.updated_at === pull.updated_at &&
      last.head.ref === pull.head.ref &&
      JSON.stringify(last.labels.map((l) => l.name).sort()) === JSON.stringify(labels),
    '検査中に PR が更新されました。再検査してください',
  )
  return reasons
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [repo, n, flag, approved, baseFlag, base, ...extra] = process.argv.slice(2)
  try {
    requireThat(
      flag === '--approved' &&
        baseFlag === '--base' &&
        (!extra.length || (extra.length === 2 && extra[0] === '--subagent-review')),
      '使い方：node .github/scripts/merge-check.mjs OWNER/REPO PR番号 --approved 許可した版 --base 基点の版 [--subagent-review 記録の絶対パス]',
    )
    const reasons = checkMerge({
      repo,
      number: Number(n),
      approved,
      base,
      subagentReview: extra[1],
      bot: process.env.CODEX_BOT || undefined,
    })
    if (reasons.length) throw Error(reasons.join('\n'))
    console.log('検査通過。許可した版を指定して統合できます。対象 ' + approved + '、基点 ' + base)
  } catch (err) {
    console.error(
      '統合を保留します。' +
        (err.status !== undefined || err instanceof TypeError || err instanceof SyntaxError
          ? 'GitHub の情報を取得・照合できません。'
          : err.message),
    )
    process.exitCode = 1
  }
}
