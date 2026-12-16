#!/usr/bin/env bash
# クラウドのセッション（claude.ai/code・スマホの Claude アプリ）が始まったときの準備（dev-kit のひな形）
#
# .claude/settings.json の SessionStart フックから呼ばれる。PC では何もしない。
#   - 依存パッケージを入れる（ロックファイルを見て pnpm か npm を選ぶ）
#   - Playwright が、入っている Chrome（Chrome for Testing）を使うようにする
#     （クラウドは Playwright のブラウザの配布元に通信できないため）
# 失敗してもセッションは止めない（理由を出して終わる）。

[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  echo 'export PW_CHANNEL=chrome' >>"$CLAUDE_ENV_FILE"
fi

if [ -f pnpm-lock.yaml ]; then
  corepack enable >/dev/null 2>&1 || true
  pnpm install --frozen-lockfile || echo "依存パッケージを入れられなかった（pnpm install）。手で入れ直す" >&2
elif [ -f package-lock.json ]; then
  npm ci || echo "依存パッケージを入れられなかった（npm ci）。手で入れ直す" >&2
fi
exit 0
