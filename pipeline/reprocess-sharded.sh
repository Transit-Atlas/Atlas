#!/usr/bin/env bash
# Sharded reprocess (CIV-1110): REPROCESS_SHARDS processes (default 2), each reprocessing every
# n-th agency on its own core, then one merge that runs the release diff gate over the whole
# batch and, with --write, the R2 writes. The shards never write to R2. Arguments go to the merge
# (--write, --allow ...); the shards get the same arguments minus --write.
#
#   pipeline/reprocess-sharded.sh                 # dry run
#   pipeline/reprocess-sharded.sh --write --allow grt:mode-lost
#
# Each shard's peak memory (the process's maximum resident set size) and time are printed after
# the shards finish. REPROCESS_SHARD_HEAP_MB sets each shard's Node heap cap (default 6144); shard 1, which runs the
# heavy agencies first (HEAVY_SHARD_SLUGS in reprocessShards.ts, CIV-6650), gets REPROCESS_HEAVY_SHARD_HEAP_MB (default 6144).
#
# CIV-7106: 2 processes, not 3. GitHub lost its 16 GB machine partway through four dry runs on 2026-12-23 and 24. In a run that
# finished, the three shards peaked at 6.6, 5.6 and 5.0 GB (17 GB if they met), and nothing showed what was free. A line every
# REPROCESS_MEMORY_LOG_SECONDS (default 30) now gives the machine's free memory, each shard's and the agency it is on, as it
# happens, so a lost machine's log ends with them.
set -uo pipefail

shards="${REPROCESS_SHARDS:-2}"
heap="${REPROCESS_SHARD_HEAP_MB:-6144}"
heavy_heap="${REPROCESS_HEAVY_SHARD_HEAP_MB:-6144}"
[[ "$shards" =~ ^[1-4]$ ]] || { echo "REPROCESS_SHARDS must be 1-4, got: $shards"; exit 1; }
[[ "$heap" =~ ^[0-9]+$ ]] || { echo "REPROCESS_SHARD_HEAP_MB must be a number, got: $heap"; exit 1; }
[[ "$heavy_heap" =~ ^[0-9]+$ ]] || { echo "REPROCESS_HEAVY_SHARD_HEAP_MB must be a number, got: $heavy_heap"; exit 1; }

shard_args=()
for arg in "$@"; do [ "$arg" = "--write" ] || shard_args+=("$arg"); done

out=tmp/derived-reprocess
mem=tmp/reprocess-shards
# CIV-3176: Studio's buses-needed files the shards build in the same pass (pipeline/studioVehiclesFile.ts).
rm -rf "$out" "$mem" tmp/studio-vehicles
mkdir -p "$out" "$mem"

pids=()
for i in $(seq 1 "$shards"); do
  shard_heap=$heap; [ "$i" -eq 1 ] && shard_heap=$heavy_heap
  NODE_OPTIONS="--max-old-space-size=$shard_heap" \
    npx tsx pipeline/reprocess-derived-artifacts.ts --shard "$i/$shards" ${shard_args[@]+"${shard_args[@]}"} > "$mem/shard-$i.log" 2>&1 &
  pids+=($!)
done

# The free memory line (Linux only: it reads /proc).
memory_line() {
  local i pid kb line
  line="memory: $(awk '/^MemAvailable/ {a=$2} /^MemTotal/ {t=$2} END {printf "%d MB free of %d", a/1024, t/1024}' /proc/meminfo)"
  for i in $(seq 1 "$shards"); do
    kb=0
    # npx, tsx and the process they start: the whole tree under this shard.
    for pid in $(ps -eo pid=,ppid= | awk -v root="${pids[$((i - 1))]}" '{p[$1]=$2} END {for (x in p) {y=x; while (y != "" && y != root && y != 1 && y != 0) y=p[y]; if (y == root) print x}}'); do
      kb=$((kb + $(awk '/^VmRSS/ {print $2}' "/proc/$pid/status" 2>/dev/null || echo 0) + 0))
    done
    line="$line; shard $i $((kb / 1024)) MB on $(grep -oE '^[a-z0-9-]+: gtfs/' "$mem/shard-$i.log" 2>/dev/null | tail -1 | cut -d: -f1)"
  done
  echo "$(date -u +%H:%M:%S) $line"
}
watcher=
if [ -r /proc/meminfo ]; then
  (while sleep "${REPROCESS_MEMORY_LOG_SECONDS:-30}"; do memory_line; done) &
  watcher=$!
fi

status=0
for i in $(seq 1 "$shards"); do
  wait "${pids[$((i - 1))]}" || status=1
  echo "::group::Shard $i/$shards log"
  cat "$mem/shard-$i.log"
  echo "::endgroup::"
done

[ -z "$watcher" ] || kill "$watcher" 2>/dev/null
echo "Shard peak memory and time:"
grep -h "^Shard .* done:" "$mem"/shard-*.log || true
[ "$status" -eq 0 ] || echo "A shard exited with an error; the merge refuses to run without every shard's results."

# The merge fails closed when any shard left no results, so it always runs and decides.
npx tsx pipeline/reprocess-derived-artifacts.ts --merge-shards "$shards" "$@"
