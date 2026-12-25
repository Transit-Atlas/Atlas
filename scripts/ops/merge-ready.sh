#!/usr/bin/env bash
# Merge finished branches into local main, the manager's way, in one command (CIV-3950, CIV-3948 d; batches CIV-4423).
#
#   scripts/ops/merge-ready.sh <branch> <CIV-ID> [--summary "what it does"] [--area "path/ other/path"]
#                            [--validated "TTC, Rennes"] [--carries CIV-x,CIV-y] [--yes] [--check-only] [--cloud]
#   scripts/ops/merge-ready.sh --batch <file> [--carries CIV-x,CIV-y] [--yes] [--check-only] [--cloud]
#
# A batch file has one branch per line: branch|CIV-ID|summary|area|validated (the last three may be empty; blank lines
# and lines starting with # are skipped). Run it from the main checkout (on main, nothing uncommitted). In order:
#   1. Shows `git diff --stat main...<branch>` for each branch.
#   2. Flags what needs a second look (MANAGER.md §5, CIV-3783): files a branch deletes, files it puts back to an
#      older version from main's history (a stale-file revert), and, with an area, files outside those paths.
#      Any flag stops here with the list; rerun with --yes once you've read them.
#      It also names the base and every other CIV item in the branch's commits (CIV-7099, carried-items.sh): one whose own
#      commits are on it stops the run until --carries names it, and --yes doesn't skip that; one only mentioned is listed. In a batch too, where the other item's branch can be left out. Exit 11.
#      Then, for a branch that changes something visible, it wants a complete check record for each of its Linear items
#      (CIV-6029, scripts/ops/ask-check-gate.ts): every one of Ryan's quotes met, every step done, and every difference
#      accepted in his own words or on an open Linear item. --yes doesn't skip this. A branch that changes nothing
#      visible passes when each of its commits that changes a site file says "Visible: no - <why>" (CIV-6826: the line
#      speaks for its own commit only, and one "Visible: yes" overrules them) and its words, tags and styles bear that out.
#      A branch that builds one part of an umbrella item says so in a commit, "Part of: CIV-6368" (CIV-6388): the umbrella
#      is then context and only the part's own items are checked. Exit 10.
#   3. Merges each branch in order with --no-ff ("Merge <branch> (<CIV-ID>: <summary>)"). The commit-msg hook's pipeline
#      gate wants a "Validated:" line: the validated field gives it; without it, a branch whose own commits carry one gets
#      "Validated: n/a - merge of <branch>; its commits carry the validation". A conflict stops before any check and
#      names the two branches (or main) that clash.
#   4. Runs the MANAGER.md §5 merge checks once on the whole batch: the UI guard suites when it touches src/, the
#      guard tests listed in scripts/ops/guard-tests.txt (CIV-5074),
#      and the tests related to its files, through run-checks.sh / run-heavy.sh (vitest runs with CI=true there, so a
#      missing snapshot fails). Merges and checks run on a detached HEAD: main moves only once all pass (CIV-4404), with
#      a compare-and-swap. If a batch fails, it bisects for the first branch that makes it fail, leaves that one out,
#      and checks the rest again; main gets every branch that passes, and the failing ones are named (exit 5).
#      The list and the bisect are scripts/ops/merge-batch-lib.sh, shared with the cloud run.
#      --cloud (CIV-4856): the same checks, the .vercelignore build and the bisect run in GitHub Actions instead of on the
#      Mac. It tries the merges here with git merge-tree (a clash stops before anything is pushed), pushes a check/<name>
#      tag at a commit that only carries the branch tips (no branch, nothing Vercel builds), and waits without output for
#      merge-check-tag.yml. CIV-5842: the cloud also makes main's merges (same messages and identity, the repo's hooks,
#      the generated files and baselines rebuilt) and sends them back; they are taken only when they are one merge per
#      passing branch, in order, holding the files the cloud checked (exit 8 if not). So no merge, hook or rebuild runs
#      on the Mac before main moves, and nothing here waits in the check queues. The tag deletes itself;
#      MERGE_CLOUD_WAIT_MIN caps the wait (120).
#      CIV-6928: when the cloud gives no result (the tag can't go up, the run doesn't finish in time or is cancelled, its
#      result is lost), the same checks run here instead, the .vercelignore build included. Not when the cloud did say
#      something (a job of it failed, a "stop" line) nor when the batch changes package-lock.json (the checks here would
#      use the old versions): those stop as before. MERGE_CLOUD_FALLBACK=0 stops instead of using the Mac,
#      and so does a Mac held to one heavy job (1 in /tmp/atlas-heavy.slots, written in the last 2 hours as fair-queue.zsh
#      reads it: quiet hours), unless MERGE_CLOUD_FALLBACK=1.
#   CIV-6361: before merging and again after main moves, node_modules here must hold package-lock.json's versions
#      (scripts/ops/check-installed.mjs). When it doesn't (a merge changed the lockfile, or it was missed before), it runs
#      npm ci here through run-heavy.sh and checks again; still wrong, it stops before merging (exit 9), or after main
#      moved says so and ends with exit 9. Ten packages were left a Dependabot batch behind for three days without it.
#   5. Deletes each merged branch and the worktree holding it. Only a locked worktree is a chat home (CIV-7190): it stays
#      and moves to a fresh branch from main. In any other, git-ignored files that setup and the tools don't make again
#      are saved first to _keep/handoff/worktree-files/ (CIV-6880's tool files went without a word). A worktree with
#      uncommitted work, a process in it, another worktree's link into it or a real .env file stays, and is named.
#   6. Brings the review bundle (worktree `bundle`) up to main.
#   7. Prints each merge SHA and the Linear line to post: Ready to Ship only for an item whose check is complete with
#      nothing still open; otherwise what is still open. The script only reads Linear.
# It never pushes main or any branch (--cloud pushes only its own check/ tag). --check-only stops after step 2.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() { sed -n '2,/^set -uo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 2; }

branch="" civ="" summary="" area="" validated="" yes=0 check_only=0 batch_file="" cloud=0 carries=""
while [ $# -gt 0 ]; do
  case "$1" in
    --summary) summary="${2:-}"; shift 2 ;;
    --area) area="${2:-}"; shift 2 ;;
    --validated) validated="${2:-}"; shift 2 ;;
    --batch) batch_file="${2:-}"; shift 2 ;;
    --carries) carries="${2:-}"; shift 2 ;;
    --yes) yes=1; shift ;;
    --check-only) check_only=1; shift ;;
    --cloud) cloud=1; shift ;;
    -h|--help) usage ;;
    -*) echo "Unknown option: $1" >&2; usage ;;
    *) if [ -z "$branch" ]; then branch="$1"; elif [ -z "$civ" ]; then civ="$1"; else echo "Too many arguments: $1" >&2; usage; fi; shift ;;
  esac
done

# Every run is a list of branches (a single branch is a batch of one).
B=() C=() S=() A=() V=()
if [ -n "$batch_file" ]; then
  [ -z "$branch" ] || { echo "Give either --batch or a branch, not both." >&2; exit 2; }
  [ -r "$batch_file" ] || { echo "Cannot read batch file: $batch_file" >&2; exit 2; }
  while IFS='|' read -r b c s a v || [ -n "${b:-}" ]; do
    b="$(echo "${b:-}" | xargs)"
    [ -n "$b" ] && [ "${b#\#}" = "$b" ] || continue
    B+=("$b"); C+=("$(echo "${c:-}" | xargs)"); S+=("${s:-}"); A+=("${a:-}"); V+=("${v:-}")
  done < "$batch_file"
  [ ${#B[@]} -gt 0 ] || { echo "The batch file lists no branches." >&2; exit 2; }
else
  [ -n "$branch" ] && [ -n "$civ" ] || usage
  B=("$branch"); C=("$civ"); S=("$summary"); A=("$area"); V=("$validated")
fi
n=${#B[@]}
for i in "${!B[@]}"; do
  [[ "${C[$i]}" =~ ^CIV-[0-9]+$ ]] || { echo "Each branch needs a Linear ID like CIV-1234; ${B[$i]} has: ${C[$i]}" >&2; exit 2; }
  for j in "${!B[@]}"; do
    [ "$j" -lt "$i" ] && [ "${B[$j]}" = "${B[$i]}" ] && { echo "${B[$i]} is listed twice." >&2; exit 2; }
  done
done

# One run at a time, --check-only included: a second run while one is merging or testing could undo the wrong merge.
# A lock left by a run that died is cleared (merge-lock.sh). A second run refuses, never waits.
MERGE_LOCK="${MERGE_READY_LOCK:-/tmp/atlas-merge-ready.lock}"
. "$here/merge-lock.sh"
if ! take_merge_lock "$MERGE_LOCK"; then
  echo "merge-ready.sh is already running for $(cat "$MERGE_LOCK/what" 2>/dev/null || echo 'another branch') (pid $(cat "$MERGE_LOCK/pid" 2>/dev/null || echo '?')). Wait for it to finish, then rerun." >&2
  exit 6
fi
what=""; for i in "${!B[@]}"; do what+="${what:+, }${B[$i]} (${C[$i]})"; done
echo "$what$([ "$check_only" = 1 ] && echo ', --check-only')" > "$MERGE_LOCK/what"
# CIV-4404: merges are checked on a detached HEAD; a run stopped part-way goes back to main, which never moved.
detached=0 cloud_tag="" REF=() cloud_wait=""
# CIV-5842: each step's start (seconds in and clock time), printed in the report, so a slow batch names the step that
# held it (b73's 2.5 hours turned out to be the Mac asleep, which a clock jump between two steps shows).
STEP_NAMES=() STEP_AT=() STEP_CLOCK=()
step() { STEP_NAMES+=("$1"); STEP_AT+=("$SECONDS"); STEP_CLOCK+=("$(date +%H:%M:%S)"); }
step_times() {
  local i out="" end n=${#STEP_NAMES[@]}
  for ((i = 0; i < n; i++)); do
    if ((i + 1 < n)); then end=${STEP_AT[$((i + 1))]}; else end=$SECONDS; fi
    out+="${out:+, }${STEP_NAMES[$i]} $((end - STEP_AT[i]))s (${STEP_CLOCK[$i]})"
  done
  echo "Steps: $out."
}
RUN_START=$(date +%s)
SLEEP_MARK=$("$(dirname "${BASH_SOURCE[0]}")/mac-slept.sh" --mark)
step "gates"
cleanup() {
  [ "$detached" = 1 ] && { git merge --abort 2>/dev/null; git switch --quiet main 2>/dev/null; }
  [ -n "$cloud_tag" ] && git tag -d "$cloud_tag" >/dev/null 2>&1
  rm -rf "$MERGE_LOCK"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

root="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Not inside a git checkout." >&2; exit 2; }
cd "$root" || exit 2
git rev-parse --verify --quiet refs/heads/main >/dev/null || { echo "No local main." >&2; exit 2; }
for b in "${B[@]}"; do
  [ "$b" != main ] || { echo "Give the branches to merge, not main." >&2; exit 2; }
  git rev-parse --verify --quiet "refs/heads/$b" >/dev/null || { echo "No local branch named $b." >&2; exit 2; }
  if [ "$(git rev-parse "$b")" = "$(git merge-base main "$b")" ]; then
    echo "$b has no commits that main lacks: nothing to merge." >&2; exit 2
  fi
done

# shellcheck source=merge-batch-lib.sh
. "$here/merge-batch-lib.sh"
msg_of() { merge_message "${B[$1]}" "${C[$1]}" "${S[$1]}" "${V[$1]}" "${REF[$1]:-${B[$1]}}"; }

# CIV-6928: the git-ignored files in a worktree that nothing makes again (a chat's own notes and scripts, usually in tmp/),
# one path a line. Left out: the node_modules and .env.local links, the agency data .githooks/agency-data writes, and what
# builds, dry runs, the dev server and the MCP gate leave behind.
leftovers() {
  git -C "$1" ls-files --others --ignored --exclude-standard -- . ':(exclude)node_modules' ':(exclude,glob)**/node_modules/**' |
    while IFS= read -r f; do
      case "$f" in
        public/data/index.json|public/data/catalog-*.json|dist/*|.prerender/*|tmp/vite-deps/*|tmp/mcp-gate/*|.DS_Store|*/.DS_Store) ;;
        tmp/process-preview/*|tmp/mac-mcp/*|tmp/agency-pages-cache/*|workers/atlas-mcp/test-data/*) ;;
        *.tsbuildinfo|.vercel/*|workers/*/.wrangler/*) ;;
        .env.local) [ -L "$1/$f" ] || echo "$f" ;;
        *) echo "$f" ;;
      esac
    done
}
worktree_of() { git worktree list --porcelain | awk -v b="refs/heads/$1" '/^worktree /{p=substr($0,10)} $0=="branch "b{print p}'; }
# CIV-7190: a chat home is a locked worktree and nothing else. Going by the chat list and by names (CIV-4362, CIV-4568) took
# every worktree it didn't know for a home, and 43 were left behind, each on a fresh branch of its own.
is_home() { git worktree list --porcelain | awk -v w="$1" '/^worktree /{p=substr($0,10)} /^locked/&&p==w{f=1} END{exit !f}'; }
# Why a worktree can't go yet, or nothing. A chat or helper still working in it counts, as does another worktree's link.
held_by() {
  local wt="$1" real cwds
  [ -z "$(git -C "$wt" status --porcelain)" ] || { echo "has uncommitted work"; return; }
  leftovers "$wt" | grep -qE '(^|/)\.env(\.|$)' && { echo "has a real .env file"; return; }
  # Removing it would take a worktree inside it too, with any commits only that one holds; git status hides one in tmp/.
  git worktree list --porcelain | awk -v w="$wt/" '/^worktree /&&index(substr($0,10),w)==1{f=1} END{exit !f}' && { echo "has another worktree inside it"; return; }
  real="$(cd "$wt" && pwd -P)"
  if command -v lsof >/dev/null; then cwds="$(lsof -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"; else cwds="$(readlink /proc/[0-9]*/cwd 2>/dev/null)"; fi
  awk -v w="$real" '$0==w||index($0,w"/")==1{f=1} END{exit !f}' <<<"$cwds" && { echo "has a process running in it"; return; }
  find "$(dirname "$wt")" -maxdepth 2 -type l -not -path "$wt/*" -exec readlink {} + 2>/dev/null |
    awk -v n="/$(basename "$wt")" '{l="/"$0"/"} index(l,n"/"){f=1} END{exit !f}' && echo "is linked into by another worktree"
}
# Saves a worktree's loose files as one archive and prints its path; fails if any can't be read, or over 500 MB (downloads).
save_loose() {
  local wt="$1" keep="${tools}/../_keep/handoff/worktree-files" out kb
  kb="$(leftovers "$wt" | (cd "$wt" && tr '\n' '\0' | xargs -0 du -k) | awk '{n+=$1} END{print n+0}')"
  [ "$kb" -le "${MERGE_LOOSE_MAX_KB:-512000}" ] || return 1
  mkdir -p "$keep" && out="$(cd "$keep" && pwd)/$(basename "$wt")-$(date +%Y%m%d-%H%M%S).tgz" || return 1
  leftovers "$wt" | tar -czf "$out" -C "$wt" -T - || { rm -f "$out"; return 1; }
  echo "$out"
}

step "diffstat"
# ---- Steps 1-2: each branch's diffstat and what needs a second look ---------------------------------
flags=() unnamed=()
carries=" $(tr ',[:lower:]' ' [:upper:]' <<<"$carries") "
for i in "${!B[@]}"; do
  b="${B[$i]}"; base="$(git merge-base main "$b")"
  echo "== $b -> main (${C[$i]})"
  git --no-pager log --oneline "main..$b"
  echo "Base: $(git rev-parse --short "$base")"
  carried="$("$here/carried-items.sh" main "$b" "${C[$i]}")" || { echo "Could not read which items $b carries." >&2; exit 2; }
  [ -z "$carried" ] || { echo "Also carries:"; sed 's/^/  /' <<<"$carried"; }
  while read -r id rest; do
    # A stop for every mention would have --carries pasted unread (the manager, December 25).
    [ -z "$id" ] || [[ "$rest" == "only mentioned,"* ]] || [[ "$carries" == *" $id "* ]] || unnamed+=("$b: $id")
  done <<<"$carried"
  echo
  git --no-pager diff --stat "main...$b"
  echo
  tag=""; [ "$n" -gt 1 ] && tag="$b: "
  while IFS= read -r f; do
    [ -n "$f" ] && flags+=("${tag}deleted: $f")
  done < <(git diff --name-only --diff-filter=D "main...$b")
  # A file the branch changes back to a version main had before (an older blob from main's history, not the one at
  # the merge-base): the CIV-3783 kind of stale-file revert. Checks the last 200 commits that touched each file.
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    new="$(git rev-parse --quiet --verify "$b:$f" 2>/dev/null)" || continue
    at_base="$(git rev-parse --quiet --verify "$base:$f" 2>/dev/null || true)"
    [ "$new" = "$at_base" ] && continue
    while IFS= read -r c; do
      old="$(git rev-parse --quiet --verify "$c^:$f" 2>/dev/null)" || continue
      if [ "$old" = "$new" ]; then
        flags+=("${tag}restored an older version: $f (as before $(git rev-parse --short "$c"))")
        break
      fi
    done < <(git rev-list -n 200 "$base" -- "$f")
  done < <(git diff --name-only --diff-filter=AMR "main...$b")
  if [ -n "${A[$i]}" ]; then
    while IFS= read -r f; do
      [ -n "$f" ] || continue
      inside=0
      for a in ${A[$i]}; do
        case "$f" in "${a%/}"|"${a%/}/"*) inside=1 ;; esac
      done
      [ "$inside" = 1 ] || flags+=("${tag}outside --area: $f")
    done < <(git diff --name-only "main...$b")
  fi
done

if [ ${#flags[@]} -gt 0 ]; then
  echo "Needs a second look (${#flags[@]}):"
  printf '  - %s\n' "${flags[@]}"
  if [ "$yes" != 1 ]; then
    echo
    echo "Stopped before merging. Read the list; if every one is meant, rerun with --yes. Otherwise send the branch back."
    exit 3
  fi
  echo "--yes given: going ahead."
else
  echo "Nothing deleted, restored or out of area."
fi
if [ ${#unnamed[@]} -gt 0 ]; then
  echo
  echo "Items these branches carry that --carries doesn't name:"
  printf '  - %s\n' "${unnamed[@]}"
  echo "Stopped before merging. If each is meant to go in, rerun with --carries $(printf '%s\n' "${unnamed[@]##* }" | sort -u | paste -sd, -). --yes does not skip it."
  exit 11
fi
# CIV-6058, CIV-7131: what the commit-msg hook would refuse, or a private file on the branch, named here instead of at the merge. Such a branch is left out (step 3b);
# it never stops the rest of the batch.
REFUSED=()
for i in "${!B[@]}"; do
  REF[$i]="$(git rev-parse "${B[$i]}")"
  REFUSED[$i]="$(merge_refusal "$(git rev-parse main)" "${REF[$i]}" "$(msg_of "$i")" && private_refusal "${REF[$i]}")" && continue
  echo "The merge of ${B[$i]} (${C[$i]}) would be refused, so it will be left out:"
  sed 's/^/    /' <<<"${REFUSED[$i]}"
done

# CIV-6029: the check against what Ryan asked for. GATE[i] holds the branch's report lines for step 7.
GATE=() unready=0
tsx="$here/../../node_modules/.bin/tsx"
for i in "${!B[@]}"; do
  if GATE[$i]="$("$tsx" "$here/ask-check-gate.ts" "${B[$i]}" "${C[$i]}")"; then continue; fi
  unready=1
  echo "Not ready to merge: ${B[$i]} (${C[$i]})"
  sed 's/^/  - /' <<<"${GATE[$i]:-the check could not run}"
done
if [ "$unready" = 1 ]; then
  echo
  echo "Stopped before merging: the list above is what is missing. --yes does not skip it."
  exit 10
fi
[ "$check_only" = 1 ] && { echo "--check-only: stopping before the merge."; exit 0; }

step "merge"
# ---- Step 3: merge -------------------------------------------------------------------------------
[ "$(git symbolic-ref --quiet --short HEAD)" = main ] || { echo "Run this from the checkout that has main checked out." >&2; exit 2; }
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "main has uncommitted changes; commit or set them aside first." >&2; exit 2
fi
before="$(git rev-parse HEAD)"
back_to_main() { git switch --quiet main && detached=0; }
tools="${ATLAS_TOOLS_DIR:-$root/../Atlas-worktrees/_tools}"
[ -x "$tools/run-checks.sh" ] || tools="$root/../_tools"
checks="$tools/run-checks.sh"; heavy="$tools/run-heavy.sh"
# CIV-6361: node_modules here holds the lockfile's versions, or is reinstalled (npm ci, queued as heavy) until it does.
ensure_installed() {
  node "$here/check-installed.mjs" "$root" && return 0
  [ -x "$heavy" ] || { echo "run-heavy.sh not found in $tools: can't reinstall node_modules." >&2; return 1; }
  echo "Reinstalling node_modules from package-lock.json (npm ci, through the heavy queue)."
  ( cd "$root" && "$heavy" npm ci --no-audit --no-fund >/dev/null ) || { echo "npm ci failed here." >&2; return 1; }
  node "$here/check-installed.mjs" "$root"
}
ensure_installed || { echo "FAILED: node_modules doesn't match package-lock.json. main is unchanged." >&2; exit 9; }
# trial_merges (CIV-5842): the whole batch tried with git merge-tree before anything else: nothing checked out, no
# hook and no rebuild run. Every branch that clashes (with main or with a branch before it in the batch) is found in
# this one pass and left out (CLASH[i] names the files and the other side); the rest are tried on together. Clashes
# only in generated files or shrink-only baselines don't count (the merge rebuilds those). Returns 0, or 2 when
# merge-tree itself fails.
CLASH=()
trial_merges() {
  local cur="$before" i j f out rc tree files real other gen base done_=()
  gen="$(generated_files)"; base="$(baseline_files)"
  for i in "${!B[@]}"; do
    [ -z "${REFUSED[$i]:-}" ] || continue
    out="$(git merge-tree --write-tree --name-only --no-messages "$cur" "${REF[$i]}")"; rc=$?
    [ "$rc" -le 1 ] || { echo "git merge-tree failed on ${B[$i]} (exit $rc). main is unchanged." >&2; return 2; }
    tree="$(head -1 <<<"$out")"; files="$(sed '1d' <<<"$out")"; real=""
    for f in $files; do printf '%s\n%s\n' "$gen" "$base" | grep -qxF "$f" || real+="$f "; done
    real="${real% }"
    if [ -n "$real" ]; then
      other="main"
      for j in ${done_[@]+"${done_[@]}"}; do
        for f in $real; do git diff --name-only "$before...${REF[$j]}" | grep -qxF "$f" && { other="${B[$j]}"; break 2; }; done
      done
      CLASH[$i]="clashes with $other in: $real"
      continue
    fi
    cur="$(git commit-tree "$tree" -p "$cur" -p "${REF[$i]}" -m "trial merge")" || return 2
    done_+=("$i")
  done
}

# The chat to send a branch back to: the worktree that has it checked out, if any.
holder_of() {
  git worktree list --porcelain | awk -v b="refs/heads/$1" '/^worktree /{p=substr($0,10)} $0=="branch "b{n=split(p,a,"/"); print a[n]}'
}

# take_cloud_merges <dir> <final>: CIV-5842. The cloud made main's merges itself (its result names them "final <sha>"
# and its artifact carries them as merged.bundle). They are fetched here and taken only when they are exactly the
# merges main should get: one per passing branch, in order, each on the one before (the first on main's starting point)
# with the tip the cloud checked as its second parent, and the last holding the files the cloud checked. HEAD is then
# detached at the last one, as after build(), without running a hook. Returns 1 when they don't match (nothing moved).
take_cloud_merges() {
  local dir="$1" final="$2" k c parents
  [ -s "$dir/merged.bundle" ] || return 1
  git fetch --quiet --no-tags "$dir/merged.bundle" HEAD 2>/dev/null || return 1
  [ "$(git rev-parse FETCH_HEAD)" = "$final" ] && [ "$(git rev-parse "$final^{tree}")" = "$tree" ] || return 1
  c="$final"
  for (( k=${#todo[@]}-1; k>=0; k-- )); do
    parents="$(git rev-list --parents -n 1 "$c")"; set -- $parents
    [ $# = 3 ] && [ "$3" = "${REF[${todo[$k]}]}" ] || return 1
    SHA[${todo[$k]}]="$(git rev-parse --short=7 "$c")"
    c="$2"
  done
  [ "$c" = "$before" ] || return 1
  git -c core.hooksPath=/dev/null switch --quiet --detach "$final" || return 1
  detached=1
}

# cloud_checks (--cloud): the batch, tried here with merge-tree (trial_merges), is pushed as a check/ tag on a
# commit that only carries the branch tips (no merge or hook runs here); merge-check-tag.yml merges, checks and
# bisects it, then makes the merges main gets (CIV-5842: with the merge messages and identity sent in the tag, and the
# repo's hooks), and take_cloud_merges takes them. An older cloud run that sends no merges falls back to merging the
# passing branches here (build) and comparing the files with what the cloud checked. Sets todo, bad and WHY like
# merge_batch.
cloud_checks() {
  local rc tip name msg i url="" dir tree="" final="" ident
  tip="$before"
  for i in "${!B[@]}"; do tip="$(git commit-tree "$before^{tree}" -p "$tip" -p "${REF[$i]}" -m "Carries ${B[$i]} for the merge check")" || return 2; done
  name="check/$(printf '%s' "${C[0]}" | tr 'A-Z' 'a-z')-$(git rev-parse --short=7 "$before")-$(date +%s)"
  msg="base=$before"
  for i in "${!B[@]}"; do msg+=$'\n'"merge=${REF[$i]} ${B[$i]} ${C[$i]}"; done
  # CIV-5842: each merge's message (base64, one line) and who makes them, so the cloud's merges are the ones made here.
  for i in "${!B[@]}"; do msg+=$'\n'"message=$i $(msg_of "$i" | base64 | tr -d '\n')"; done
  ident="$(git var GIT_COMMITTER_IDENT | sed 's/ [0-9]* [-+][0-9]*$//')"
  msg+=$'\n'"ident=$ident"
  cloud_tag="$name"
  local waited_from=$SECONDS
  cloud_run_tag "$name" "$msg" "$tip"; rc=$?
  cloud_wait=$((SECONDS - waited_from))
  if [ "$rc" != 0 ]; then
    [ "$CLOUD_JOB_FAILED" = 1 ] || cloud_silent=1
    echo "main is unchanged." >&2; return "$rc"
  fi
  url="$CLOUD_URL" dir="$(dirname "$CLOUD_RESULT")"
  todo=() bad=() WHY=() WHY_LOG=()
  while read -r kind i rest; do
    case "$kind" in
      pass) todo+=("$i") ;;
      fail) bad+=("$i"); WHY[$i]="$rest" ;;
      log) WHY_LOG[$i]="${WHY_LOG[$i]:-}  $rest"$'\n' ;;
      internal) echo "FIX IN ATLAS-INTERNAL (no branch caused it, none was turned back for it): $i $rest" >&2 ;; # CIV-7623
      tree) tree="$i" ;;
      final) final="$i" ;;
      stop) echo "The cloud run stopped: $i $rest ($url). main is unchanged." >&2; rm -rf "$dir"; return 4 ;;
    esac
  done < "$dir/result.txt"
  echo "Cloud result ($url): ${#todo[@]} passed, ${#bad[@]} left out."
  [ ${#todo[@]} -gt 0 ] || { rm -rf "$dir"; return 0; }
  for i in "${todo[@]}"; do
    [ "$(git rev-parse "${B[$i]}")" = "${REF[$i]}" ] \
      || echo "${B[$i]} moved during the cloud check: merging the tip it checked ($(git rev-parse --short "${REF[$i]}")); the newer commits stay on the branch."
  done
  if [ -n "$final" ]; then
    if take_cloud_merges "$dir" "$final"; then rm -rf "$dir"; echo "Took the cloud's merges ($(git rev-parse --short=7 "$final"))."; return 0; fi
    rm -rf "$dir"
    echo "The merges the cloud made ($final) have different files from the one the cloud checked, or are not the merges main should get. main is unchanged." >&2
    return 8
  fi
  rm -rf "$dir"
  build "${todo[@]}"; rc=$?
  [ "$rc" = 0 ] || return "$rc"
  if [ "$(git rev-parse 'HEAD^{tree}')" != "$tree" ]; then
    back_to_main
    echo "The merge made here has different files from the one the cloud checked ($tree). main is unchanged." >&2
    return 8
  fi
}

step "clashes"
# ---- Step 3b: every clash at once (CIV-5842) --------------------------------------------------------
# The tips as tried are what gets checked and merged, even if a branch moves meanwhile (CIV-4856). A branch that clashes
# is left out with its reason, and the rest go on in one run; the run ends with exit 5 naming who to send back.
# CIV-6058: a branch whose merge the commit-msg hook would refuse is left out the same way.
trial_merges || exit $?
dropped=()
refused=()
for i in "${!B[@]}"; do [ -n "${REFUSED[$i]:-}" ] && refused+=("$i"); done
if [ ${#CLASH[@]} -gt 0 ] || [ ${#refused[@]} -gt 0 ]; then
  keep_B=() keep_C=() keep_S=() keep_A=() keep_V=() keep_R=() keep_G=()
  clashed=()
  for i in "${!B[@]}"; do
    h="$(holder_of "${B[$i]}")"
    if [ -n "${REFUSED[$i]:-}" ]; then
      why="$(grep -E '^(commit-msg: blocked|No reason given by|Private files)' <<<"${REFUSED[$i]}" | tr '\n' ' ')"
      dropped+=("REFUSED: ${B[$i]} (${C[$i]}) ${why% }. Send it back${h:+ to the chat in worktree $h}.")
    elif [ -n "${CLASH[$i]:-}" ]; then
      clashed+=("${B[$i]} (${C[$i]}) ${CLASH[$i]}. Send it back${h:+ to the chat in worktree $h} to be rebased on main.")
    else
      keep_B+=("${B[$i]}"); keep_C+=("${C[$i]}"); keep_S+=("${S[$i]}"); keep_A+=("${A[$i]}"); keep_V+=("${V[$i]}"); keep_R+=("${REF[$i]}"); keep_G+=("${GATE[$i]:-}")
    fi
  done
  if [ ${#clashed[@]} -gt 0 ]; then
    echo "Left out for merge conflicts (${#clashed[@]}):"
    printf '  - %s\n' "${clashed[@]}"
    for d in "${clashed[@]}"; do dropped+=("CONFLICT: $d"); done
  fi
  [ ${#refused[@]} -eq 0 ] || echo "Left out because the merge would be refused: ${#refused[@]} (named above)."
  if [ ${#keep_B[@]} -eq 0 ]; then
    echo "Every branch clashes or would be refused: nothing merged. main is unchanged." >&2
    for d in "${dropped[@]}"; do echo "$d" >&2; done
    exit 4
  fi
  B=("${keep_B[@]}"); C=("${keep_C[@]}"); S=("${keep_S[@]}"); A=("${keep_A[@]}"); V=("${keep_V[@]}"); REF=("${keep_R[@]}"); GATE=("${keep_G[@]}")
  n=${#B[@]}
  echo "Going on with the other ${n}."
fi

# The slot override as the Mac's queue reads it (fair-queue.zsh fq_override): only when written in the last 2 hours.
heavy_slots_file="${ATLAS_HEAVY_SLOTS_FILE:-/tmp/atlas-heavy.slots}"
heavy_slots() { [ -n "$(find "$heavy_slots_file" -mmin -120 2>/dev/null)" ] && tr -d '[:space:]' < "$heavy_slots_file"; }
# ---- Step 4: checks (on the Mac, or with --cloud in GitHub Actions) ------------------------------
on_mac=1 cloud_silent=0
if [ "$cloud" = 1 ]; then
  on_mac=0
  step "checks (cloud)"
  cloud_checks; rc=$?
  if [ "$rc" != 0 ]; then
    # CIV-6928: no answer from the cloud: the Mac runs the same list.
    [ "$cloud_silent" = 1 ] || exit "$rc"
    # Quiet hours (one heavy job at a time on the Mac): the whole list never starts here by itself.
    if [ -z "${MERGE_CLOUD_FALLBACK:-}" ] && [ "$(heavy_slots)" = 1 ]; then
      echo "Not checked on the Mac instead: it is held to one heavy job ($heavy_slots_file). Rerun later, or with MERGE_CLOUD_FALLBACK=1." >&2
      exit "$rc"
    fi
    [ "${MERGE_CLOUD_FALLBACK:-1}" = 1 ] || exit "$rc"
    for i in "${!B[@]}"; do
      git diff --quiet "$before...${REF[$i]}" -- package-lock.json && continue
      echo "Not checked on the Mac instead: ${B[$i]} changes package-lock.json, and the checks here would use the old versions. Rerun with --cloud." >&2
      exit "$rc"
    done
    echo "The cloud gave no result: running the same checks on the Mac."
    on_mac=1; export VERCEL_BUILD=1
    step "checks (Mac)"
  fi
else
  step "checks"
fi
if [ "$on_mac" = 1 ]; then
  if [ ! -x "$checks" ] || [ ! -x "$heavy" ]; then
    echo "FAILED: run-checks.sh / run-heavy.sh not found in $tools (set ATLAS_TOOLS_DIR). main is unchanged." >&2; exit 5
  fi
  merge_batch; rc=$?
  [ "$rc" = 0 ] || exit "$rc"
fi

if [ ${#todo[@]} -eq 0 ]; then
  for d in ${dropped[@]+"${dropped[@]}"}; do echo "$d" >&2; done
  for i in "${bad[@]}"; do echo "FAILED: ${B[$i]} (${C[$i]}) does not pass the checks${WHY[$i]:+ (${WHY[$i]})}." >&2; why_lines "$i"; done
  echo "Undoing the merge: main stays at $(git rev-parse --short "$before"), where it was." >&2
  exit 5
fi

# Every check passed: main moves to the merge now, and only if nothing else moved it meanwhile (compare-and-swap).
merged="$(git rev-parse HEAD)"
sha="$(git rev-parse --short=7 HEAD)"
if git update-ref -m "merge-ready: $what" refs/heads/main "$merged" "$before"; then
  back_to_main
  echo "main moved to $sha."
  install_failed=0
  ensure_installed || { install_failed=1; echo "FAILED: main moved, but node_modules here doesn't match its package-lock.json; local checks would run old versions." >&2; }
else
  back_to_main
  echo "main moved while the checks ran (now $(git rev-parse --short main)): it is left as it is, without $sha. Rerun merge-ready." >&2
  exit 7
fi

step "cleanup"
# ---- Step 5: delete the branches -----------------------------------------------------------------
# Which worktrees go and which stay: see is_home and held_by above.
for i in "${todo[@]}"; do
  b="${B[$i]}"; wt_left=""
  if [ -n "${REF[$i]:-}" ] && [ "$(git rev-parse "$b")" != "${REF[$i]}" ]; then
    echo "Kept $b: it moved during the cloud check, and its newer commits are not in main."; continue
  fi
  wt="$(worktree_of "$b")"
  if [ -n "$wt" ]; then
    name="$(basename "$wt")"; why="" saved="" loose=""
    if is_home "$wt"; then
      fresh="$name/next-$(git rev-parse --short main)"
      if [ -z "$(git -C "$wt" status --porcelain)" ] \
        && { ! git show-ref -q --verify "refs/heads/$fresh" || git merge-base --is-ancestor "$fresh" main; } \
        && git -C "$wt" switch -q -C "$fresh" main; then
        echo "Chat home $name had $b checked out: switched it to $fresh (from main)."
      else
        echo "Branch $b is checked out in chat home $name: that chat switches to a fresh branch, then: git branch -d $b"
        wt_left="$name"
      fi
    else
      why="$(held_by "$wt")"
      [ -z "$why" ] && loose="$(leftovers "$wt")"
      if [ -n "$loose" ]; then saved="$(save_loose "$wt")" || why="has files git ignores that couldn't be saved, or over 500 MB of them"; fi
      if [ -z "$why" ] && git worktree remove "$wt"; then
        echo "Removed worktree $wt."
        [ -z "$saved" ] || { echo "Saved its $(grep -c . <<<"$loose") files that git ignores in $saved:"; sed 's/^/  /' <<<"$loose"; }
      else
        echo "Worktree $wt ${why:-could not be removed}; left in place (the branch $b stays too)."
        wt_left="$name"
      fi
    fi
  fi
  if [ -z "$wt_left" ]; then
    git branch -d "$b" && echo "Deleted branch $b."
  fi
done

# CIV-7190: a home's earlier next- branches, and any left by a worktree that is gone, once nothing on them is missing from main.
while read -r old; do
  [ -z "$(worktree_of "$old")" ] && git branch -q -d "$old" && echo "Deleted old branch $old."
done < <(git for-each-ref --merged main --format='%(refname:short)' 'refs/heads/*/next-*')

step "bundle"
# ---- Step 6: the review bundle ---------------------------------------------------------------------
bundle="$root/../Atlas-worktrees/bundle"
[ -d "$bundle" ] || bundle="$root/../bundle"
if [ -d "$bundle" ]; then
  if [ -n "$(git -C "$bundle" status --porcelain --untracked-files=no)" ]; then
    echo "Bundle has uncommitted changes: not updated. Bring it up to main by hand."
  # The bundle only follows main, so its merge carries an MCP-pins: line: without one the commit-msg hook refused every
  # merge that brought new pins (13 refusals on 2026-12-15, read as conflicts, left the bundle 111 commits behind).
  elif bundle_out=$(git -C "$bundle" merge --no-edit -m "Merge main into the bundle" -m "MCP-pins: follows main (the bundle takes main's pins as they are)" main 2>&1); then
    echo "Bundle ($(git -C "$bundle" symbolic-ref --quiet --short HEAD)) is up to main."
  else
    conflicted=$(git -C "$bundle" diff --name-only --diff-filter=U 2>/dev/null)
    git -C "$bundle" merge --abort 2>/dev/null
    if [ -n "$conflicted" ]; then
      echo "Bundle merge of main conflicted in: $(echo $conflicted). Left as it was; bring it up to main by hand."
    else
      echo "Bundle merge of main failed (no conflict): left as it was. Git said:"
      printf '%s\n' "$bundle_out" | tail -n 8 | sed 's/^/  /'
    fi
  fi
else
  echo "No bundle worktree found: skipped."
fi

# ---- Step 7: report ------------------------------------------------------------------------------
echo
echo "Done: merged into local main as $sha. Not pushed."
# CIV-5842: where the time went, so a slow batch shows whether the Mac or the cloud held it up.
echo "Time: ${SECONDS}s in all${cloud_wait:+, ${cloud_wait}s waiting on the cloud, $((SECONDS - cloud_wait))s on the Mac}."
step_times
# CIV-5842: a batch that spans a Mac sleep says so, so the wait isn't read as a hang.
slept=$("$(dirname "${BASH_SOURCE[0]}")/mac-slept.sh" "$RUN_START" "$SLEEP_MARK")
[ -n "$slept" ] && echo "The Mac slept ${slept} min during this run; that time is in the figures above."
for i in "${todo[@]}"; do
  while IFS='|' read -r item kind why; do
    if [ "$kind" = ship ]; then echo "Linear ($item): Ready to Ship, merged ${SHA[$i]} ($why)."
    else echo "Linear ($item): merged ${SHA[$i]}, still open: $why. Keep it In Progress and tell Ryan."; fi
  done <<<"${GATE[$i]}"
done
# CIV-7396: the settled rules in Atlas-Internal say whether their fix is on main. The merge stands if this can't be written;
# the check after it, and Atlas-Internal's daily one, then name the line. Only in the real repo, never a test's.
if [[ "$(git remote get-url origin 2>/dev/null)" =~ Transit-Atlas/Atlas(\.git)?$ ]]; then
  still_open="$(for i in "${todo[@]}"; do awk -F'|' '$2 == "open" { print $1 }' <<<"${GATE[$i]}"; done | paste -sd, -)"
  "$tsx" "$here/rule-status.ts" merged "$before" "$merged" --open "$still_open" || echo "The settled rules' Status lines weren't updated (above); the merge stands."
  "$tsx" "$here/rule-status.ts" check --open "$still_open" || true
fi
for d in ${dropped[@]+"${dropped[@]}"}; do echo "$d" >&2; done
if [ ${#bad[@]} -gt 0 ]; then
  for i in "${bad[@]}"; do echo "FAILED: ${B[$i]} (${C[$i]}) does not pass the checks${WHY[$i]:+ (${WHY[$i]})}: left out, branch kept. Send it back." >&2; why_lines "$i"; done
  exit 5
fi
[ ${#dropped[@]} -eq 0 ] || exit 5
[ "$install_failed" = 0 ] || exit 9
