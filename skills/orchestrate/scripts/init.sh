#!/usr/bin/env bash
# Create (or refresh the scripts of) an orchestration folder outside the repository.
# Usage: init.sh <folder>
# Never overwrites config.env or notas.md; always refreshes the scripts from the skill.
set -euo pipefail
SKILL_SCRIPTS=$(cd "$(dirname "$0")" && pwd)
[ $# -eq 1 ] || { echo "usage: $0 <folder>" >&2; exit 2; }
O=$1
mkdir -p "$O/briefs"
for s in ci-local.sh board.sh vigia.sh; do
  install -m 0755 "$SKILL_SCRIPTS/$s" "$O/$s"
done
[ -f "$O/config.env" ] || cp "$SKILL_SCRIPTS/config.env.example" "$O/config.env"
if [ ! -f "$O/notas.md" ]; then
  cat >"$O/notas.md" <<'EOF'
# Orchestration notes

Re-read this file after every context compaction or restart. Append one line per event, newest last.

## Standing rules and authorizations
- (what the user authorized, verbatim, with the date)

## Threads and ports
| Task | Issue | Thread | Branch | Model | Compose / ports |
|---|---|---|---|---|---|

## Repeated errors → checks
| Rule | Seen in | Enforced by |
|---|---|---|

## Decisions
Append-only. A wrong row is superseded by a new row that names it.
| When | Phase | Decision | Why | Evidence | Result |
|---|---|---|---|---|---|

## Log
EOF
fi
echo "orchestration folder ready: $O"
echo "next: fill $O/config.env"
