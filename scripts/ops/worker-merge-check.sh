#!/usr/bin/env bash
# A worker's check that its branch will pass the merge (CIV-5075): the same cloud run merge-ready.sh --cloud makes, on
# this branch alone, merged into the manager's current local main. Run once before reporting a branch as done.
#
#   scripts/ops/worker-merge-check.sh <CIV-ID> [branch]       (branch: the one checked out here)
#   ../_tools/run-checks.sh --cloud --as-merge <CIV-ID>        (the same, through the checks wrapper)
#
# 1. A trial merge of the branch's last commit into local main (git merge-tree, nothing checked out or moved). A
#    conflict outside the generated files and shrink-only baselines (which the merge rebuilds itself) stops here and
#    names the files: rebase on main first.
# 2. Otherwise it pushes one check/ tag naming main and the branch tip, and merge-check-tag.yml runs exactly what the
#    merge runs (scripts/ops/merge-batch-lib.sh check_head, the one list both share): typecheck and typecheck:workers,
#    the static checks (unused, agency index and exceptions, generated files, line counts, duplicates, lint, MCP gate),
#    the .vercelignore build, the UI guard suites when src/ changes, the guard set and the related tests.
# 3. Prints PASS, or FAIL with the check that failed, and the run's link. Exit 0 pass, 1 fail, 4 conflict, 2 or 5 setup.
# It checks commits only: anything uncommitted is not in the run, so it refuses to start with uncommitted changes.
# It never pushes a branch or moves main; the tag deletes itself on GitHub and here.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
civ="${1:?usage: worker-merge-check.sh <CIV-ID> [branch]}"
root="$(git rev-parse --show-toplevel)" && cd "$root" || exit 2
branch="${2:-$(git symbolic-ref --quiet --short HEAD)}"
[ -n "$branch" ] && [ "$branch" != main ] || { echo "Run it on a work branch (not main or a detached HEAD), or name one." >&2; exit 2; }
if [ -z "${2:-}" ] && [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Uncommitted changes: commit them first (the check runs on commits only)." >&2; exit 2
fi
# shellcheck source=merge-batch-lib.sh
. "$here/merge-batch-lib.sh"

before="$(git rev-parse main)" tip="$(git rev-parse "$branch")" || exit 2
if git merge-base --is-ancestor "$tip" "$before"; then echo "$branch is already in main: nothing to check." >&2; exit 2; fi

# Step 1: the trial merge.
out="$(git merge-tree --write-tree --name-only --no-messages "$before" "$tip")"; rc=$?
if [ "$rc" != 0 ]; then
  [ "$rc" = 1 ] || { echo "git merge-tree failed (exit $rc)." >&2; exit 2; }
  settled="$( { generated_files; baseline_files; } 2>/dev/null | sort -u)"
  real="$(printf '%s\n' "$out" | tail -n +2 | sed '/^$/d' | sort -u | comm -23 - <(printf '%s\n' "$settled"))"
  if [ -n "$real" ]; then
    echo "CONFLICT with main ($(git rev-parse --short "$before")) in:"; printf '  %s\n' $real
    echo "Rebase $branch on main (or merge main into it) and run this again."
    exit 4
  fi
fi

# Step 1b (CIV-6058): what the merge's commit-msg hook would refuse (an MCP pin changed with no reason, by commit), which
# the cloud's checking merges skip.
if ! why="$(merge_refusal "$before" "$tip" "$(merge_message "$branch" "$civ" "" "" "$tip")")"; then
  echo "FAIL: the merge of $branch into main $(git rev-parse --short "$before") would be refused:"; printf '%s\n' "$why"
  exit 1
fi

# Step 2: the cloud run. The tag needs only main and the branch tip in its history; the cloud makes the real merge.
commit="$(git commit-tree "$before^{tree}" -p "$before" -p "$tip" -m "As-merge check of $branch ($civ)")" || exit 2
name="check/$(printf '%s' "$civ" | tr 'A-Z' 'a-z')-asmerge-$(git rev-parse --short=7 "$tip")-$(date +%s)"
trap 'git tag -d "$name" >/dev/null 2>&1' EXIT
cloud_run_tag "$name" "base=$before"$'\n'"merge=$tip $branch $civ" "$commit" || exit $?

# Step 3: the result (merge-check-cloud.sh: "pass 0", "fail 0 <check>", "stop <reason>", "tree <sha>").
verdict="" why=""
while read -r kind a rest; do
  case "$kind" in
    pass) verdict="PASS: $branch ($(git rev-parse --short "$tip")) passes every merge check on main $(git rev-parse --short "$before")" ;;
    fail) verdict="FAIL: $branch fails $rest when merged into main $(git rev-parse --short "$before")" ;;
    stop) verdict="STOPPED: $a $rest" ;;
    log) why="$why  $rest"$'\n' ;;
    internal) echo "FIX IN ATLAS-INTERNAL (no branch caused it, none was turned back for it): $a $rest" >&2 ;; # CIV-7623
  esac
done < "$CLOUD_RESULT"
rm -rf "$(dirname "$CLOUD_RESULT")"
echo "${verdict:-STOPPED: the run gave no verdict} ($CLOUD_URL)"
printf '%s' "$why"
case "$verdict" in PASS:*) exit 0 ;; FAIL:*) exit 1 ;; *) exit 5 ;; esac
