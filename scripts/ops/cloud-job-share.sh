#!/usr/bin/env bash
# CIV-7613: packs the release files a cloud job had to read from R2 (cloud-job-data.ts keeps them), so later jobs can use them.
# Only files of a release's MCP and agencies folders are there, or public agencies' timetables (CIV-7761): all are on the public
# address already.
#
#   scripts/ops/cloud-job-share.sh <folder of kept files> <archive to write>
#
# Says share=1 to the workflow when there are enough to be worth keeping; a job that read a few files leaves nothing.
set -euo pipefail
kept="${1:?folder}" archive="${2:?archive}" least="${CLOUD_JOB_SHARE_FROM:-200}"
count=0
[ ! -f "$kept/index.jsonl" ] || count=$(wc -l < "$kept/index.jsonl" | tr -d ' ')
[ "$count" -ge "$least" ] || { echo "$count release files read from R2: too few to keep"; exit 0; }
# Its own name, so several jobs' lists sit side by side once unpacked.
list="$kept/index-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}.jsonl"
cp "$kept/index.jsonl" "$list"
# CIV-7818: a dry run also passes on the earlier files it was given, so its copy is a whole one.
[ ! -f "$kept/carried.jsonl" ] || cat "$kept/carried.jsonl" >> "$list"
files=$(mktemp)
(cd "$kept" && find . -type f ! -name '*.part' ! -name index.jsonl ! -name carried.jsonl | sed 's|^\./||') > "$files"
tar --zstd -cf "$archive" -C "$kept" -T "$files"
echo "kept $count release files for later jobs ($(du -h "$archive" | cut -f1))"
[ -z "${GITHUB_OUTPUT:-}" ] || echo "share=1" >> "$GITHUB_OUTPUT"
