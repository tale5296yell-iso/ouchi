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
const doc = (path) => path.endsWith('.md') || path.startsWith('docs/')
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
function checkSubagent(file, { repo, number, approved, base }) {
  requireThat(
    typeof file === 'string' && isAbsolute(file),
    '標準レビューの記録を絶対パスで指定してください',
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
      '標準レビューの記録を安全に読み取れません。リポジトリ外の専用フォルダ・権限・形式を確認してください',
    )
  }
  requireThat(
    report?.repo === repo &&
      report.pr === number &&
      report.base === base &&
      report.head === approved &&
      typeof report.reviewer === 'string' &&
      /^\/root(?:\/[a-z0-9_]+)+$/.test(report.reviewer) &&
      report.independent === true &&
      report.complete === true &&
      report.required === 0 &&
      typeof report.summary === 'string' &&
      report.summary.trim() &&
      Object.keys(report).length === 9,
    '標準レビューの対象版・独立した担当・所見・完了と必須指摘の解消を確認してください',
  )
}

export function plan({ files, pull, labels, risk, threshold, fixed }) {
  const names = fileNames(files, pull.changed_files)
  const rules = names.some(workflow)
  const other =
    names.some((x) => !x.startsWith('.github/') && risk(x)) || labels.includes('review:full')
  const full = rules || other || names.some(risk) || labels.includes('ai-review:full')
  const docs = names.every(doc)
  requireThat(
    [threshold, pull.additions, pull.deletions].every((n) => Number.isSafeInteger(n) && n >= 0),
    '変更規模が不明です',
  )
  const standard = fixed || (!docs && pull.additions + pull.deletions >= threshold)
  let required = []
  if (full) required = rules && !other ? ['codex'] : ['codex', 'claude']
  else {
    // 旧方式ですでに依頼した結果や処理中の修正は、手元の記録だけで上書きしない。
    if (fixed) required = ['codex']
    else required = ['codex', 'claude'].filter((who) => labels.includes('ai-review:' + who))
  }
  return {
    required,
    needSubagent: standard && !full,
    needTest: !docs,
    needPreview: !docs,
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

function checkReviews({ get, repo, number, pull, labels, files, threshold, risk, bot }) {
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
  const evidence = (who, target) =>
    who === 'codex'
      ? codexEvidence({ pull, head: target, bot, comments, reviews, lines, commits })
      : claudeEvidence({ get, repo, number, head: target })
  const reasons = []
  const fixed = fixes.at(-1)
  // 修正後に人がコードを足した場合は、その版で実装者に応じた確認に戻す。
  let cursor = head
  while (fixed && cursor && cursor !== fixed.next)
    cursor = previousDoc(get, root, cursor, commits, risk)
  const follow = Boolean(fixed && cursor === fixed.next)
  const policy = plan({ files, pull, labels, risk, threshold, fixed: follow })
  if (reviews.some((r) => r.state === 'CHANGES_REQUESTED' && r.commit_id === head))
    reasons.push('現版に変更要求があります')
  if (follow && policy.required.length === 1 && /^codex\/.+/.test(pull.head.ref)) {
    // Claude が実装を確認し、その指摘を直した場合だけ、差分を Codex に引き継ぐ。
    // 途中で手動変更を挟めば直前の Claude の確認からたどり直す。
    const first = fixes[0].next === fixed.head ? fixes[0] : fixed
    if (evidence('claude', first.head) !== 'findings')
      reasons.push('修正前の Claude の確認記録が不足しています')
    if (first !== fixed && evidence('codex', fixed.head) !== 'findings')
      reasons.push('2回目の修正前の確認記録が不足しています')
  }
  for (const who of policy.required) {
    let target = head
    let status = evidence(who, target)
    // 変更なしでもその版で修正を試みたなら、古い合格には戻さない。
    while (
      status === 'missing' &&
      target !== fixed?.next &&
      !attempts.some((a) => a.head === target)
    ) {
      target = previousDoc(get, root, target, commits, risk)
      if (!target || (!follow && target === fixed?.next)) break
      status = evidence(who, target)
    }
    if (status !== 'clean') {
      const name = who === 'claude' ? 'Claude' : 'Codex'
      const reason =
        status === 'pending'
          ? '確認中'
          : status === 'findings'
            ? '未解決の指摘あり'
            : '対象版の完了記録なし'
      reasons.push(name + '：' + reason)
    }
  }
  // 省略可能な小変更でも、実際に届いている未解決の指摘は無視しない。
  if (
    !policy.required.includes('codex') &&
    ['pending', 'findings', 'invalid'].includes(evidence('codex', head))
  )
    reasons.push('Codex の確認状況または未解決の指摘を確認してください')
  // 途中で小変更になっても、以前の指摘を消さない。
  if (!fileNames(files, pull.changed_files).some(workflow) && policy.required.length < 2) {
    // 旧版に残った変更要求を、コミット追加や記録だけで解消扱いにしない。
    if (reviews.some((r) => r.state === 'CHANGES_REQUESTED' && r.commit_id !== head))
      reasons.push('以前の変更要求の解消を確認してください')
    // 旧ラベルが消えていても、既に届いた現版の必須・失敗を見逃さない。
    if (!policy.required.includes('claude')) {
      // ラベルが外れた場合も、未確認のコミットを飛ばして最新の実判定を探す。
      // 既に自動修正を照合した場合は修正前の指摘を再度数えない。
      const start = follow ? commits.indexOf(fixed.next) : 0
      for (const version of commits.slice(start).reverse()) {
        const status = evidence('claude', version)
        if (status === 'missing') continue
        if (status !== 'clean')
          reasons.push('Claude の確認状況または未解決の指摘を確認してください')
        break
      }
    }
    const byCodex = (item) =>
      item.user?.type === 'Bot' && item.user.login === (bot || 'chatgpt-codex-connector[bot]')
    if (
      !policy.required.includes('codex') &&
      evidence('codex', head) !== 'clean' &&
      (comments.some((c) => byCodex(c) && c.body?.includes('<!-- codex-review-state:v1 ')) ||
        reviews.some((r) => byCodex(r) && r.state !== 'DISMISSED') ||
        lines.some((l) => byCodex(l) && l.in_reply_to_id == null))
    )
      reasons.push('以前の Codex の確認記録と未解決の指摘を確認してください')
  }
  return { policy, reasons }
}

export function checkMerge({
  repo,
  number,
  approved,
  base,
  subagentReview,
  threshold = 30,
  bot,
  get = ghGet,
}) {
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
      get(root + '/commits/' + encodeURIComponent(branch)).sha === base,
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
    threshold,
    risk,
    bot,
  })
  if (policy.needSubagent) checkSubagent(subagentReview, { repo, number, approved, base })
  else requireThat(subagentReview === undefined, 'この変更には標準レビューの記録は使えません')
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
      threshold: Number(process.env.AI_REVIEW_SMALL_LINES || 30),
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
