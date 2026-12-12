#!/usr/bin/env bash
# CIV-4914 (#2336): a bot agency-pages PR is built on the commit that built the data (refresh-feeds runs for hours while
# main moves), so the files that follow from agency-pages.json (atlas-coverage.json, the slug lists, vercel.json's
# redirects) were counted by that commit's rules; merged onto a main with newer rules (CIV-4790), the coverage file
# disagreed with agency-pages.json and main's suite failed. This takes the PR branch, which create-pull-request put on
# current main, in a temporary worktree, rewrites those files with main's code (build-agency-page-summaries --derived-only: no network,
# agency-pages.json untouched) and pushes a commit if anything changed. Run it before CI is dispatched on the branch.
# Usage: rederive-agency-files.sh <branch>   (needs push access through the checkout's credentials)
set -euo pipefail
branch="$1"
root="$(pwd)"
dir="${RUNNER_TEMP:-/tmp}/rederive-agency-files"
git fetch --quiet origin "$branch"
# A separate worktree, so the run's own checkout (which later steps read) stays as it is.
rm -rf "$dir"; git worktree prune
git worktree add --quiet --detach "$dir" "origin/$branch"
trap 'cd "$root"; git worktree remove --force "$dir" || true' EXIT
cd "$dir"
# The branch is current main: reuse the installed packages unless its lock file differs.
if cmp -s package-lock.json "$root/package-lock.json" && [ -d "$root/node_modules" ]; then
  ln -s "$root/node_modules" node_modules
else
  npm ci --no-audit --no-fund
fi
npx tsx scripts/build/build-agency-page-summaries.ts --derived-only
paths=(shared/data/agency-page-slugs.json shared/data/agency-page-renames.json shared/data/atlas-coverage.json shared/data/area-page-slugs.json shared/data/former-slugs.json vercel.json)
existing=()
for p in "${paths[@]}"; do [ -e "$p" ] && existing+=("$p"); done
if git diff --quiet -- "${existing[@]}"; then
  echo "The derived files already match main's rules."
  exit 0
fi
git diff --stat -- "${existing[@]}"
git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
  commit --quiet -m "Rederive the agency page files with main's code (CIV-4914)" -- "${existing[@]}"
git push --quiet origin "HEAD:refs/heads/$branch"
echo "Pushed the rederived files to $branch."
