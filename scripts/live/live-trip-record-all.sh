#!/bin/bash
# CIV-5823: the trip record for several agencies in one job (live-trip-record.yml), one after another, each from an empty work folder.
#   AGENCIES=a,b,c DAYS=7 [BACKFILL=1] LIVE_DATA=<dir> bash scripts/live/live-trip-record-all.sh
# Public run log: counts only (#1811), so agencies are numbered, never named, and each step's own output stays in files that are
# not uploaded. BACKFILL=1 reads every kept day instead of the last DAYS, window by window, newest first
# (live-trip-record.ts windows). Any window failing fails the agency, so a green backfill has every kept day. A window with no
# recordings (exit 3) is fine only before the agency's first recording: with an older window saved or read, its days are lost (CIV-7302).
# One agency failing never stops the others; the exit code is 1 when any failed.
set -u
cd "$(dirname "$0")/../.."
IFS=',' read -r -a LIST <<< "${AGENCIES:?set AGENCIES}"
DATA="${LIVE_DATA:?set LIVE_DATA}"
DAYS="${DAYS:-7}"
failed=0
for i in "${!LIST[@]}"; do
  agency="${LIST[$i]}"; label="agency $((i + 1))/${#LIST[@]}"
  if [ "${BACKFILL:-0}" = "1" ]; then
    empty=0; seen=0; bad=0; saved=0
    while read -r through days; do
      if [ "$days" = saved ]; then
        code=0; saved=$((saved + 1))
      else
        rm -rf "$DATA"; mkdir -p "$DATA"
        LABEL="$label window $through" DAYS="$days" THROUGH="$through" LIVE_DATA="$DATA" bash scripts/live/live-trip-record.sh "$agency" < /dev/null
        code=$?
      fi
      if [ $code = 3 ]; then empty=1; continue; fi
      # Newest first: this window has recordings, so an empty one before it is a gap, not the time before the first recording.
      if [ $code != 0 ] || [ $empty = 1 ]; then bad=1; fi
      seen=1
    done < <(npx tsx scripts/live/live-trip-record.ts windows --slug "$agency")
    if [ $saved != 0 ]; then echo "$label: $saved windows already saved in full, not read again"; fi
    # No window saved or read at all is a failure too, never a green run.
    if [ $seen = 0 ] || [ $bad = 1 ]; then failed=$((failed + 1)); fi
  else
    rm -rf "$DATA"; mkdir -p "$DATA"
    LABEL="$label" DAYS="$DAYS" LIVE_DATA="$DATA" bash scripts/live/live-trip-record.sh "$agency" || failed=$((failed + 1))
  fi
done
echo "trip record: $failed of ${#LIST[@]} agencies failed"
[ "$failed" = 0 ]
