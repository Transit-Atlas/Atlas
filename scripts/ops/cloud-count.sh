#!/usr/bin/env bash
# CIV-7308: a cloud job's long count (countEach.ts), before and after the job. Sourced by cloud-job.sh.
#   count_begin <key>            sets COUNT_DIR. An earlier run's results came in the snapshot at tmp/cloud-count/<key>/. They are
#                                kept only when the map's data and the feeds are still the ones they were made from.
#   count_end <key> <out> <why>  says how far the count got and hands its results back; <why> isn't empty when they can't be used.
#                                Sets COUNT_LEFT to how many items are unfinished (0 when the job had no such count).
# <out>/count.txt, for the Mac (cloud-job.zsh): "<done> <all> <done by this run>", or "discard <why>".

count_stamp() {   # which data this job reads: the live release's pointer, and the feeds it was given
  if [ -n "${ATLAS_CLOUD_DATA:-}" ]; then curl -sf --max-time 60 -H 'cache-control: no-cache' "$ATLAS_CLOUD_DATA/atlas/release.json" || return 1; fi
  if [ -d tmp/feeds ]; then (cd tmp/feeds && find . -type f | sort | while IFS= read -r f; do echo "$f $(git hash-object "$f")"; done); fi
  return 0
}
count_saved() { find "$COUNT_DIR" -name '*.json.gz' 2>/dev/null | wc -l | tr -d ' '; }

count_begin() {
  COUNT_DIR="$PWD/tmp/cloud-count/$1" COUNT_NOTE=""
  mkdir -p "$COUNT_DIR"
  COUNT_STAMP=$(count_stamp | git hash-object --stdin; exit "${PIPESTATUS[0]}") || COUNT_STAMP=unknown
  local before; before=$(count_saved)
  if [ "$before" -gt 0 ] && { [ "$COUNT_STAMP" = unknown ] || [ "$(cat "$COUNT_DIR/stamp" 2>/dev/null)" != "$COUNT_STAMP" ]; }; then
    COUNT_NOTE="The map's data or a feed has changed since the earlier run, so its $before finished results were dropped and this run started again."
    rm -rf "$COUNT_DIR"; mkdir -p "$COUNT_DIR"
  fi
  echo "$COUNT_STAMP" > "$COUNT_DIR/stamp"
  COUNT_BEFORE=$(count_saved)
}

count_end() {
  local key="$1" out="$2" why="$3" plan item all=0 ready=0 left=() note stamp
  COUNT_LEFT=0
  find "$COUNT_DIR" -type f -name '.*' -delete   # a result it was still writing when it was stopped
  for plan in "$COUNT_DIR"/*/plan.txt; do
    [ -f "$plan" ] || continue
    while IFS= read -r item; do
      all=$((all + 1))
      if [ -f "$(dirname "$plan")/$item.json.gz" ]; then ready=$((ready + 1)); else left+=("$item"); fi
    done < "$plan"
  done
  [ "$all" -gt 0 ] || return 0
  COUNT_LEFT=${#left[@]}
  stamp=$(count_stamp | git hash-object --stdin; exit "${PIPESTATUS[0]}") || stamp=unknown
  [ -n "$why" ] || { [ "$COUNT_STAMP" != unknown ] && [ "$stamp" = "$COUNT_STAMP" ]; } || why="the map's data changed while it ran, or couldn't be checked"
  if [ "$COUNT_LEFT" -gt 0 ]; then
    note="COUNT NOT FINISHED: $ready of $all done, $COUNT_LEFT not done. Any figure below is from a part, not the whole."
    note+=$'\n'"Not done: ${left[*]:0:20}$([ "$COUNT_LEFT" -le 20 ] || echo " and $((COUNT_LEFT - 20)) more")"
    [ -n "$why" ] || note+=$'\n'"What is done is saved. The same command again, from the same folder within a day, carries on from here."
  else
    note="Count finished: $all of $all done, $((ready - COUNT_BEFORE)) by this run and $COUNT_BEFORE by an earlier one."
  fi
  [ -z "$COUNT_NOTE" ] || note+=$'\n'"$COUNT_NOTE"
  if [ -n "$why" ]; then
    note+=$'\n'"Its results were not kept: $why."
    echo "discard $why" > "$out/count.txt"
    rm -rf "$COUNT_DIR"
  else
    echo "$ready $all $((ready - COUNT_BEFORE))" > "$out/count.txt"
    mkdir -p "$out/tmp/cloud-count" && rm -rf "$out/tmp/cloud-count/$key" && cp -R "$COUNT_DIR" "$out/tmp/cloud-count/$key" \
      || { echo "cloud job: could not collect the count's results" >> "$out/output.txt"; }
  fi
  # First, so nobody reads a part's figures before the line that says they are one.
  { echo "$note"; echo; cat "$out/output.txt"; } > "$out/output.new" && mv "$out/output.new" "$out/output.txt"
}
