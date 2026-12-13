#!/usr/bin/env bash
# CIV-5150: run a heavy step and write its peak memory to the run summary, so a step nearing its limit shows before it
# fails (refresh run 48874704251 ran the PMTiles build out of Node's default 4 GB heap with no warning).
#   scripts/ci/peak-memory.sh "<step label>" <command...>
# Exits with the command's own exit code; the summary line is written either way.
set -u
label=$1; shift
out=$(mktemp)
if /usr/bin/time -v true >/dev/null 2>&1; then
  /usr/bin/time -v -o "$out" "$@"
  code=$?
else
  # No GNU time here (macOS): run the step as is; the summary says the peak is unknown.
  "$@"
  code=$?
fi
kb=$(awk -F': ' '/Maximum resident set size/ {print $2}' "$out")
limit_mb=$(printf '%s' "${NODE_OPTIONS:-}" | sed -nE 's/.*--max-old-space-size=([0-9]+).*/\1/p')
peak=${kb:+$(( kb / 1024 )) MB}
line="$label: peak memory ${peak:-unknown} (largest process)${limit_mb:+, Node heap limit $limit_mb MB}; exit $code"
echo "$line"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "- $line" >> "$GITHUB_STEP_SUMMARY"
rm -f "$out"
exit $code
