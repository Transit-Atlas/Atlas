#!/usr/bin/env bash
# CIV-6880: the cloud side of ../_tools/run-heavy.sh --cloud: runs one job from a wcheck/job-* tag's message inside
# worker-check-tag.yml's "job" job, and collects what it made.
#
#   scripts/ops/cloud-job.sh <tag-message file> <out folder>
#
# The message, one word per line (passed as an array, never through a shell):
#   tool=tsx               (tsx, node, python3 or bash)
#   env=ATLAS_FOO=1        (optional; ATLAS_* names only)
#   arg=mcp/gate/gate.ts   (the first is a script in this checkout)
#   arg=--update
#   feed=barrie            (optional; read by cloud-job-feeds.ts, not here)
#   root=/Users/x/Atlas    (the worktree's path on the Mac: linked to this checkout, so a script naming it still works)
#   also=<commit> <path>   (another version to compare with: checked out, and linked at <path>, a worktree's path on the Mac or
#                           tmp/also/<name> here)
#   dir=/tmp/civ-1234      (a scratch folder the job uses; what the snapshot carries for it is under _cloud-job/tmp/)
#
# <out folder> gets output.txt, exit-code.txt, changes.patch (every file the job changed that git tracks or would
# track), tmp/ (every file it wrote under tmp/) and scratch/ (every file it wrote in a dir=). Zips never come back: the
# repo is public, so anyone signed in to GitHub can download an artifact.
set -uo pipefail
message="${1:?tag message file}" out="${2:?output folder}"
mkdir -p "$out" tmp
TMP_ROOT="${CLOUD_JOB_TMP:-/tmp}"   # tests only: a stand-in for /tmp
refuse() { echo "::error::$1"; echo "cloud job refused: $1" > "$out/output.txt"; echo 2 > "$out/exit-code.txt"; exit 2; }

also() {   # also <commit> <path>: a second checkout, with the same node_modules and its own agency files
  local top="$PWD" copy="$(mktemp -d)/also" lift=""
  { git cat-file -e "$1^{commit}" 2>/dev/null || git fetch -q --depth=1 origin "$1"; } && git worktree add -q --detach "$copy" "$1" || return 1
  if [ -d "$top/node_modules" ]; then
    ln -s "$top/node_modules" "$copy/node_modules" && (cd "$copy" && node_modules/.bin/tsx scripts/write-agency-data.ts >/dev/null) || return 1
  fi
  case "$2" in /*) lift=sudo ;; esac
  $lift mkdir -p "$(dirname "$2")" && $lift ln -s "$copy" "$2"
}

tool="" args=() envs=() dirs=()
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    tool=*) tool="${line#tool=}" ;;
    arg=*) args+=("${line#arg=}") ;;
    env=*)
      kv="${line#env=}"
      [[ "$kv" =~ ^ATLAS_[A-Z0-9_]*= ]] || refuse "only ATLAS_* variables may be set: ${kv%%=*}"
      envs+=("$kv") ;;
    root=*)
      root="${line#root=}"
      [[ "$root" =~ ^/Users/[A-Za-z0-9._/-]+$ && "$root" != *..* ]] || refuse "not a worktree path: $root"
      [ -e "$root" ] || { sudo mkdir -p "$(dirname "$root")" && sudo ln -s "$PWD" "$root"; } || refuse "could not link $root" ;;
    also=*)
      read -r sha at <<< "${line#also=}"
      [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || refuse "not a full commit: $sha"
      [[ "$at" =~ ^(/Users|tmp/also)/[A-Za-z0-9._/-]+$ && "$at" != *..* ]] || refuse "not a place for another version: $at"
      also "$sha" "$at" || refuse "could not check out $sha" ;;
    dir=*)
      dir="${line#dir=/tmp/}"
      [[ "$dir" =~ ^[A-Za-z0-9_-][A-Za-z0-9._-]*$ ]] || refuse "not a folder directly under /tmp: ${line#dir=}"
      dirs+=("$dir"); mkdir -p "$TMP_ROOT/$dir" ;;
    feed=*|'') ;;
    *) refuse "unknown line in the tag message: $line" ;;
  esac
done < "$message"
case "$tool" in
  tsx) cmd=(npx tsx) ;;
  node|python3|bash) cmd=("$tool") ;;
  *) refuse "only tsx, node, python3 or bash may run here, not '$tool'" ;;
esac
script="${args[0]:-}"
case "$script" in ''|-*|*..*) refuse "the first word must be a script, not '$script'" ;; esac
if [ -d _cloud-job/tmp ]; then cp -R _cloud-job/tmp/. "$TMP_ROOT/" && rm -rf _cloud-job || refuse "could not place the scratch files"; fi
[ -f "$script" ] || refuse "no such script: $script"

marker="$(mktemp)"; sleep 1   # so a file written at once is newer than the marker on any file system
limit=()
command -v timeout >/dev/null 2>&1 && limit=(timeout -k 10 "${CLOUD_JOB_MINUTES:-50}m")
began=$(date +%s)
env ${envs[@]+"${envs[@]}"} ${limit[@]+"${limit[@]}"} "${cmd[@]}" "${args[@]}" > "$out/output.txt" 2>&1
code=$?
[ "$code" = 124 ] && echo "cloud job: stopped after ${CLOUD_JOB_MINUTES:-50} minutes" >> "$out/output.txt"
echo "$(( $(date +%s) - began ))" > "$out/seconds.txt"

# What the job changed. A job that can't hand its files back failed, whatever its own exit code says.
{ git add -A . && git diff --cached --binary HEAD -- . ':!_cloud-job' > "$out/changes.patch"; } \
  || { echo "cloud job: could not collect the changed files" >> "$out/output.txt"; [ "$code" = 0 ] && code=2; }
collect() {   # collect <from folder> <to folder> <find's start...>
  local from="$1" to="$2" f; shift 2
  while IFS= read -r -d '' f; do
    mkdir -p "$to/$(dirname "$f")" && cp "$from/$f" "$to/$f" \
      || { echo "cloud job: could not collect $f" >> "$out/output.txt"; [ "$code" = 0 ] && code=2; }
  done < <(cd "$from" && find "$@" -type f -newer "$marker" ! -path 'tmp/feeds/*' ! -path 'tmp/also/*' ! -name '*.zip' -print0)
}
collect . "$out" tmp
[ ${#dirs[@]} -gt 0 ] && collect "$TMP_ROOT" "$out/scratch" "${dirs[@]}"
echo "$code" > "$out/exit-code.txt"
exit "$code"
