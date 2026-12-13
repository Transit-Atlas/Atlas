#!/usr/bin/env bash
# CIV-4856: writes this run's check/ tag message (base= and merge= lines) to the file named, for merge-check-cloud.sh.
# Run inside merge-check-tag.yml (GH_TOKEN, GITHUB_REPOSITORY and GITHUB_REF_NAME set).
set -euo pipefail
out="${1:?output file}"
tag_object="$(gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$GITHUB_REF_NAME" -q 'select(.object.type == "tag") | .object.sha')"
[ -n "$tag_object" ] || { echo "::error::$GITHUB_REF_NAME is not an annotated tag; merge-ready.sh --cloud makes one."; exit 1; }
gh api "repos/$GITHUB_REPOSITORY/git/tags/$tag_object" -q .message > "$out"
cat "$out"
