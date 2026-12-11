# shellcheck shell=bash
# The merge checks and the bisect, shared by merge-ready.sh (on the Mac) and merge-check-cloud.sh (in GitHub Actions,
# CIV-4856), so both run the one MANAGER.md §5 list the same way. Sourced, never run.
#
# The caller sets, before calling merge_batch:
#   B[]           what to merge, in order (local branch names on the Mac, commit SHAs in the cloud); C[] their CIV-IDs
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
# A merge that stopped on conflicts only in generated files: take main's copy, rebuild from the merged inputs, finish.
settle_generated() {
  local conflicts gen f
  conflicts="$(git diff --name-only --diff-filter=U)"
  [ -n "$conflicts" ] || return 1
  gen="$(generated_files)"
  for f in $conflicts; do printf '%s\n' "$gen" | grep -qxF "$f" || return 1; done
  echo "Conflict only in generated files ($(echo $conflicts)): rebuilding them from the merged inputs." >&2
  git checkout --ours -- $conflicts && git add -- $conflicts || return 1
  scripts/ops/regenerate-generated.sh >/dev/null || return 1
  git add -- $(generated_files) && git commit --quiet --no-edit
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
build() {
  git switch --quiet --detach "$before" || { echo "Could not detach HEAD to check the merge. main is unchanged." >&2; return 2; }
  detached=1
  local done_=() i
  for i in "$@"; do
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
    SHA[$i]="$(git rev-parse --short=7 HEAD)"
    done_+=("$i")
  done
  return 0
}

# check_head: every check on HEAD's changes since main's starting point. Returns 1 at the first failure (named in FAILED).
FAILED=""
run() { echo; echo "-- $*"; "$@" || { FAILED="$*"; return 1; }; }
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
  fi
  if group_on build && [ "${VERCEL_BUILD:-0}" = 1 ]; then run "$heavy" npm run check:vercel || return 1; fi
  group_on tests || return 0
  if printf '%s\n' ${changed[@]+"${changed[@]}"} | grep -q '^src/'; then
    run "$checks" vitest run src/components/ui/__tests__ src/content/__tests__ || return 1
  fi
  # Repo-wide guard tests (CIV-4361; CIV-4856 after repoFunctionTwins slipped through): they read files as text, so
  # `vitest related` never finds them. Every batch runs them all: test files named as guards (…Guard, rulesBoundary,
  # …Parity, …Copies, …Twins) and any test that walks the repo itself (git ls-files, a directory walk, an only-shrinks
  # baseline), such as repoFunctionTwins, frequencyDisplay, atlasCoverage and sharedValueCopies.
  while IFS= read -r f; do guards+=("$f"); done < <({
    git ls-files | grep -E '(^|/)[^/]*([Gg]uards?|rulesBoundary|[Pp]arity|Copies|Twins)[^/]*\.test\.tsx?$'
    git grep -l -e 'git ls-files' -e 'expectOnlyShrinks' -e 'withFileTypes' -- '*.test.ts' '*.test.tsx'
    # A hand-rolled directory walk (readdirSync with isDirectory() or recursive: true), such as urlSchema's: batch 14
    # failed on it for CIV-4911 while 4911 alone passed, and the bisect blamed four innocent branches (CIV-4915).
    git grep -l --all-match -e 'readdirSync' -e 'isDirectory()' -- '*.test.ts' '*.test.tsx'
    git grep -l --all-match -e 'readdirSync' -e 'recursive: true' -- '*.test.ts' '*.test.tsx'
  } | sort -u)
  if [ ${#guards[@]} -gt 0 ]; then run "$checks" vitest run "${guards[@]}" || return 1; fi
  for f in ${changed[@]+"${changed[@]}"}; do
    case "$f" in *.ts|*.tsx|*.js|*.mjs|*.cjs|*.jsx) code+=("$f") ;; esac
  done
  if [ ${#code[@]} -eq 0 ]; then echo; echo "-- no code files changed: no related tests to run"; return 0; fi
  echo; echo "-- vitest related (${#code[@]} files)"
  out="$(mktemp "${TMPDIR:-/tmp}/merge-ready.XXXXXX")"
  "$checks" vitest related "${code[@]}" --run 2>&1 | tee "$out"
  rc=${PIPESTATUS[0]}
  # A run that found no test files only means none cover these files (run-checks.sh words it "found no test files").
  if [ "$rc" != 0 ] && grep -qiE "found no test files|no test files found" "$out" && ! grep -qE "^ *Test Files " "$out"; then
    echo "No tests cover the merged code files: nothing related to run."; rc=0
  fi
  rm -f "$out"
  [ "$rc" = 0 ] || { FAILED="the related tests"; return 1; }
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
  local rc lo hi mid why
  todo=(); for i in ${MERGE_ONLY:-${!B[@]}}; do todo+=("$i"); done
  bad=() WHY=()
  while :; do
    build_and_check "${todo[@]}"; rc=$?
    [ "$rc" = 4 ] && return 4
    [ "$rc" = 2 ] && return 2
    [ "$rc" = 0 ] && break
    why="$FAILED"
    if [ ${#todo[@]} -eq 1 ]; then
      bad+=("${todo[0]}"); WHY[${todo[0]}]="$why"; todo=()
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
      if [ "$rc" = 0 ]; then back_to_main; lo=$((mid + 1)); else hi=$mid; why="$FAILED"; fi
    done
    echo "== ${B[${todo[$lo]}]} (${C[${todo[$lo]}]}) breaks the batch: leaving it out and checking the rest."
    bad+=("${todo[$lo]}"); WHY[${todo[$lo]}]="$why"
    todo=("${todo[@]:0:$lo}" "${todo[@]:$((lo + 1))}")
    [ ${#todo[@]} -gt 0 ] || break
  done
  return 0
}
