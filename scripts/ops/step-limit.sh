#!/usr/bin/env bash
# CIV-6344: one step of the post-merge setup (regenerate-generated.sh, shrink-baselines.sh) under a time limit, named
# first, so a hang fails in minutes and says which script it was. Their output goes to /dev/null, so a hang there once
# left the cloud log silent for an hour. The limit applies only on the cloud (GITHUB_ACTIONS); the Mac has no `timeout`
# and runs the step as before. A step that hits it is written to $HANG_MARK for hang-retry.sh.
#
#   scripts/ops/step-limit.sh [--quiet] <command>...     (STEP_LIMIT_SECONDS, default 180; --quiet drops the command's own output)
quiet=0; [ "${1:-}" = --quiet ] && { quiet=1; shift; }
run() { if [ "$quiet" = 1 ]; then "$@" >/dev/null 2>&1; else "$@"; fi; }
if [ -z "${GITHUB_ACTIONS:-}" ] || ! command -v timeout >/dev/null 2>&1; then run "$@"; exit; fi
echo "step: $*" >&2
t0=$SECONDS
run timeout -k 10 "${STEP_LIMIT_SECONDS:-180}" "$@"; rc=$?
if [ "$rc" = 124 ] || { [ "$rc" = 137 ] && [ $((SECONDS - t0)) -ge "${STEP_LIMIT_SECONDS:-180}" ]; }; then
  echo "::error::'$*' passed ${STEP_LIMIT_SECONDS:-180}s; stopped." >&2
  [ -n "${HANG_MARK:-}" ] && echo "'$*' passed ${STEP_LIMIT_SECONDS:-180}s" >> "$HANG_MARK"
fi
exit "$rc"
