#!/usr/bin/env bash
# Wake signal for the orchestrator. Run it in the background and register the wait with the harness.
# Usage:
#   vigia.sh pr <branch>...           exits when any branch has an open PR   -> "PR <branch> <number>"
#   vigia.sh head <branch> <sha>      exits when the remote branch moves off <sha> -> "HEAD <branch> <new-sha>"
# Exits 0 on the event, 3 on timeout (VIGIA_MINUTES, default 115). Polls every VIGIA_SECONDS (default 60).
set -uo pipefail
D=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=/dev/null
source "$D/config.env"
cd "$REPO" || exit 2
MODE=${1:-}; shift || true
TRIES=$(( ${VIGIA_MINUTES:-115} * 60 / ${VIGIA_SECONDS:-60} ))
for _ in $(seq 1 "$TRIES"); do
  case $MODE in
    pr)
      for b in "$@"; do
        n=$(gh pr list --head "$b" --state open --json number -q '.[0].number // empty' 2>/dev/null)
        [ -n "$n" ] && { echo "PR $b $n"; exit 0; }
      done ;;
    head)
      b=$1 old=$2
      new=$(git ls-remote origin "refs/heads/$b" 2>/dev/null | cut -f1)
      [ -n "$new" ] && [ "$new" != "$old" ] && { echo "HEAD $b $new"; exit 0; } ;;
    *) echo "usage: $0 pr <branch>... | head <branch> <sha>" >&2; exit 2 ;;
  esac
  sleep "${VIGIA_SECONDS:-60}"
done
echo "timeout"
exit 3
