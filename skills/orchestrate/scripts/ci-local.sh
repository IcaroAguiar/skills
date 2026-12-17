#!/usr/bin/env bash
# Local CI: merge the given branches over $BASE in a throwaway worktree, run the full gate
# against fresh services, and print the tested tree and branch heads.
# Usage: ci-local.sh <branch> [<branch>...]
# Output ends with HEAD <branch> <sha> lines, TREE=<sha> and EXIT=<code>. Full log: integ-check.log.
# EXIT=4 means a branch does not merge cleanly: ask its worker to merge the base and push.
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=/dev/null
source "$D/config.env"
[ $# -ge 1 ] || { echo "usage: $0 <branch>..." >&2; exit 2; }
W=$D/integ
LOG=$D/integ-check.log
[ -f "$HOME/.profile" ] && { set +u; source "$HOME/.profile" >/dev/null 2>&1 || true; set -u; }

compose() { docker compose -p "$COMPOSE_PROJECT" -f "$W/$COMPOSE_FILE" "$@"; }
teardown() { if [ -n "${COMPOSE_FILE:-}" ]; then compose down -v >/dev/null 2>&1 || true; fi; }

cd "$REPO"
git fetch -q -p origin
git worktree remove --force "$W" 2>/dev/null || true
git worktree prune
git worktree add -q --detach "$W" "$BASE"
cd "$W"
HEADS=()
for b in "$@"; do
  HEADS+=("HEAD $b $(git rev-parse "origin/$b")")
  if ! git merge -q --no-edit "origin/$b" >/dev/null 2>&1; then
    echo "CONFLICT $b with $BASE (plus the branches before it):"
    git diff --name-only --diff-filter=U | sed 's/^/  /'
    git merge --abort 2>/dev/null || true
    echo "EXIT=4"
    exit 4
  fi
done

if [ -n "${ENV_TEMPLATE:-}" ]; then
  set -a
  # shellcheck source=/dev/null
  source <(sed -e "${ENV_SED:-}" "$ENV_TEMPLATE")
  set +a
fi
eval "$SETUP_CMD" >/dev/null 2>&1
if [ -n "${PRE_CHECK_CMD:-}" ]; then eval "$PRE_CHECK_CMD"; fi
if [ -n "${COMPOSE_FILE:-}" ]; then
  trap teardown EXIT
  compose down -v >/dev/null 2>&1 || true
  compose up -d --wait >/dev/null 2>&1
fi

set +e
eval "$CHECK_CMD" >"$LOG" 2>&1
RC=$?
if [ $RC -eq 0 ] && [ -n "${POST_CHECK_CMD:-}" ]; then
  { echo "--- POST_CHECK_CMD"; eval "$POST_CHECK_CMD"; } >>"$LOG" 2>&1
  RC=$?
fi
set -e

sed 's/\x1b\[[0-9;]*m//g' "$LOG" | grep -E "$SUMMARY_REGEX" | head -40 || true
printf '%s\n' "${HEADS[@]}"
echo "TREE=$(git rev-parse 'HEAD^{tree}')"
echo "EXIT=$RC"
exit $RC
