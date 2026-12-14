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
# CIV-5544: past PEAK_WARN_PERCENT (75) of the heap limit, a warning on the run page, so growth shows weeks before a
# failure (TTC peaked at 6.8 of 8 GB on 2026-12-14). The largest process's resident memory against the Node heap limit.
warn_pct=${PEAK_WARN_PERCENT:-75}
if [ -n "$kb" ] && [ -n "$limit_mb" ] && [ $(( kb / 1024 * 100 )) -gt $(( limit_mb * warn_pct )) ]; then
  echo "::warning::$label peaked at $(( kb / 1024 )) MB, over ${warn_pct}% of its $limit_mb MB heap limit: trim or raise it before it fails (CIV-5544)."
fi
rm -f "$out"
exit $code
