#!/usr/bin/env bash
# リポジトリのルートで bash scripts/test-d1-guard.sh。外部通信・実データ・秘密の値は不要。
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# 実際の判定手順を取り出す。公開・適用の手順は実行しない。
extract() {
  sed -n "/^        id: $2$/,/^      - /p" ".github/workflows/$1.yml" |
    sed -n '/^        run: |$/,$p' | sed -n 's/^          //p' >"$tmp/$2.sh"
  test -s "$tmp/$2.sh"
}
extract preview gate
extract preview current
extract deploy guard
if grep -Eq 'migrations apply|PRE_UPLOAD_COMMAND' .github/workflows/preview.yml; then exit 1; fi
grep -Fq "if: steps.guard.outputs.apply == 'yes'" .github/workflows/deploy.yml

cd "$tmp"
export GITHUB_OUTPUT="$tmp/out" GITHUB_STEP_SUMMARY="$tmp/summary"
git init -q
commit() { git add -- migrations src; git -c user.name=test -c user.email=test@example.invalid commit -qm 試験; }
mkdir migrations src
touch migrations/0001_init.sql src/a
commit
export BASE
BASE=$(git rev-parse HEAD)
preview() {
  : >out
  HEAD_SHA=$(git rev-parse HEAD) bash gate.sh
  grep -qx "preview=$1" out
}
echo 変更 >src/a; commit; preview yes
touch migrations/0002_more.sql; commit; preview no
echo 追加 >src/a; commit; preview no
mv migrations/0002_more.sql src/new; commit; preview yes
mv migrations/0001_init.sql src/old; commit; preview no
if HEAD_SHA=不明 bash gate.sh 2>/dev/null; then exit 1; fi

# 本物のコマンドは呼ばず、各応答を固定する。
pnpm() { echo "$HISTORY"; }
gh() { echo "$RESPONSE"; }
export -f pnpm gh
export GITHUB_REPOSITORY=test/app GITHUB_SHA="$BASE" PR=1 SHA="$BASE"
current() {
  : >out
  RESPONSE="$1" bash current.sh
  test "$(cat out)" = "$2"
}
current '{"state":"open","draft":false,"head":{"sha":"'"$BASE"'"}}' ok=true
current '{"state":"open","draft":true,"head":{"sha":"'"$BASE"'"}}' ''
current '{"state":"open","draft":false,"head":{"sha":"過去"}}' ''

mv src/old migrations/0001_init.sql
export APPROVED='' GITHUB_RUN_ATTEMPT=1 RESPONSE="$BASE"
export HISTORY='[{"success":true,"results":[{"name":"0001_init.sql"}]}]'
bash guard.sh
test ! -s out
touch migrations/0002_more.sql
reject() {
  if bash guard.sh >/dev/null 2>error; then echo "停止しませんでした"; exit 1; fi
  test ! -s out
}
reject
grep -q 0002_more.sql summary
APPROVED=古い版 reject
APPROVED="$BASE" GITHUB_RUN_ATTEMPT=2 reject
APPROVED="$BASE" RESPONSE=更新後 reject
APPROVED="$BASE" HISTORY='[{"success":false}]' reject
APPROVED="$BASE" bash guard.sh
grep -qx 'apply=yes' out
echo '仮公開・本番移行の判定に成功'
