#!/usr/bin/env bash
# CIV-7067: saves the files of the dry runs a cloud job asked for (run-heavy.sh --cloud --dry-run <run id>) under tmp/dry-run/<run id>/.
# It runs in its own step, the only one given a token (this repo's, reading only); the job itself runs with none.
#
#   scripts/ops/cloud-job-dry-run.sh <tag-message file>
#
# dry-run=<run id> brings base/ and change/ (every agency's JSON; one rebuild alone comes as change/), compare/ (summary.md,
# diffs.json) and report-base/ and report-change/. dry-run=<run id>@days adds the day files, in days-base/ and days-change/.
set -euo pipefail
message="${1:?tag message file}" repo="${GITHUB_REPOSITORY:-Transit-Atlas/Atlas}"
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in dry-run=*) ;; *) continue ;; esac
  asked="${line#dry-run=}"
  [[ "$asked" =~ ^([0-9]+)(@days)?$ ]] || { echo "::error::Not a dry run (<run id> or <run id>@days): $asked"; exit 2; }
  id="${BASH_REMATCH[1]}" days="${BASH_REMATCH[2]}" got=""
  names=$(gh api --paginate "repos/$repo/actions/runs/$id/artifacts?per_page=100" -q '.artifacts[] | select(.expired | not) | .name')
  while IFS= read -r name; do
    side="${name##*-"$id"}"; side="${side#-}"; side="${side:-change}"
    case "$name" in
      rebuild-all-agency-json-*) to="$side" got=1 ;;
      rebuild-report-dry-run-*) to="report-$side" ;;
      dryrun-compare-*) to=compare ;;
      rebuild-day-files-*) [ -n "$days" ] || continue; to="days-$side" ;;
      *) continue ;;
    esac
    gh run download "$id" -R "$repo" -n "$name" -D "tmp/dry-run/$id/$to" < /dev/null
    echo "tmp/dry-run/$id/$to is $name ($(find "tmp/dry-run/$id/$to" -type f | wc -l | tr -d ' ') files)"
  done <<< "$names"
  # A run still going, or one whose files are gone (kept 2 days), must never look like a run with nothing in it.
  [ -n "$got" ] || { echo "::error::Dry run $id has no agency files to read: it is still running, made none, or they are gone (kept 2 days)"; exit 1; }
done < "$message"
