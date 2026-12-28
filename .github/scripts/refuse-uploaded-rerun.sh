#!/usr/bin/env bash
# CIV-7610: "Re-run" on a data run builds a new release and sends every file to Cloudflare again. When an earlier try of this run got
# as far as the upload, stop and name what finishes it instead. A try that failed before the upload sent nothing: rerun it freely.
# Env: GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT.
set -euo pipefail
for ((attempt = 1; attempt < GITHUB_RUN_ATTEMPT; attempt++)); do
  uploaded="$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/attempts/$attempt/jobs?per_page=100" \
    --jq '[.jobs[].steps[]? | select((.name == "Upload the release (not public yet)" or .name == "Upload the PMTiles release (not public yet)") and .conclusion != null and .conclusion != "skipped")] | length')"
  if [ "$uploaded" != "0" ]; then
    echo "::error::Try $attempt of this run already uploaded its release, in full or in part. A rerun would send every file again. Publish that one with publish-built-release.yml (add upload_run_id=$GITHUB_RUN_ID if its upload broke off)."
    exit 1
  fi
done
echo "No earlier try of this run reached the upload."
