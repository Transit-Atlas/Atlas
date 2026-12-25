#!/usr/bin/env bash
# CIV-7191: which of the three build lines a dry run waits in (dryrun-tag.yml's plan step), printed as slot=<1 to 3>.
# The line used to follow from the run's number, so a run could wait hours behind one line while another stood empty.
# Now it takes the line with the fewest unfinished builds. With several equally short, the run's number decides, so two
# runs planned in the same minute (neither sees the other's builds yet) still get different lines.
# If GitHub can't be asked, the number alone decides, as before: a line choice must never stop a dry run.
set -uo pipefail
own=$(( GITHUB_RUN_NUMBER % 3 + 1 ))
runs="repos/${GITHUB_REPOSITORY:-Transit-Atlas/Atlas}/actions"

unfinished() { # prints the line of every unfinished build of the other runs, one per line
  local list id number names
  list=$(gh api "$runs/workflows/dryrun-tag.yml/runs?per_page=50" -q '.workflow_runs[] | select(.status != "completed") | "\(.id) \(.run_number)"') || return 1
  while read -r id number; do
    [ -n "$id" ] && [ "$id" != "${GITHUB_RUN_ID:-}" ] || continue
    names=$(gh api "$runs/runs/$id/jobs?per_page=50" -q '.jobs[] | select(.status != "completed") | .name' < /dev/null) || return 1
    # A run from a branch older than this has no line in its job names: its line is the one its number gives.
    printf '%s\n' "$names" | sed -nE -e 's/^build line ([1-3]) .*/\1/p' -e "s/^build \((change|base)\).*/$(( number % 3 + 1 ))/p"
  done <<< "$list"
}

if ! taken=$(unfinished); then
  echo "::warning::Could not read which build lines are busy, so this run's number picks its line." >&2
  echo "slot=$own"
  exit 0
fi
best="" least=""
for step in 0 1 2; do
  line=$(( (own - 1 + step) % 3 + 1 ))
  count=$(printf '%s\n' "$taken" | grep -cx "$line" || true)
  if [ -z "$least" ] || [ "$count" -lt "$least" ]; then best=$line least=$count; fi
done
echo "slot=$best"
