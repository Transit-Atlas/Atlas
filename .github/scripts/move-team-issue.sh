#!/usr/bin/env bash
# CIV-5399: transfer an issue on the public Atlas repo to Atlas-Internal when a team account opened it.
# Usage: move-team-issue.sh <issue number>. Needs GH_TOKEN with Issues read and write on both repos.
set -euo pipefail
SOURCE="${SOURCE_REPO:-Transit-Atlas/Atlas}"
TARGET="${TARGET_REPO:-Transit-Atlas/Atlas-Internal}"
# Team accounts: people and machine users who file team issues. Visitors' reports stay public.
TEAM_ACCOUNTS="ryanphanna github-actions[bot]"
issue="${1:?issue number}"
if [ -z "${GH_TOKEN:-}" ]; then
  echo "::warning::ATLAS_ISSUE_TRANSFER_TOKEN isn't set, so issue #$issue stays here."
  exit 0
fi
author=$(gh issue view "$issue" -R "$SOURCE" --json author -q .author.login)
if ! printf '%s\n' $TEAM_ACCOUNTS | grep -qxF "$author"; then
  echo "Issue #$issue was opened by $author, not a team account: it stays public."
  exit 0
fi
url=$(gh issue transfer "$issue" "$TARGET" -R "$SOURCE")
gh issue comment "$url" --body "Moved automatically from the public Atlas repo (#$issue): team issues are kept in Atlas-Internal (CIV-5399)."
echo "Moved #$issue (opened by $author) to $url"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "Moved #$issue (opened by $author) to $url" >> "$GITHUB_STEP_SUMMARY"; fi
