#!/usr/bin/env bash
# CIV-5399: an issue a team account opens on the public Atlas repo is filed again in Atlas-Internal, and the public one is
# closed with the new link. (A transfer isn't possible with a fine-grained token; Ryan picked copy-then-close.)
# Usage: move-team-issue.sh <issue number>. GH_TOKEN reads, comments on and closes the public issue; INTERNAL_TOKEN files
# the copy in Atlas-Internal.
set -euo pipefail
SOURCE="${SOURCE_REPO:-Transit-Atlas/Atlas}"
TARGET="${TARGET_REPO:-Transit-Atlas/Atlas-Internal}"
# Team accounts: people and machine users who file team issues. Visitors' reports stay public.
TEAM_ACCOUNTS="ryanphanna github-actions[bot]"
issue="${1:?issue number}"
if [ -z "${INTERNAL_TOKEN:-}" ]; then
  echo "::warning::ATLAS_INTERNAL_ISSUES_TOKEN isn't set, so issue #$issue stays here."
  exit 0
fi
author=$(gh issue view "$issue" -R "$SOURCE" --json author -q .author.login)
if ! printf '%s\n' $TEAM_ACCOUNTS | grep -qxF "$author"; then
  echo "Issue #$issue was opened by $author, not a team account: it stays public."
  exit 0
fi
title=$(gh issue view "$issue" -R "$SOURCE" --json title -q .title)
body_file=$(mktemp)
gh issue view "$issue" -R "$SOURCE" --json body -q .body > "$body_file"
printf '\n\n---\nFiled by %s on the public Atlas repo as #%s and moved here automatically (CIV-5399).\n' "$author" "$issue" >> "$body_file"
url=$(GH_TOKEN="$INTERNAL_TOKEN" gh issue create -R "$TARGET" --title "$title" --body-file "$body_file")
rm -f "$body_file"
gh issue comment "$issue" -R "$SOURCE" --body "Moved to Atlas-Internal: $url. Team issues are kept there (CIV-5399)."
# CIV-5820: close it as a duplicate of the copy, not "completed" (nothing was fixed). This repo's token can't always see the
# private copy, so a refused cross-repo duplicate falls back to "not planned"; the comment above carries the link.
if ! gh issue close "$issue" -R "$SOURCE" --duplicate-of "$url"; then
  gh issue close "$issue" -R "$SOURCE" --reason "not planned"
fi
echo "Moved #$issue (opened by $author) to $url"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "Moved #$issue (opened by $author) to $url" >> "$GITHUB_STEP_SUMMARY"; fi
