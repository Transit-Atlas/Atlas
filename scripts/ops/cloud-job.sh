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
#   dry-run=51435739378    (optional; read by cloud-job-dry-run.sh, not here)
#   root=/Users/x/Atlas    (the worktree's path on the Mac: linked to this checkout, so a script naming it still works)
#   also=<commit> <path>   (another version to compare with: checked out, and linked at <path>, a worktree's path on the Mac or
#                           tmp/also/<name> here)
#   serve=5460 [path]      (start the dev server on that port before the job, from this checkout or an also= path)
#   browser=1              (the workflow installs a headless Chromium; not read here)
#   count=<16 hex>        (names this job's inputs: a count that saves as it goes, countEach.ts, carries on from tmp/cloud-count/<it>/)
#   minutes=5             (a shorter time limit than 45)
#   dir=/tmp/civ-1234      (a scratch folder the job uses; what the snapshot carries for it is under _cloud-job/tmp/)
#
# _cloud-job/_tools/ in the snapshot is files of the Mac's shared _tools folder, placed at tools=<its path> so their own paths work.
#
# <out folder> gets output.txt, exit-code.txt, changes.patch (every file the job changed that git tracks or would
# track), tmp/ (every file it wrote under tmp/) and scratch/ (every file it wrote in a dir=). Zips never come back: the
# repo is public, so anyone signed in to GitHub can download an artifact.
set -uo pipefail
message="${1:?tag message file}" out="${2:?output folder}"
mkdir -p "$out" tmp
# Where the workflow serves the public data (cloud-job-data.ts): every node script's reads of the public address go there.
PUBLIC_DATA=https://data.transitatlas.fyi
[ -z "${ATLAS_CLOUD_DATA:-}" ] || export ATLAS_PUBLIC_DATA="$PUBLIC_DATA" NODE_OPTIONS="${NODE_OPTIONS:-} --import=$PWD/scripts/ops/cloud-job-fetch.mjs"
TMP_ROOT="${CLOUD_JOB_TMP:-/tmp}"   # tests only: a stand-in for /tmp
. "$(dirname "$0")/cloud-count.sh"   # CIV-7308
refuse() { echo "::error::$1"; echo "cloud job refused: $1" > "$out/output.txt"; echo 2 > "$out/exit-code.txt"; exit 2; }

also() {   # also <commit> <path>: a second checkout, with the same node_modules and its own agency files
  local top="$PWD" copy="$(mktemp -d)/also" lift=""
  { git cat-file -e "$1^{commit}" 2>/dev/null || git fetch -q --depth=1 origin "$1"; } && git worktree add -q --detach "$copy" "$1" || return 1
  if [ -d "$top/node_modules" ]; then
    # The repo's checkout hook has already linked node_modules here; a second link would land inside the shared folder.
    [ ! -L "$copy/node_modules" ] || rm "$copy/node_modules"
    # Its own copy (hard links), since two dev servers on one node_modules would share vite's cache.
    { cp -al "$top/node_modules" "$copy/node_modules" 2>/dev/null || ln -s "$top/node_modules" "$copy/node_modules"; } && (cd "$copy" && node_modules/.bin/tsx scripts/write-agency-data.ts >/dev/null) || return 1
  fi
  case "$2" in /*) lift=sudo ;; esac
  $lift mkdir -p "$(dirname "$2")" && $lift ln -s "$copy" "$2"
}

serve() {   # serve <port> <folder>: the dev server the critics use, with the public data and no settings file
  ( cd "$2" && ATLAS_SKIP_ENV_CHECK=1 R2_PUBLIC_URL="${ATLAS_CLOUD_DATA:-$PUBLIC_DATA}" \
      exec node_modules/.bin/vite --base / --host 127.0.0.1 --strictPort --port "$1" ) > "$out/server-$1.txt" 2>&1 &
  servers+=("$!")
}
link_modules() {   # link_modules <…/node_modules path on the Mac>: another worktree's modules, which are the same shared ones there
  [ -e "$1" ] || { sudo mkdir -p "$(dirname "$1")" && sudo ln -s "$PWD/node_modules" "$1"; }
}

count="" minutes="${CLOUD_JOB_MINUTES:-45}" tool="" args=() envs=() dirs=() root="" tools="" ports=() folders=() servers=()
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
    tools=*)
      tools="${line#tools=}"
      [[ "$tools" =~ ^/Users/[A-Za-z0-9._/-]+/_tools$ && "$tools" != *..* ]] || refuse "not a _tools path: $tools" ;;
    serve=*)
      read -r port at <<< "${line#serve=}"
      [[ "$port" =~ ^[1-9][0-9]{3,4}$ ]] || refuse "not a port: $port"
      [[ -z "$at" || ( "$at" =~ ^(/Users|tmp/also)/[A-Za-z0-9._/-]+$ && "$at" != *..* ) ]] || refuse "not a place to serve: $at"
      ports+=("$port"); folders+=("${at:-.}") ;;
    dir=*)
      dir="${line#dir=/tmp/}"
      [[ "$dir" =~ ^[A-Za-z0-9_-][A-Za-z0-9._-]*$ ]] || refuse "not a folder directly under /tmp: ${line#dir=}"
      dirs+=("$dir"); mkdir -p "$TMP_ROOT/$dir" ;;
    count=*)
      count="${line#count=}"
      [[ "$count" =~ ^[0-9a-f]{16}$ ]] || refuse "not a count's name: $count" ;;
    minutes=*)
      minutes="${line#minutes=}"
      [[ "$minutes" =~ ^[1-9][0-9]?$ && "$minutes" -le 45 ]] || refuse "a time limit is 1 to 45 minutes, not $minutes" ;;
    feed=*|dry-run=*|browser=*|'') ;;
    *) refuse "unknown line in the tag message: $line" ;;
  esac
done < "$message"
case "$tool" in
  tsx) cmd=(npx tsx) ;;
  node|python3|bash) cmd=("$tool") ;;
  *) refuse "only tsx, node, python3 or bash may run here, not '$tool'" ;;
esac
script="${args[0]:-}"
if [ -d _cloud-job/_tools ]; then
  [ -n "$tools" ] || refuse "_tools needs a tools= line"
  { sudo mkdir -p "$tools" && sudo cp -R _cloud-job/_tools/. "$tools/"; } || refuse "could not place the _tools files"
fi
case "$script" in ''|-*|*..*) refuse "the first word must be a script, not '$script'" ;; esac
if [ -d _cloud-job/tmp ]; then
  # Scripts load playwright from whichever worktree they were written in (…/ux/node_modules/playwright): the same modules here.
  if [ -n "$root" ] && [ -d node_modules ]; then
    { grep -rhoE '/Users/[A-Za-z0-9._/-]+/node_modules' _cloud-job || true; } | sort -u | while IFS= read -r named; do
      case "$named" in *..*) ;; *) link_modules "$named" ;; esac
    done
  fi
  cp -R _cloud-job/tmp/. "$TMP_ROOT/" || refuse "could not place the scratch files"
fi
if [ -n "$tools" ] && [ -d node_modules ]; then link_modules "$(dirname "$tools")/ux/node_modules"; fi
rm -rf _cloud-job
[ -f "$script" ] || refuse "no such script: $script"

[ -z "$count" ] || count_begin "$count"   # before a dev server reads the release: the job reads one to its end (CIV-8076)
for i in ${ports[@]+"${!ports[@]}"}; do serve "${ports[$i]}" "${folders[$i]}"; done
trap '[ ${#servers[@]} -eq 0 ] || kill "${servers[@]}" 2>/dev/null' EXIT
for i in ${ports[@]+"${!ports[@]}"}; do
  port="${ports[$i]}" up=""
  for _ in $(seq 1 90); do curl -sf -m 5 -o /dev/null "http://127.0.0.1:$port/" && { up=1; break; }; kill -0 "${servers[$i]}" 2>/dev/null || break; sleep 1; done
  [ -n "$up" ] || { tail -20 "$out/server-$port.txt"; refuse "the dev server on port $port did not start: $(tail -3 "$out/server-$port.txt" | tr '\n' ' ')"; }
done

# CIV-7308: the guard (_tools/cloud-data-guard.sh) notes each read of the public address here. At the job's end it says so itself; stopped
# at the limit it can't, and the note still tells whether the data was missing.
if [ -n "$count" ]; then guard="$(mktemp -d)"; envs+=("ATLAS_COUNT_DIR=$COUNT_DIR" "CLOUD_GUARD_DIR=$guard"); fi
lost_reads="$(mktemp)"; envs+=("ATLAS_LOST_READS=$lost_reads")   # CIV-8120
marker="$(mktemp)"; sleep 1   # so a file written at once is newer than the marker on any file system
limit=()
command -v timeout >/dev/null 2>&1 && limit=(timeout -k 10 "${minutes}m")
began=$(date +%s)
env ${envs[@]+"${envs[@]}"} ${limit[@]+"${limit[@]}"} "${cmd[@]}" "${args[@]}" > "$out/output.txt" 2>&1
code=$?
[ "$code" = 137 ] && [ $(( $(date +%s) - began )) -ge $(( ${minutes%.*} * 60 )) ] && code=124   # timeout had to kill it, not the machine
[ "$code" = 124 ] && echo "cloud job: stopped after $minutes minutes" >> "$out/output.txt"
echo "$(( $(date +%s) - began ))" > "$out/seconds.txt"
# CIV-8120: a read that failed for good fails the job, whatever its script made of the error. The data server names the files, as it knows which may be named.
lost="" unseen=""
gone=$(awk '{ if ($1 == "lost") l[$2] = 1; else delete l[$2] } END { for (k in l) print k }' "$lost_reads")
if [ -n "$gone" ]; then
  lost="$(wc -l <<< "$gone" | tr -d ' ') files could not be read"
  [ -n "${ATLAS_CLOUD_DATA:-}" ] && curl -sf --max-time 10 --data-binary "$gone" "$ATLAS_CLOUD_DATA/lost" >/dev/null
fi
# CIV-7613: how much the job read from R2. A job whose release was rewritten under it has failed, whatever it made of that.
if [ -n "${ATLAS_CLOUD_DATA:-}" ] && line=$(curl -sf --max-time 10 "$ATLAS_CLOUD_DATA/"); then
  echo "cloud job: $line" >> "$out/output.txt"
  case "$line" in *"Reads that failed: "*) lost="${line##*Reads that failed: }"; lost="${lost%%). *}"; lost="${lost%).}) could not be read" ;; esac
  case "$line" in *STOPPED:*) code=3 ;; esac
fi
if [ -n "$lost" ]; then
  echo "cloud job FAILED: $lost, so its figures are not complete." >> "$out/output.txt"
  # A script that ended by itself with an error saw it; any other may have saved a result without the file.
  case "$code" in 0|75|124) unseen=1 ;; esac
  [ "$code" != 0 ] && [ "$code" != 75 ] || code=1
fi

if [ -n "$count" ]; then
  why=""
  [ "$code" != 3 ] || why="the job's data was rewritten while it ran, or its script ended with exit 3"
  { [ ! -s "$guard/tries" ] && ! grep -q '^cloud job FAILED: it tried ' "$out/output.txt"; } || why="the job tried to read the public address itself, so its data was missing"
  [ -z "$unseen" ] || why="${why:-$lost, and its script carried on without them}"
  count_end "$count" "$out" "$why"
  [ "$COUNT_LEFT" = 0 ] || [ "$code" != 0 ] || code=75
fi

# CIV-7571: the street background needs CARTO's key, which a cloud job doesn't have, so nobody reads its absence as a fault in the map.
[ ${#ports[@]} -eq 0 ] || echo "cloud job: map pictures from this job have no street background (CIV-7571)" >> "$out/output.txt"

# CIV-8059: a count from a dry run names the public agencies that run didn't build, so it never looks complete when it isn't.
for dry in tmp/dry-run/*/; do
  [ -d "${dry}change" ] && [ -x node_modules/.bin/tsx ] || continue
  said=$(node_modules/.bin/tsx scripts/audit/leftOutAgencies.ts "$dry" 2>/dev/null) || said="could not tell which agencies dry run $(basename "$dry") left out"
  echo "cloud job: $said" >> "$out/output.txt"
done

# What the job changed. A job that can't hand its files back failed, whatever its own exit code says.
{ git add -A . && git diff --cached --binary HEAD -- . ':(exclude)_cloud-job' ':(exclude)tmp/cloud-count' > "$out/changes.patch"; } \
  || { echo "cloud job: could not collect the changed files" >> "$out/output.txt"; [ "$code" = 0 ] && code=2; }
collect() {   # collect <from folder> <to folder> <find's start...>
  local from="$1" to="$2" f; shift 2
  while IFS= read -r -d '' f; do
    mkdir -p "$to/$(dirname "$f")" && cp "$from/$f" "$to/$f" \
      || { echo "cloud job: could not collect $f" >> "$out/output.txt"; [ "$code" = 0 ] && code=2; }
  done < <(cd "$from" && find "$@" -type f -newer "$marker" ! -path 'tmp/feeds/*' ! -path 'tmp/dry-run/*' ! -path 'tmp/also/*' ! -path 'tmp/cloud-count/*' ! -name '*.zip' -print0)
}
collect . "$out" tmp
[ ${#dirs[@]} -gt 0 ] && collect "$TMP_ROOT" "$out/scratch" "${dirs[@]}"
echo "$code" > "$out/exit-code.txt"
exit "$code"
