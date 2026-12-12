#!/usr/bin/env bash
# CIV-5176: a bot pull request step (peter-evans/create-pull-request) rebuilds its automation branch on current main and
# pushes it over the old tip. When main has changed a workflow file since that old tip, GitHub refuses the push ("refusing
# to allow a GitHub App to create or update workflow ... without workflows permission"): refresh run 48890373949 lost both
# of its pull requests that way after CIV-5150 edited two workflows. A deleted branch is created fresh, which GitHub allows,
# so this deletes the branch first when its .github folder differs from main's and no open pull request still needs it.
# A branch with an open pull request is kept (it may hold the only copy of a week's feed versions, CIV-4641); the step's
# own artifact fallback keeps that run's files if the push is refused.
# Usage: clear-stale-automation-branch.sh <branch>   (needs GH_TOKEN with contents: write and pull-requests: read)
set -euo pipefail
branch="$1"
if ! git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then
  echo "$branch: not on origin; the pull request step creates it."
  exit 0
fi
git fetch --quiet origin main "$branch"
if git diff --quiet "origin/$branch" origin/main -- .github; then
  echo "$branch: its workflow files match main's; nothing to clear."
  exit 0
fi
open=$(gh pr list --head "$branch" --state open --json number --jq length)
if [ "$open" != "0" ]; then
  echo "::warning::$branch has an open pull request and older workflow files than main; it is kept, so this run's push may be refused (its files are saved as an artifact)."
  exit 0
fi
git push --quiet origin --delete "$branch"
echo "$branch: deleted (older workflow files than main, no open pull request); the pull request step creates it fresh."
