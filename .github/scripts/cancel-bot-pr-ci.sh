#!/usr/bin/env bash
# CIV-3271: a pull request opened with GITHUB_TOKEN gets a pull_request CI run that waits for
# approval and never starts. When auto-merge deletes the branch, GitHub marks that run failed with
# 0 jobs and emails a failure. The dispatched CI run is the real check (CIV-1029), so clear the
# stub here, before the merge.
# CIV-6044: GitHub lists the stub as completed / action_required, not as unfinished, so it can't be
# cancelled; it is deleted instead, and only when GitHub's own bot started it and it has no jobs. A
# stub still listed as unfinished is cancelled, as before.
# The stub can take a while to show in the runs list (on #1980 three tries over 30 s missed it),
# so this looks for up to about 3 minutes and logs what each look returned.
# Usage: cancel-bot-pr-ci.sh <branch>   (needs GH_TOKEN with actions: write)
set -uo pipefail
branch="$1"
runs="repos/${GITHUB_REPOSITORY}/actions/runs"
for attempt in $(seq 1 18); do
  listed="$(gh api "repos/${GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?branch=${branch}&event=pull_request&per_page=10" \
    --jq '.workflow_runs[] | "\(.id) \(.status) \(.conclusion // "none") \(.actor.login)"' 2>&1)" || echo "::warning::listing runs failed: $listed"
  stubs="$(printf '%s\n' "$listed" | awk '$1 ~ /^[0-9]+$/ && ($2 != "completed" || ($3 == "action_required" && $4 == "github-actions[bot]")) {print $1, $2}')"
  if [ -n "$stubs" ]; then
    while read -r id status; do
      if [ "$status" != completed ]; then
        gh run cancel "$id" && echo "Cancelled pull_request CI run $id on $branch" || echo "::warning::could not cancel run $id"
      elif [ "$(gh api "$runs/$id/jobs" --jq .total_count)" != 0 ]; then
        echo "::warning::run $id waits for approval but has jobs; left alone"
      else
        gh api -X DELETE "$runs/$id" && echo "Deleted the empty pull_request CI run $id on $branch" || echo "::warning::could not delete run $id"
      fi
    done <<< "$stubs"
    exit 0
  fi
  echo "look $attempt: no waiting pull_request CI run on $branch yet (${listed:-none listed})" | head -c 400; echo
  sleep "${STUB_LOOK_SECONDS:-10}"
done
echo "::warning::no waiting pull_request CI run found on $branch; GitHub may still email a failure for it"
