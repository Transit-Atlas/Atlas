#!/usr/bin/env bash
# CIV-4915: the tracked files a script builds from other tracked files, rebuilt in one step. Branches that each touched
# the inputs used to clash over these outputs (three merge stalls on 2026-12-09); merges now rebuild them instead
# (merge-batch-lib.sh, so merge-ready and the cloud merge checks both do). Only generators that read tracked files
# alone are here: no network, no R2, no clock.
#   regenerate-generated.sh           rebuild them all; prints the files that changed
#   regenerate-generated.sh --list    print the generated paths (one per line, git pathspecs)
#   regenerate-generated.sh --check   rebuild, then exit 1 naming any file that differed (it leaves the rebuilt copy)
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 2

# path (git pathspec) | command that rebuilds it
GENERATED=(
  "docs/data/AGENCY_EXCEPTIONS.md|npx tsx scripts/audit/build-agency-exceptions.ts"
  "scripts/audit/agency-exceptions-baseline.json|"
  "shared/data/mode-overrides.json|npx tsx scripts/build-agency-index.ts"
  "shared/data/agency-short-names.json|"
  "shared/data/agency-shows.json|"
  "shared/data/agency-timezones.json|"
  "public/sitemap.xml|npx tsx scripts/build-sitemap.ts"
)

paths() { local e; for e in "${GENERATED[@]}"; do echo "${e%%|*}"; done; }
if [ "${1:-}" = --list ]; then paths; exit 0; fi

specs=(); while IFS= read -r p; do specs+=("$p"); done < <(paths)
before="$(git diff --name-only -- "${specs[@]}")"
for e in "${GENERATED[@]}"; do
  cmd="${e#*|}"
  [ -n "$cmd" ] || continue
  scripts/ops/step-limit.sh --quiet $cmd || { echo "regenerate-generated: '$cmd' failed" >&2; exit 2; }
done
changed="$(git diff --name-only -- "${specs[@]}" | grep -vxF -f <(printf '%s\n' "$before") || true)"
[ -n "$changed" ] && echo "$changed"
if [ "${1:-}" = --check ] && [ -n "$changed" ]; then
  echo "regenerate-generated: these generated files were stale; commit the rebuilt copies: $(echo $changed)" >&2
  exit 1
fi
exit 0
