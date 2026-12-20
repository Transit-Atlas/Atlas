#!/usr/bin/env bash
# CIV-6344: run a cloud check with a time limit, and once more if it hangs. Twice on 2026-12-16 one merge-check group
# sat silent for 40-60 minutes after its merges while the others finished in 1-4, and nobody was told.
#
#   scripts/ops/hang-retry.sh <part> <minutes> <result-file> -- <command>...
#
# A hang is the command passing <minutes>, or a step inside it hitting its own limit (step-limit.sh writes the step to
# $HANG_MARK). After the first hang the checkout is put back as the run found it and the command runs once more; after
# a second, <result-file> gets "stop <part> hung twice: <what>" (the merge check then stops instead of looking for a
# culprit branch) and the run fails. Any other exit code is passed through.
set -uo pipefail
[ $# -ge 5 ] && [ "$4" = -- ] || { echo "usage: hang-retry.sh <part> <minutes> <result-file> -- <command>..." >&2; exit 2; }
part="$1" minutes="$2" result="$3"; shift 4
# The Mac (tests, local runs) has no `timeout`: the command runs as before, once.
command -v timeout >/dev/null 2>&1 || exec "$@"
start="$(git rev-parse HEAD)"
# HANG_RETRY_SECONDS: tests only, a limit in seconds.
limit="${HANG_RETRY_SECONDS:-$((minutes * 60))}"

attempt() {
  export HANG_MARK; HANG_MARK="$(mktemp)"
  local t0=$SECONDS
  timeout -k 30 "$limit" "$@"; rc=$?
  hung=""
  # 137 is a timeout only when the KILL that follows it was needed; earlier it is an out-of-memory kill, a real failure.
  if [ "$rc" = 124 ] || { [ "$rc" = 137 ] && [ $((SECONDS - t0)) -ge "$limit" ]; }; then hung="the whole check passed ${minutes} min"
  elif [ -s "$HANG_MARK" ]; then hung="$(head -1 "$HANG_MARK")"; fi
  rm -f "$HANG_MARK"
}

attempt "$@"
[ -n "$hung" ] || exit "$rc"
echo "::warning::$part hung ($hung); running it again once."
git merge --abort 2>/dev/null; git rebase --abort 2>/dev/null
git checkout --quiet --force --detach "$start" && git clean -fdq -e node_modules -e _atlas-internal -e public/data
attempt "$@"
[ -n "$hung" ] || exit "$rc"
echo "stop $part hung twice: $hung" > "$result"
echo "::error::$part hung twice: $hung"
exit 1
