#!/usr/bin/env bash
# The cloud half of merge-ready.sh --cloud (CIV-4856), run by .github/workflows/merge-check-tag.yml on a check/ tag.
#
#   scripts/ops/merge-check-cloud.sh <tag-message-file> <result-file>
#   CHECK_ONLY=1 CHECK_GROUPS=types scripts/ops/merge-check-cloud.sh <tag-message-file> <result-file>
#
# CIV-4856 speed-up: the workflow first runs each check group (merge-batch-lib.sh: types, static, tests, build) as its
# own parallel job with CHECK_ONLY=1: the whole batch, no bisect; the result file gets "ok" and "tree <sha>", or "fail <check>". Only when a
# group fails does a second job bisect: each branch alone on the failing groups, then the rest together on all of them
# (CIV-7390). CHECK_GROUPS=none checks nothing
# (all passed: it only merges, for the tree line). node_modules restored from the workflow's cache for this lockfile
# skips the first install (MERGE_CHECK_INSTALLED=1).
#
# The tag message names main's starting point and each branch tip in merge order:
#   base=<sha>
#   merge=<sha> <branch> <CIV-ID>
# It merges the tips onto the base and runs the MANAGER.md §5 checks plus the .vercelignore build, bisecting on a
# failure, all through merge-batch-lib.sh, the same code merge-ready.sh runs on the Mac. The result file gets one line
# per branch ("pass <index>" or "fail <index> <check>", with "log <index> <line>" lines saying why), then "tree <sha>"
# for the files that passed, and an "internal <test>: <what>" line for each fault in Atlas-Internal that no branch
# caused (CIV-7623); or only one "stop <reason>" line when the batch could not be merged. With message= and ident= lines in the tag (CIV-5842) it
# also makes main's merges: "final <sha>" and merged.bundle beside the result. merge-ready.sh reads it and moves main.
set -uo pipefail
# CIV-7622: these are this check's own settings, kept here and hidden from the checks it runs. Some of the tests run the
# merge scripts on a made-up batch, and a leaked MERGE_ONLY=1 made them look for a second branch that batch doesn't have.
export -n CHECK_ONLY CHECK_GROUPS MERGE_ONLY MERGE_CHECK_INSTALLED CHECK_INTERNAL_FAULTS
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

msg_file="${1:?tag message file}" result="${2:?result file}"
root="$(git rev-parse --show-toplevel)" && cd "$root" || exit 2
# shellcheck source=merge-batch-lib.sh
. "$here/merge-batch-lib.sh"

before="$(sed -n 's/^base=\([0-9a-f]\{40\}\)[[:space:]]*$/\1/p' "$msg_file" | head -1)"
[ -n "$before" ] || { echo "stop the tag message names no base=<sha>" > "$result"; echo "No base=<sha> in the tag message." >&2; exit 2; }
B=() C=() NAMES=()
while read -r sha name civ; do
  B+=("$sha"); NAMES+=("$name"); C+=("$civ")
done < <(sed -n 's/^merge=\([0-9a-f]\{40\} .*\)$/\1/p' "$msg_file")
[ ${#B[@]} -gt 0 ] || { echo "stop the tag message names no merge=<sha> lines" > "$result"; echo "No merge= lines." >&2; exit 2; }

# MERGE_CHECK_HEAVY / MERGE_CHECK_RUNNER / MERGE_CHECK_INSTALL stand in for the real commands in tests.
heavy="${MERGE_CHECK_HEAVY:-env}" checks="${MERGE_CHECK_RUNNER:-npx}" VERCEL_BUILD=1
detached=0
# CIV-7623: a fault already in Atlas-Internal doesn't turn a branch back (merge-batch-lib.sh internal_fault).
CHECK_INTERNAL_FAULTS=1
msg_of() { printf 'Merge %s (%s)' "${NAMES[$1]}" "${C[$1]}"; }
back_to_main() { git switch --quiet --detach "$before" && detached=0; }
# The checking merges run without hooks; final_merges (CIV-5842) turns them on for the merges main gets.
no_hooks() { git config core.hooksPath /dev/null; }
installed=""
[ "${MERGE_CHECK_INSTALLED:-0}" = 1 ] && installed="$(git rev-parse HEAD:package-lock.json 2>/dev/null || true)"
install() { ${MERGE_CHECK_INSTALL:-npm ci --no-audit --no-fund} && no_hooks && installed="$(git rev-parse HEAD:package-lock.json 2>/dev/null || true)"; }
# After every merge, as the post-merge hook does on the Mac: reinstall if the lockfile changed, then regenerate the
# agency data the app and tests import (public/data/index.json and the catalogs; npm's postinstall makes them, which a
# node_modules cache hit skips). A failure here is the run's setup, not a branch's: the run stops (CIV-4856).
after_build() {
  [ "$(git rev-parse HEAD:package-lock.json 2>/dev/null)" = "$installed" ] || install || return 1
  ${MERGE_CHECK_AGENCY_DATA:-node_modules/.bin/tsx scripts/write-agency-data.ts}
}
# log_lines <index> <text>: the lines that say why a branch failed, one "log <index> <line>" each (CIV-6282).
log_lines() { [ -z "$2" ] || printf '%s\n' "$2" | sed "s/^/log $1 /"; }
git config user.name "Atlas merge check"
git config user.email "merge-check@users.noreply.github.com"
no_hooks
git switch --quiet --detach "$before" || { echo "stop the base $before is not in the tag's history" > "$result"; exit 2; }
if [ "${CHECK_ONLY:-0}" = 1 ]; then
  # One group on the whole batch, no bisect.
  # shellcheck disable=SC2086
  build ${MERGE_ONLY:-${!B[@]}} || { echo "stop merging failed${STOP_WHY:+: $STOP_WHY}: see the run log" > "$result"; exit 1; }
  after_build || { echo "stop setup failed (install or agency data): see the run log" > "$result"; echo "::error::Setup failed: install or agency data" >&2; exit 1; }
  # CIV-7655: the files this group checked, so four passes count as one only when they are of the same files.
  checked_tree="$(git rev-parse 'HEAD^{tree}')"
  if check_head; then printf 'ok\ntree %s\n' "$checked_tree" > "$result"; else { echo "fail $FAILED"; log_lines - "$FAILED_LOG"; } > "$result"; fi
  internal_lines >> "$result"
  echo "${CHECK_GROUPS:-all}: $(head -1 "$result")" >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
  exit 0
fi
after_build || { echo "stop setup failed on the base (install or agency data)" > "$result"; echo "::error::Setup failed on the base" >&2; exit 2; }

echo "Checking ${#B[@]} branches on $before: ${NAMES[*]}"
merge_batch; rc=$?
if [ "$rc" != 0 ]; then
  [ -s "$result" ] || echo "stop merging or setup failed (exit $rc): see the run log" > "$result"
  exit 1
fi
: > "$result"
for i in ${todo[@]+"${todo[@]}"}; do echo "pass $i" >> "$result"; done
for i in ${bad[@]+"${bad[@]}"}; do { echo "fail $i ${WHY[$i]:-a check}"; log_lines "$i" "${WHY_LOG[$i]:-}"; } >> "$result"; done
internal_lines >> "$result"
[ ${#todo[@]} -gt 0 ] && echo "tree $(git rev-parse 'HEAD^{tree}')" >> "$result"

# CIV-5842: main's merges, made here so the Mac runs no merge, hook or rebuild. When the tag sends each merge's message
# (message=<index> <base64>) and who makes them (ident=Name <email>), the passing branches are merged again on the base
# with those messages, that identity and the repo's hooks (the commit-msg gate refuses here as it would on the Mac).
# Only merges holding exactly the checked files are sent: "final <sha>" in the result and merged.bundle beside it. Any
# other outcome sends none, and the Mac merges itself as before.
final_merges() {
  local checked ident name email i line idx b64 bundle
  checked="$(git rev-parse 'HEAD^{tree}')"
  ident="$(sed -n 's/^ident=\(.*\)$/\1/p' "$msg_file" | head -1)"
  [ -n "$ident" ] && grep -q '^message=' "$msg_file" || return 0
  name="${ident% <*}"; email="${ident##*<}"; email="${email%>}"
  MSG=()
  while read -r idx b64; do MSG[$idx]="$(printf '%s' "$b64" | base64 -d)"; done < <(sed -n 's/^message=\([0-9]* .*\)$/\1/p' "$msg_file")
  for i in "${todo[@]}"; do [ -n "${MSG[$i]:-}" ] || { echo "No merge message for ${NAMES[$i]}: the Mac merges." >&2; return 0; }; done
  msg_of() { printf '%s' "${MSG[$1]}"; }
  git config user.name "$name"; git config user.email "$email"
  git config core.hooksPath "${MERGE_CHECK_HOOKS:-.githooks}"
  if ! build "${todo[@]}"; then
    no_hooks; echo "The final merges failed (see above): the Mac merges." >&2; return 0
  fi
  no_hooks
  if [ "$(git rev-parse 'HEAD^{tree}')" != "$checked" ]; then
    echo "The final merges hold different files from the checked ones: the Mac merges." >&2; return 0
  fi
  bundle="$(dirname "$result")/merged.bundle"
  git bundle create --quiet "$bundle" HEAD "^$before" && echo "final $(git rev-parse HEAD)" >> "$result"
}
[ ${#todo[@]} -gt 0 ] && final_merges

{
  echo "## Merge checks for \`${GITHUB_REF_NAME:-local}\`"
  echo ""
  echo "Base \`$before\`. Checks: MANAGER.md §5 list, UI guard suites, guard and related tests, .vercelignore build."
  echo ""
  for i in ${todo[@]+"${todo[@]}"}; do echo "- PASS ${NAMES[$i]} (${C[$i]})"; done
  for i in ${bad[@]+"${bad[@]}"}; do echo "- FAIL ${NAMES[$i]} (${C[$i]}): ${WHY[$i]:-a check}"; done
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
exit 0
