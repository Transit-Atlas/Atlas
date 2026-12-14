#!/usr/bin/env bash
# CIV-5372 (#1681): before a create-pull-request step, put every changed tracked file outside that step's add-paths back to
# HEAD. create-pull-request stashes the whole working tree, moves to the latest main and pops; refreshed files another pull
# request already carried to main (config/agencies after the refresh PR merged) then conflict, and the step fails.
# Untracked files are left alone. Usage: keep-only-paths.sh <path> [<path> ...]
set -euo pipefail
[ "$#" -gt 0 ] || { echo "keep-only-paths.sh: name at least one path to keep" >&2; exit 2; }
keep=$(printf '%s\n' "$@")
changed=$( { git diff --name-only HEAD; git diff --name-only --cached HEAD; } | sort -u)
drop=$(printf '%s\n' "$changed" | grep -vxF -e "$keep" | grep -v '^$' || true)
if [ -n "$drop" ]; then
  printf '%s\n' "$drop" | xargs git restore --source=HEAD --staged --worktree --
  echo "Put back to HEAD (not this pull request's files): $(printf '%s\n' "$drop" | wc -l | tr -d ' ') files"
fi
git status --short
