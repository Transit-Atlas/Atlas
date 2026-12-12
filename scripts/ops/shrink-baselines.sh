#!/usr/bin/env bash
# CIV-5077: the shrink-only baselines, lowered to today's counts in one step. Their checks are one-way (a count above
# the baseline fails, one below passes), and merges run this (merge-batch-lib.sh) and fold the lowered files into the
# merge, so a branch that removes a finding never edits a baseline and parallel branches stop conflicting over them.
# Each shrinker only lowers counts or drops gone entries: it never raises one or adds one.
#   shrink-baselines.sh          lower them all; prints the files that changed
#   shrink-baselines.sh --list   print the baseline paths (one per line)
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 2

# path | command that lowers it
BASELINES=(
  "scripts/lint-baseline.json|node scripts/audit/check-lint.mjs --shrink"
  "scripts/duplicates-baseline.json|node scripts/audit/check-duplicates.mjs --shrink"
  "scripts/line-counts-baseline.json|node scripts/audit/check-line-counts.mjs --update"
  "shared/rules/__tests__/rulesBoundaryAllowlist.ts|npx tsx scripts/audit/shrink-rules-boundary.ts"
)

paths() { local e; for e in "${BASELINES[@]}"; do echo "${e%%|*}"; done; }
if [ "${1:-}" = --list ]; then paths; exit 0; fi

specs=(); while IFS= read -r p; do specs+=("$p"); done < <(paths)
before="$(git diff --name-only -- "${specs[@]}")"
for e in "${BASELINES[@]}"; do
  cmd="${e#*|}"
  # check-line-counts --update exits 1 when a file is still over; it has still written the lowered counts. A real raise
  # is the merge checks' to report, so only a shrinker that wrote nothing it should have is an error here.
  nice -n 15 $cmd >/dev/null 2>&1 || [ "${e%%|*}" = scripts/line-counts-baseline.json ] || { echo "shrink-baselines: '$cmd' failed" >&2; exit 2; }
done
changed="$(git diff --name-only -- "${specs[@]}" | grep -vxF -f <(printf '%s\n' "$before") || true)"
[ -n "$changed" ] && echo "$changed"
exit 0
