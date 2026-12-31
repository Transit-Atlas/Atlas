# shellcheck shell=bash
# The merge checks and the bisect, shared by merge-ready.sh (on the Mac) and merge-check-cloud.sh (in GitHub Actions,
# CIV-4856), so both run the one MANAGER.md §5 list the same way. Sourced, never run.
#
# The caller sets, before calling merge_batch:
#   B[]           what to merge, in order (local branch names on the Mac, commit SHAs in the cloud); C[] their CIV-IDs
#   NAMES[]       (optional) the branch names, when B[] holds commits (the cloud)
#   REF[]         (optional) the commit to merge for B[i] instead of B[i] itself (--cloud: the tip the cloud checked)
#   before        the commit the merges go on (main's starting point)
#   heavy checks  the command prefixes: run-heavy.sh / run-checks.sh on the Mac; "env" / "npx" in the cloud
#   msg_of i      prints the merge message for B[i]
#   back_to_main  leaves the detached HEAD (sets detached=0)
#   after_build   (optional) runs after each build, before its checks (the cloud reinstalls when the lockfile changed)
#   VERCEL_BUILD=1 (optional) also builds with .vercelignore applied (npm run check:vercel); the cloud sets it
#   MERGE_ONLY    (optional) the indexes of B to merge, space-separated (default: all); the cloud's per-branch jobs
#                 and its final check use it, so results keep each branch's place in the batch
#   CHECK_GROUPS  (optional) only these groups, space-separated: types static tests build (default: all); the cloud
#                 runs each group as its own parallel job, and bisects only on the groups that failed
# merge_batch leaves todo[] (indexes that pass together, HEAD holding their merges) and bad[] (indexes left out), and
# returns 0, or 2 / 4 when the run must stop (could not detach, merge conflict or refused merge commit; back on main).
# SHA[i] is each passing merge's short SHA; WHY[i] names the check a left-out branch failed.

# CIV-5567: gh_poll and gh_poll_delay, the paced and rate-limit-aware GitHub polls (beside this file in every caller).
# shellcheck source=gh-wait.sh
. "$(dirname "${BASH_SOURCE[0]}")/gh-wait.sh"

# CIV-6419: every merge made through here (merge-ready, the as-merge check, the cloud merge runner) merges CHANGELOG.md's
# [Unreleased] with the list driver, never git's union driver.
bash "$(dirname "${BASH_SOURCE[0]}")/changelog-merge-setup.sh" 2>/dev/null || echo "changelog-merge-setup.sh failed: CHANGELOG.md merges as plain text" >&2

# private_refusal <commit>: CIV-7131. This repo is public, so nothing from Atlas-Editorial or Atlas-Internal may go up, copies
# included. Names such files in what a push of <commit> would send and returns 1; a check that can't run refuses too. The one
# checker, shared with the cloud jobs and critics (CIV-7128), lives beside the worktrees; PRIVATE_FILES_CHECK names another.
private_refusal() {
  local check="${PRIVATE_FILES_CHECK:-}" found
  if [ -z "$check" ]; then
    case "$(git remote get-url origin 2>/dev/null)" in *Transit-Atlas/Atlas|*Transit-Atlas/Atlas.git) ;; *) return 0 ;; esac
    check="$(cd "$(git rev-parse --git-common-dir)/../.." && pwd)/Atlas-worktrees/_tools/private-files.py"
  fi
  found="$(python3 -I "$check" commit "$1" 2>&1)" && return 0
  echo "Private files can't go into the public Atlas repo: $(tr '\n' ' ' <<<"${found:-the check itself failed}")"
  return 1
}

# cloud_run_tag <tag> <message> <commit>: pushes an annotated check/ tag at <commit>, waits silently for
# merge-check-tag.yml (the one cloud run of the list below, CIV-4856) and downloads its result file. Shared by
# merge-ready.sh --cloud and worker-merge-check.sh (CIV-5075), so a worker's check is the merge's check. Sets CLOUD_URL
# and CLOUD_RESULT (a file the caller removes), and CLOUD_JOB_FAILED=1 when there is no result because a job failed. Returns 0, 2 (tag not made or pushed) or 5 (no result in time).
# MERGE_CLOUD_WAIT_MIN caps the wait (120); MERGE_CLOUD_POLL_SEC fixes the poll (else gh_poll_delay: 30 s, then 120 s). The tag deletes itself on GitHub.
# CIV-6282: a run for the same main and the same branch commits is picked up again instead of checked twice: after a lost
# result or a stopped script, or when a merge follows the branch's own check (earlier_run). A run that failed a branch is
# never picked up, so asking again checks again.
cloud_run_tag() {
  local name="$1" msg="$2" tip="$3" line run_id="" status="" waited=0 limit dir pause record said made="" earlier="" asked=0 got=0
  CLOUD_URL="" CLOUD_RESULT="" CLOUD_JOB_FAILED=0
  record="$(run_record "$msg")" said="$(git hash-object --stdin <<<"$msg")"
  if line="$(earlier_run "$record")"; then
    read -r earlier run_id status CLOUD_URL <<<"$line"
    echo "Picking up the cloud run already made for these commits ($CLOUD_URL)."
    name="$earlier" made="$(cut -d' ' -f2 "$record")"
  fi
  if [ -z "$earlier" ]; then
    # Not "no answer from the cloud": merge-ready must not go on to the Mac's checks and merge it (CIV-6928's fallback).
    private_refusal "$tip" >&2 || { echo "Nothing pushed." >&2; CLOUD_JOB_FAILED=1; return 2; }
    git tag -a "$name" -m "$msg" "$tip" || { echo "Could not make the tag $name." >&2; return 2; }
    if ! git push --quiet origin "refs/tags/$name"; then echo "Could not push the tag $name." >&2; return 2; fi
    mkdir -p "$(dirname "$record")" && echo "$name $said $(gh_now)" > "$record"
    find "$(dirname "$record")" -type f -mtime +2 -delete
    echo "Pushed $name: the checks run in GitHub Actions (merge-check-tag.yml). Waiting."
  fi
  limit=$(( ${MERGE_CLOUD_WAIT_MIN:-120} * 60 ))
  dir="$(mktemp -d "${TMPDIR:-/tmp}/merge-cloud.XXXXXX")"
  # CIV-5567: paced polls (gh_poll_delay), and a spent API limit waits for its reset instead of reading as "no run yet".
  while [ "$status" != completed ] && [ "$waited" -lt "$limit" ]; do
    pause=${MERGE_CLOUD_POLL_SEC:-$(gh_poll_delay "$waited")}
    gh_pause "$pause"; waited=$((waited + pause + 1))
    line="$(gh_poll run list --branch "$name" --event push --limit 5 --json databaseId,status,url,workflowName \
      -q '.[] | select(.workflowName == "Merge checks (cloud)") | "\(.databaseId) \(.status) \(.url)"' | head -1)"
    [ -n "$line" ] || continue
    read -r run_id status CLOUD_URL <<<"$line"
    # CIV-7357: its result is there once its checks have ended, not when the tag's clean-up job has found a runner too.
    [ "$status" = completed ] || ! gh_checks_done "$run_id" || status=completed
    # CIV-7655: all four checks passed: their own results will do, without waiting for plan and result to find a runner.
    if [ "$status" != completed ] && [ "$asked" = 0 ] && gh_groups_done "$run_id"; then
      asked=1
      if passed_result "$run_id" "$msg" "$dir"; then got=1 status=completed; fi
    fi
  done
  gh_asleep_note >&2
  if [ "$status" != completed ]; then
    echo "The cloud run did not finish within ${MERGE_CLOUD_WAIT_MIN:-120} minutes${CLOUD_URL:+ ($CLOUD_URL)}." >&2
    git push --quiet origin --delete "refs/tags/$name" 2>/dev/null
    rm -rf "$record" "$dir"
    return 5
  fi
  if [ "$got" = 0 ] && ! gh_download "$dir" result.txt "$run_id" -n merge-check-result; then
    rm -rf "$dir"
    # An earlier run that still gives no result is let go, and the checks run afresh.
    if [ -n "$earlier" ]; then rm -f "$record"; cloud_run_tag "$1" "$msg" "$tip"; return; fi
    cloud_run_failure "$run_id" >&2; return 5
  fi
  CLOUD_RESULT="$dir/result.txt"
  if ! grep -q '^pass ' "$CLOUD_RESULT" || grep -qE '^(fail|stop) ' "$CLOUD_RESULT"; then rm -f "$record"; fi
  # The merges it made carry the messages it was sent: with other messages, the caller makes them itself.
  if [ -n "$earlier" ] && [ "$made" != "$said" ]; then
    grep -v '^final ' "$CLOUD_RESULT" > "$dir/kept.txt"; mv "$dir/kept.txt" "$CLOUD_RESULT"; rm -f "$dir/merged.bundle"
  fi
}

# passed_result <run id> <tag message> <dir> (CIV-7655): 0 only when all four groups passed on one tree and the merges made
# beside them (merge-check-ready) hold that tree and pass every branch sent; <dir> then has the result.txt and
# merged.bundle the run's last job would give. Anything missing, failed, stopped or unknown returns 1, and the caller waits
# for the whole run.
passed_result() {
  local parts="$3/parts" ready="$3/parts/merge-check-ready" g tree
  gh_poll run download "$1" -p 'merge-check-group-*' -p merge-check-ready -D "$parts" >/dev/null || return 1
  [ -s "$ready/result.txt" ] || return 1
  ! grep -qvE '^(pass [0-9]+|(tree|final) [0-9a-f]{40})$' "$ready/result.txt" || return 1
  tree="$(sed -n 's/^tree //p' "$ready/result.txt")"
  [ -n "$tree" ] && [ "$(grep -c '^pass ' "$ready/result.txt")" = "$(grep -c '^merge=' <<<"$2")" ] || return 1
  for g in types static tests build; do
    [ "$(grep -v '^internal ' "$parts/merge-check-group-$g/$g.txt" 2>/dev/null)" = "ok"$'\n'"tree $tree" ] || return 1
  done
  cp "$ready/result.txt" "$3/result.txt" || return 1
  sed -n '/^internal /p' "$parts"/merge-check-group-*/*.txt | sort -u >> "$3/result.txt"
  [ ! -s "$ready/merged.bundle" ] || cp "$ready/merged.bundle" "$3/merged.bundle"
}

# run_record <tag message>: the file that remembers the run for this main and these branch commits, in this order.
run_record() {
  echo "$(git rev-parse --git-common-dir)/merge-check-runs/$(sed -nE 's/^(base|merge)=([0-9a-f]+).*/\1 \2/p' <<<"$1" | git hash-object --stdin)"
}

# earlier_run <record>: "<tag> <run id> <status> <url>" of the remembered run, or 1. Past MERGE_CLOUD_REUSE_MIN (360)
# minutes it is checked again: some tests read today's date.
earlier_run() {
  local name at line
  [ -s "$1" ] || return 1
  read -r name _ at < "$1"
  [ $(( $(gh_now) - at )) -lt $(( ${MERGE_CLOUD_REUSE_MIN:-360} * 60 )) ] || return 1
  line="$(gh_poll_again run list --branch "$name" --event push --limit 5 --json databaseId,status,url,workflowName \
    -q '.[] | select(.workflowName == "Merge checks (cloud)") | "\(.databaseId) \(.status) \(.url)"' | head -1)"
  [ -n "$line" ] && echo "$name $line"
}

# cloud_run_failure <run id>: why a finished run left no result file. Names each job that failed with the lines that say
# why (CIV-6282: a file over its line limit and an outdated test once read as "without a result"), or says there is none.
cloud_run_failure() {
  local jobs id how name log found=0
  jobs="$(gh_poll_again api "repos/{owner}/{repo}/actions/runs/$1/jobs?per_page=100" \
    -q '.jobs[] | select(.conclusion == "failure" or .conclusion == "timed_out" or .conclusion == "cancelled") | "\(.id) \(.conclusion) \(.name)"')"
  while read -r id how name; do
    [ -n "$id" ] || continue
    found=1
    [ "$how" != failure ] || CLOUD_JOB_FAILED=1
    echo "The cloud run's job \"$name\" ended as ${how/_/ } ($CLOUD_URL):"
    log="$(mktemp "${TMPDIR:-/tmp}/merge-job.XXXXXX")"
    gh_poll_again api "repos/{owner}/{repo}/actions/jobs/$id/logs" > "$log"
    # Each line of a job's log starts with its time.
    sed -E 's/^[0-9T:.-]+Z //' "$log" | failure_lines | sed 's/^/  /'
    rm -f "$log"
  done <<<"$jobs"
  [ "$found" = 1 ] || echo "The cloud run ended without a result ($CLOUD_URL)."
}

# failure_lines: from a check's output on stdin, the lines that say what failed: up to 10 that name a failed test or an
# error, then the last 12. Colours, blank lines and repeats are dropped.
failure_lines() {
  awk '
    { gsub(/\033\[[0-9;]*m/, ""); sub(/[ \t\r]+$/, "") }
    /^[ \t]*$/ { next }
    { n++; line[n] = substr($0, 1, 300) }
    END {
      for (i = 1; i <= n && named < 10; i++)
        if (line[i] ~ /(^| )FAIL |AssertionError|[A-Za-z]*Error: |error TS[0-9]+|::error|##\[error\]/ && !seen[line[i]]++) { print line[i]; named++ }
      for (i = (n > 12 ? n - 11 : 1); i <= n; i++) if (!seen[line[i]]++) print line[i]
    }'
}

# why_lines <index>: the lines that say why a branch failed, indented, on stderr.
why_lines() { [ -z "${WHY_LOG[$1]:-}" ] || printf '%s\n' "${WHY_LOG[$1]}" | sed -e '/^ *$/d' -e 's/^ */  /' >&2; }

# merge_message <branch> <CIV-ID> <summary> <validated> <tip>: the merge commit's message. Without a validated field, a
# branch whose own commits carry a "Validated:" line gets one saying so.
merge_message() {
  local v="$4" m="Merge $1 ($2${3:+: $3})"
  if [ -z "$v" ] && git log --format=%B "main..$5" | grep -qiE '^Validated:'; then
    v="n/a - merge of $1; its commits carry the validation"
  fi
  [ -n "$v" ] && m="$m

Validated: $v"
  printf '%s' "$m"
}

# merge_refusal <base> <tip> <message> (CIV-6058): asks the commit-msg hook about merging <tip> onto <base> before any
# merge is made, in a scratch index (nothing checked out or moved). Prints the hook's reason and returns 1 when it would
# refuse. A merge that clashes is not asked about: that is reported as a conflict.
merge_refusal() {
  local hook tree dir out rc
  hook="$(dirname "${BASH_SOURCE[0]}")/../../.githooks/commit-msg"
  [ -f "$hook" ] || return 0
  tree="$(git merge-tree --write-tree --no-messages "$1" "$2" 2>/dev/null)" || return 0
  dir="$(mktemp -d "${TMPDIR:-/tmp}/merge-hook.XXXXXX")" || return 0
  printf '%s' "$3" > "$dir/msg"
  out="$(export GIT_INDEX_FILE="$dir/index"; git read-tree "$tree" && sh "$hook" "$dir/msg" "$2" "$1" 2>&1)"; rc=$?
  rm -rf "$dir"
  [ "$rc" = 0 ] && return 0
  printf '%s\n' "$out"
  return 1
}

# build <index>...: merge those branches, in order, onto a detached HEAD at main's starting point. On a conflict, names
# the clash (another branch in this build that touches the same files, or main itself), goes back to main, and returns 4;
# a refused merge commit (the pipeline gate) returns 4 too.
SHA=()
# CIV-4915: generated files (scripts/ops/regenerate-generated.sh --list) are rebuilt, never merged by hand.
generated_files() {
  [ -x scripts/ops/regenerate-generated.sh ] || return 0
  local specs=() p
  while IFS= read -r p; do specs+=("$p"); done < <(scripts/ops/regenerate-generated.sh --list)
  git ls-files -- "${specs[@]}"
}
# CIV-5077: the shrink-only baselines (scripts/ops/shrink-baselines.sh --list), lowered on merge, never merged by hand.
baseline_files() {
  [ -x scripts/ops/shrink-baselines.sh ] || return 0
  scripts/ops/shrink-baselines.sh --list
}
# CIV-7741: the files whose clash the merge settles by itself: generated ones that can't show on the site or move a figure, and the
# baselines. A clash in a built site file goes back to its branch, or its settled content would reach the site with no reviewer seeing it.
SITE_FILES='^(src|public|shared|pipeline|config)/|^index\.html$'
settled_files() { { generated_files | grep -vE "$SITE_FILES"; baseline_files; } | sort -u; }
# A merge that stopped on conflicts only in those: take main's copy, rebuild the generated files
# from the merged inputs, and finish. The baselines are lowered after the last merge (shrink_into_merge); a branch that
# raised a count in a clashing baseline loses the raise here, so its check fails and names the count.
settle_generated() {
  local conflicts gen settled f
  conflicts="$(git diff --name-only --diff-filter=U)"
  [ -n "$conflicts" ] || return 1
  gen="$(generated_files)"; settled="$(settled_files)"
  for f in $conflicts; do grep -qxF "$f" <<<"$settled" || return 1; done
  echo "Conflict only in generated files or baselines ($(echo $conflicts)): taking main's copy, then rebuilding and lowering them." >&2
  git checkout --ours -- $conflicts && git add -- $conflicts || return 1
  if [ -n "$gen" ] && [ -x scripts/ops/regenerate-generated.sh ]; then
    scripts/ops/regenerate-generated.sh >/dev/null || return 1
    git add -- $gen
  fi
  git commit --quiet --no-edit
}
# After a merge: rebuild the generated files and fold any change into the merge commit.
regenerate_into_merge() {
  [ -x scripts/ops/regenerate-generated.sh ] || return 0
  local changed
  changed="$(scripts/ops/regenerate-generated.sh)" || { echo "Rebuilding the generated files failed after merging; stopping." >&2; return 1; }
  [ -n "$changed" ] || return 0
  echo "Rebuilt generated files: $(echo $changed)" >&2
  git add -- $changed && git commit --quiet --amend --no-edit
}
# CIV-7741: the files a merge changed beyond putting its two sides together, among those that can show on the site or move a figure
# (canShow and canMoveFigures in askCheck.ts). Only the rebuild can do that, so no reviewer has seen it: a build script changed after
# the review would otherwise put its new content straight into the merge. $1 main before the merge, $2 the branch.
rebuilt_unseen() {
  local plain
  # A clash leaves a tree too. Its marks are only in files the merge settles by itself, and none of those is a site file.
  plain="$(git merge-tree --write-tree "$1" "$2" 2>/dev/null | head -1)"
  [ -n "$plain" ] || { echo "(git merge-tree failed)"; return 0; }
  git diff --name-only --no-renames "$plain" HEAD | grep -E "$SITE_FILES" | grep -vE '(^|/)__tests__/|\.test\.[jt]sx?$'
  return 0
}
# CIV-5077: after the last merge of a build, lower the shrink-only baselines to what the merged code has and fold them
# into that merge commit, naming each one lowered. Checks are one-way, so a branch that removed a finding passed without
# editing its baseline; this locks the lower count in.
shrink_into_merge() {
  [ -x scripts/ops/shrink-baselines.sh ] || return 0
  local changed
  changed="$(scripts/ops/shrink-baselines.sh)" || { echo "Lowering the baselines failed after merging; stopping." >&2; return 1; }
  [ -n "$changed" ] || return 0
  echo "Lowered baselines: $(echo $changed)" >&2
  git add -- $changed && git commit --quiet --amend --no-edit
}
# seen_or_stop <index> <main before that merge>: stops the run, back on main, when the merge holds a file from rebuilt_unseen.
seen_or_stop() {
  local unseen name="${NAMES[$1]:-${B[$1]}}"
  unseen="$(rebuilt_unseen "$2" "${REF[$1]:-${B[$1]}}")"
  [ -n "$unseen" ] || return 0
  back_to_main
  STOP_WHY="rebuilding the generated files with $name merged gives a site or figure file no reviewer has seen: $(echo $unseen)"
  echo "Stopped: $STOP_WHY. main is unchanged. On the branch: merge main in, run scripts/ops/regenerate-generated.sh, commit what it changes and have that reviewed. If main's own copy is out of date, every branch stops here: rebuild it on main first." >&2
  return 1
}
build() {
  git switch --quiet --detach "$before" || { echo "Could not detach HEAD to check the merge. main is unchanged." >&2; return 2; }
  detached=1
  local done_=() i onto
  STOP_WHY=""
  for i in "$@"; do
    onto="$(git rev-parse HEAD)"
    if ! git merge --no-ff --no-edit -m "$(msg_of "$i")" "${REF[$i]:-${B[$i]}}" && ! settle_generated; then
      local conflicts; conflicts="$(git diff --name-only --diff-filter=U)"
      git merge --abort 2>/dev/null; back_to_main
      if [ -z "$conflicts" ]; then
        echo "The merge commit for ${B[$i]} was refused (see the hook message above; the pipeline gate wants a validated field). main is unchanged." >&2
        return 4
      fi
      local other="" j f
      for j in ${done_[@]+"${done_[@]}"}; do
        for f in $conflicts; do
          git diff --name-only "$before...${B[$j]}" | grep -qxF "$f" && { other="${B[$j]}"; break 2; }
        done
      done
      if [ -n "$other" ]; then
        echo "Merge conflict between ${B[$i]} and $other in: $conflicts. main is unchanged; nothing was checked. Send one back to be rebased on the other, or merge them in separate batches." >&2
      else
        echo "Merge conflict in: $conflicts. main is unchanged. Send ${B[$i]} back to be rebased on main." >&2
      fi
      return 4
    fi
    # CIV-4915 (and CIV-4424's newest-first decision logs): rebuild the generated files from the merged inputs, so the
    # merge carries current copies whichever branch last touched them.
    regenerate_into_merge || { back_to_main; return 2; }
    seen_or_stop "$i" "$onto" || return 4
    SHA[$i]="$(git rev-parse --short=7 HEAD)"
    done_+=("$i")
  done
  if [ ${#done_[@]} -gt 0 ]; then
    shrink_into_merge || { back_to_main; return 2; }
    seen_or_stop "$i" "$onto" || return 4
    SHA[${done_[${#done_[@]}-1]}]="$(git rev-parse --short=7 HEAD)"
  fi
  return 0
}

# timed_out_files <log>: the test files to run once more (CIV-7390), one a line, when every failed test in a vitest log
# ran out of time. Prints nothing and returns 1 when anything else failed, or the log doesn't name every failed test
# (run-checks.sh's short output stops at 80 lines). Reads vitest's own output and that short summary.
timed_out_files() {
  LC_ALL=C awk '
    { gsub(/\033\[[0-9;]*m/, ""); sub(/[ \t\r]+$/, "") }
    /^$/ { next }
    /Failed Suites [0-9]+|Unhandled (Error|Rejection)|^ *Errors +[0-9]+ / { other = 1 }
    /^ *Tests +[0-9]+ failed/ { for (i = 1; i < NF; i++) if ($i == "Tests") { failed += $(i + 1); break } }
    /^ *FAIL / {
      pending = 1
      if (!match($0, /[^ ]+\.(test|spec)\.[cm]?[jt]sx?/)) other = 1
      else if (!($0 in named)) { named[$0] = 1; names++; file = substr($0, RSTART, RLENGTH); if (!(file in seen)) { seen[file] = 1; files[++n] = file } }
      next
    }
    # The first line after one or more FAIL lines is the error they share.
    pending { pending = 0; if ($0 !~ /^ *(TestTimeout)?Error: (Test|Hook) timed out in [0-9]+ms/) other = 1 }
    END {
      if (other || pending || !failed || names != failed) exit 1
      for (i = 1; i <= n; i++) print files[i]
    }' "$1"
}

# rerun_timeouts <runner> <log> (CIV-7390): after a failed vitest run whose every failure is a timeout (a busy machine),
# runs those files once more and says so. Returns 0 only when that run passes, and leaves its output in <log>. Any other
# failure returns 1 with nothing run.
rerun_timeouts() {
  local files=() f rc
  while IFS= read -r f; do files+=("$f"); done < <(timed_out_files "$2")
  [ ${#files[@]} -gt 0 ] || return 1
  echo; echo "== Every failed test ran out of time: running ${#files[@]} file(s) once more: ${files[*]}"
  "$1" vitest run "${files[@]}" 2>&1 | tee "$2"
  rc=${PIPESTATUS[0]}
  if [ "$rc" = 0 ]; then echo "== They passed the second time: going on."; else echo "== They failed again."; fi
  [ "$rc" = 0 ]
}

# failed_blocks <log> (CIV-7623): vitest's own output as one line per failure, "<file> [<file>...]<TAB><error>", sorted. The
# error is every line from FAIL to the stack trace, so two runs' failures can be compared. Returns 1 when something other
# than a test failed, or the log doesn't show every failed test.
failed_blocks() {
  local out
  out="$(LC_ALL=C awk '
    function done() { if (files != "") print files "\t" text; files = text = "" }
    { gsub(/\033\[[0-9;]*m/, ""); sub(/[ \t\r]+$/, "") }
    /Failed Suites [0-9]+|Unhandled (Error|Rejection)|^ *Errors +[0-9]+ / { other = 1 }
    /^ *Tests +[0-9]+ failed/ { for (i = 1; i < NF; i++) if ($i == "Tests") { failed += $(i + 1); break } }
    /^ *FAIL / {
      if (!heading) done()
      heading = 1; names++
      if (!match($0, /[^ ]+\.(test|spec)\.[cm]?[jt]sx?/)) other = 1
      else files = files (files == "" ? "" : " ") substr($0, RSTART, RLENGTH)
      text = text $0 "\037"; next
    }
    { heading = 0 }
    /^ *❯ / || /^⎯/ { done(); next }
    files != "" && NF { text = text $0 "\037" }
    END { done(); if (other || !failed || names != failed) exit 1 }' "$1")" || return 1
  printf '%s\n' "$out" | LC_ALL=C sort
}

# internal_fault <runner> <log> (CIV-7623): one badly written line in Atlas-Internal turned back five good branches. After
# a failed vitest run in the cloud, returns 0 when no failure is the batch's: every failed test reads Atlas-Internal
# (scripts/ci/internal-repo-tests.txt, main's copy), the batch doesn't change that test, and main without the batch fails
# it with the same error. INTERNAL_FAULTS then says what is wrong there. Only the cloud's checkout is switched to look.
INTERNAL_FAULTS=""
internal_fault() {
  [ "${CHECK_INTERNAL_FAULTS:-0}" = 1 ] || return 1
  local mine theirs f head log rc files=()
  mine="$(failed_blocks "$2")" || return 1
  while IFS= read -r f; do files+=("$f"); done < <(printf '%s\n' "$mine" | cut -f1 | tr ' ' '\n' | LC_ALL=C sort -u)
  for f in "${files[@]}"; do
    git show "$before:scripts/ci/internal-repo-tests.txt" 2>/dev/null | grep -qxF "$f" || return 1
    git diff --quiet "$before" HEAD -- "$f" || return 1
  done
  echo; echo "== Only tests that read Atlas-Internal failed: running them on main without these branches: ${files[*]}"
  head="$(git rev-parse HEAD)"
  git switch --quiet --detach "$before" || return 1
  log="$(mktemp "${TMPDIR:-/tmp}/merge-internal.XXXXXX")"
  "$1" vitest run "${files[@]}" 2>&1 | tee "$log"
  theirs="$(failed_blocks "$log")"; rc=$?
  rm -f "$log"
  # The cloud's checkout is thrown away after the run, so nothing of anyone's is lost by --discard-changes.
  git switch --quiet --detach --discard-changes "$head" || { echo "Could not go back to the merged files." >&2; exit 2; }
  if [ "$rc" != 0 ] || [ "$mine" != "$theirs" ]; then echo "== Main doesn't fail the same way: this is the batch's own."; return 1; fi
  echo "== Main fails the same way without them: the fault is in Atlas-Internal, not in these branches. Going on."
  while IFS= read -r f; do
    # What the test found (its "+" lines, else its error), on one line.
    f="$(printf '%s\n' "${f#*$'\t'}" | tr '\037' '\n' | awk '
      /^ *FAIL / { sub(/^ *FAIL +/, ""); name = name (name == "" ? "" : "; ") $0; next }
      /^\+ / && !/^\+ (Received|[][{}]+,?)$/ { sub(/^\+ +/, ""); got = got " " $0; next }
      err == "" { err = $0 }
      END { print name ":" (got == "" ? " " err : got) }' | cut -c1-600)"
    printf '%s\n' "$INTERNAL_FAULTS" | grep -qxF -- "$f" || INTERNAL_FAULTS+="$f"$'\n'
  done <<< "$mine"
}
# internal_lines: the faults found, one "internal <what>" each, for the result file.
internal_lines() { [ -z "$INTERNAL_FAULTS" ] || printf '%s' "$INTERNAL_FAULTS" | sed 's/^/internal /'; }

# check_head: every check on HEAD's changes since main's starting point. Returns 1 at the first failure (named in FAILED).
# FAILED_LOG then holds the lines that say why (failure_lines).
FAILED="" FAILED_LOG=""
run() {
  local log rc
  echo; echo "-- $*"
  log="$(mktemp "${TMPDIR:-/tmp}/merge-check-log.XXXXXX")"
  "$@" 2>&1 | tee "$log"
  rc=${PIPESTATUS[0]}
  if [ "$rc" != 0 ] && [ "$2" = vitest ] && rerun_timeouts "$1" "$log"; then rc=0; fi
  if [ "$rc" != 0 ] && [ "$2" = vitest ] && internal_fault "$1" "$log"; then rc=0; fi
  [ "$rc" = 0 ] || { FAILED="$*"; FAILED_LOG="$(failure_lines < "$log")"; }
  rm -f "$log"
  [ "$rc" = 0 ]
}
group_on() { [[ " ${CHECK_GROUPS:-types static tests build} " == *" $1 "* ]]; }
check_head() {
  local changed=() code=() guards=() f out rc
  while IFS= read -r f; do [ -n "$f" ] && [ -e "$f" ] && changed+=("$f"); done < <(git diff --name-only "$before" HEAD)
  if group_on types; then
    run "$heavy" npm run -s typecheck || return 1
    run "$heavy" npm run typecheck:workers || return 1
  fi
  if group_on static; then
    run "$heavy" npm run check:unused || return 1
    run "$heavy" npm run check:agency-index || return 1
    run "$heavy" npm run check:agency-exceptions || return 1
    run "$heavy" npm run check:generated || return 1
    run "$heavy" npm run check:line-counts || return 1
    run "$heavy" node scripts/audit/check-duplicates.mjs || return 1
    run "$heavy" npm run -s check:lint || return 1
    # CIV-5073: the MCP's pinned answers (CI and the daily deploy run it too); main went red 5 times when merges skipped it.
    run "$heavy" npm run -s check:mcp-gate || return 1
  fi
  if group_on build && [ "${VERCEL_BUILD:-0}" = 1 ]; then run "$heavy" npm run check:vercel || return 1; fi
  group_on tests || return 0
  if printf '%s\n' ${changed[@]+"${changed[@]}"} | grep -q '^src/'; then
    run "$checks" vitest run src/components/ui/__tests__ src/content/__tests__ || return 1
  fi
  # Repo-wide guard tests: they read files as text, so `vitest related` never finds them. Every batch runs the declared
  # set in scripts/ops/guard-tests.txt (CIV-5074; scripts/ops/guardTests.test.ts fails when a guard is missing from it).
  # It replaced a name regex plus directory-walk sniffing that missed cloudOnlyReaders and urlSchema (CIV-4361, 4856, 4915).
  # ATLAS_SKIP_GUARD_SET tells run-checks.sh not to add its own guard pass to these runs: this one covers them.
  export ATLAS_SKIP_GUARD_SET=1
  while IFS= read -r f; do [ -e "$f" ] && guards+=("$f"); done < <([ -f scripts/ops/guard-tests.txt ] && sed -e 's/#.*//' -e 's/[[:space:]]*$//' -e '/^$/d' scripts/ops/guard-tests.txt)
  if [ ${#guards[@]} -gt 0 ]; then run "$checks" vitest run "${guards[@]}" || return 1; fi
  for f in ${changed[@]+"${changed[@]}"}; do
    case "$f" in *.ts|*.tsx|*.js|*.mjs|*.cjs|*.jsx|*.mts) code+=("$f") ;; esac
  done
  data_tests; rc=$?
  [ "$rc" = 3 ] && return 0 # every test ran and passed: the related ones were among them.
  [ "$rc" = 0 ] || return 1
  if [ ${#code[@]} -eq 0 ]; then echo; echo "-- no code files changed: no related tests to run"; return 0; fi
  echo; echo "-- vitest related (${#code[@]} files)"
  out="$(mktemp "${TMPDIR:-/tmp}/merge-ready.XXXXXX")"
  "$checks" vitest related "${code[@]}" --run 2>&1 | tee "$out"
  rc=${PIPESTATUS[0]}
  # A run that found no test files only means none cover these files (run-checks.sh words it "found no test files").
  if [ "$rc" != 0 ] && grep -qiE "found no test files|no test files found" "$out" && ! grep -qE "^ *Test Files " "$out"; then
    echo "No tests cover the merged code files: nothing related to run."; rc=0
  fi
  if [ "$rc" != 0 ] && rerun_timeouts "$checks" "$out"; then rc=0; fi
  if [ "$rc" != 0 ] && internal_fault "$checks" "$out"; then rc=0; fi
  [ "$rc" = 0 ] || { FAILED="the related tests"; FAILED_LOG="$(failure_lines < "$out")"; }
  rm -f "$out"
  [ "$rc" = 0 ]
}

# CIV-7198: a changed file that isn't code (deleted ones included) runs the tests that read it, found by
# scripts/ops/testsReading.mjs. When none surely reads one, every test runs. Returns 0 (passed, or nothing to
# run), 1 (failed) or 3 (every test ran and passed).
data_tests() {
  local data=() more=() untied=() f found kind path
  while IFS= read -r f; do
    case "$f" in ''|*.ts|*.tsx|*.js|*.mjs|*.cjs|*.jsx|*.mts) ;; *) data+=("$f") ;; esac
  done < <(git diff --name-only --no-renames "$before" HEAD)
  [ ${#data[@]} -gt 0 ] && [ -f scripts/ops/testsReading.mjs ] || return 0
  if ! found="$(node scripts/ops/testsReading.mjs "${data[@]}")"; then
    FAILED="node scripts/ops/testsReading.mjs" FAILED_LOG=""; return 1
  fi
  while read -r kind path; do
    case "$kind" in
      test) grep -qxF "$path" scripts/ops/guard-tests.txt 2>/dev/null || more+=("$path") ;; # the guard set already ran
      untied) untied+=("$path") ;;
    esac
  done <<< "$found"
  if [ ${#untied[@]} -gt 0 ]; then
    echo; echo "-- no test surely reads ${untied[*]}: running the full suite"
    run "$checks" vitest run || return 1
    return 3
  fi
  [ ${#more[@]} -gt 0 ] || return 0
  echo; echo "-- tests that read the changed non-code files (${#data[@]} files, ${#more[@]} tests)"
  run "$checks" vitest run "${more[@]}" || return 1
}

# build_and_check <index>...: returns 0 (all pass, HEAD holds the merges), 1 (a check failed) or 4 (conflict, on main).
build_and_check() {
  build "$@"; local rc=$?
  [ "$rc" = 0 ] || return "$rc"
  echo "Merged $(for i in "$@"; do printf '%s ' "${B[$i]}"; done)as $(git rev-parse --short=7 HEAD) (checked before main moves to it)."
  # A setup failure (install, generated data) is the run's, not the branches': stop instead of blaming them (exit 2).
  if declare -F after_build >/dev/null; then after_build || { echo "Setup failed after merging; stopping." >&2; back_to_main; return 2; }; fi
  check_head && return 0
  echo "FAILED: $FAILED." >&2
  back_to_main
  return 1
}

# merge_batch: checks the whole batch; on a failure bisects for the first branch that makes it fail, leaves that one
# out, and checks the rest again, until what is left passes (or nothing is left).
merge_batch() {
  local rc lo hi mid why why_log
  todo=(); for i in ${MERGE_ONLY:-${!B[@]}}; do todo+=("$i"); done
  bad=() WHY=() WHY_LOG=()
  while :; do
    build_and_check "${todo[@]}"; rc=$?
    [ "$rc" = 4 ] && return 4
    [ "$rc" = 2 ] && return 2
    [ "$rc" = 0 ] && break
    why="$FAILED" why_log="$FAILED_LOG"
    if [ ${#todo[@]} -eq 1 ]; then
      bad+=("${todo[0]}"); WHY[${todo[0]}]="$why"; WHY_LOG[${todo[0]}]="$why_log"; todo=()
      break
    fi
    # Bisect: the shortest leading run of the batch that fails ends with the culprit (the run before it passed).
    echo; echo "== The batch failed: bisecting for the branch that breaks it."
    lo=0 hi=$(( ${#todo[@]} - 1 ))   # todo[0..hi] fails; find the smallest k with todo[0..k] failing
    while [ "$lo" -lt "$hi" ]; do
      mid=$(( (lo + hi) / 2 ))
      build_and_check "${todo[@]:0:$((mid + 1))}"; rc=$?
      [ "$rc" = 4 ] && return 4
      [ "$rc" = 2 ] && return 2
      if [ "$rc" = 0 ]; then back_to_main; lo=$((mid + 1)); else hi=$mid; why="$FAILED" why_log="$FAILED_LOG"; fi
    done
    echo "== ${B[${todo[$lo]}]} (${C[${todo[$lo]}]}) breaks the batch: leaving it out and checking the rest."
    bad+=("${todo[$lo]}"); WHY[${todo[$lo]}]="$why"; WHY_LOG[${todo[$lo]}]="$why_log"
    todo=("${todo[@]:0:$lo}" "${todo[@]:$((lo + 1))}")
    [ ${#todo[@]} -gt 0 ] || break
  done
  return 0
}
