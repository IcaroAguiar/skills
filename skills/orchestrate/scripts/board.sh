#!/usr/bin/env bash
# Move an issue on the GitHub Project and record its thread.
# Usage: board.sh <issue-number> <todo|doing|review|done> [thread text]
# Adds the issue to the Project when it is missing. Field and option ids are looked up by name.
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=/dev/null
source "$D/config.env"
[ -n "${GH_PROJECT:-}" ] || { echo "board.sh: GH_PROJECT is empty in config.env" >&2; exit 2; }
[ $# -ge 2 ] || { echo "usage: $0 <issue> <todo|doing|review|done> [thread]" >&2; exit 2; }
ISSUE=$1 KEY=$2 THREAD=${3:-}
case $KEY in
  todo) OPTION=$STATUS_TODO ;; doing) OPTION=$STATUS_DOING ;;
  review) OPTION=$STATUS_REVIEW ;; done) OPTION=$STATUS_DONE ;;
  *) echo "board.sh: unknown status '$KEY'" >&2; exit 2 ;;
esac
cd "$REPO"

PROJECT_ID=$(gh project view "$GH_PROJECT" --owner "$GH_OWNER" --format json -q .id)
FIELDS=$(gh project field-list "$GH_PROJECT" --owner "$GH_OWNER" --format json)
read -r STATUS_ID OPTION_ID THREAD_ID < <(python3 -c '
import json, sys
fields = json.loads(sys.argv[1])["fields"]
by = {f["name"]: f for f in fields}
status = by[sys.argv[2]]
option = next(o["id"] for o in status["options"] if o["name"] == sys.argv[3])
thread = by[sys.argv[4]]["id"] if sys.argv[4] in by else "-"
print(status["id"], option, thread)
' "$FIELDS" "$STATUS_FIELD" "$OPTION" "${THREAD_FIELD:-}")

find_item() {
  gh project item-list "$GH_PROJECT" --owner "$GH_OWNER" --format json --limit 1000 | python3 -c '
import json, sys
n = int(sys.argv[1])
print(next((i["id"] for i in json.load(sys.stdin)["items"] if i.get("content", {}).get("number") == n), ""))
' "$ISSUE"
}
ITEM=$(find_item)
if [ -z "$ITEM" ]; then
  URL=$(gh issue view "$ISSUE" --json url -q .url)
  ITEM=$(gh project item-add "$GH_PROJECT" --owner "$GH_OWNER" --url "$URL" --format json -q .id)
fi
# A freshly added item can take a few seconds to accept edits.
for attempt in 1 2 3; do
  if gh project item-edit --id "$ITEM" --project-id "$PROJECT_ID" --field-id "$STATUS_ID" \
       --single-select-option-id "$OPTION_ID" >/dev/null 2>&1; then break; fi
  [ $attempt -eq 3 ] && { echo "board.sh: could not set status on #$ISSUE" >&2; exit 1; }
  sleep 5
done
if [ -n "$THREAD" ] && [ "$THREAD_ID" != "-" ]; then
  gh project item-edit --id "$ITEM" --project-id "$PROJECT_ID" --field-id "$THREAD_ID" --text "$THREAD" >/dev/null
fi
echo "#$ISSUE -> $OPTION${THREAD:+ ($THREAD)}"
