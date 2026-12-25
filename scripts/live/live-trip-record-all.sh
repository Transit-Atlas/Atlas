#!/bin/bash
# CIV-5823: the trip record for several agencies in one job (live-trip-record.yml), one after another, each from an empty work folder.
#   AGENCIES=a,b,c DAYS=7 [BACKFILL=1] LIVE_DATA=<dir> bash scripts/live/live-trip-record-all.sh
# Public run log: counts only (#1811), so agencies are numbered, never named, and each step's own output stays in files that are
# not uploaded. BACKFILL=1 reads every kept day instead of the last DAYS, window by window, newest first
# (live-trip-record.ts windows). Any window failing fails the agency, so a green backfill has every kept day; a window before the
# agency's first recording (exit 3) is not a failure, unless it is the newest one. One agency failing never stops the others; the exit code is 1 when any failed.
set -u
cd "$(dirname "$0")/../.."
IFS=',' read -r -a LIST <<< "${AGENCIES:?set AGENCIES}"
DATA="${LIVE_DATA:?set LIVE_DATA}"
DAYS="${DAYS:-7}"
failed=0
for i in "${!LIST[@]}"; do
  agency="${LIST[$i]}"; label="agency $((i + 1))/${#LIST[@]}"
  if [ "${BACKFILL:-0}" = "1" ]; then
    first=1; bad=0
    while read -r through days; do
      # Windows already saved in full are not read again: the newest one is then not among these.
      if [ "$through" = saved ]; then first=0; echo "$label: $days windows already saved in full, not read again"; continue; fi
      rm -rf "$DATA"; mkdir -p "$DATA"
      LABEL="$label window $through" DAYS="$days" THROUGH="$through" LIVE_DATA="$DATA" bash scripts/live/live-trip-record.sh "$agency" < /dev/null
      code=$?
      if [ $code != 0 ] && { [ $code != 3 ] || [ $first = 1 ]; }; then bad=1; fi
      first=0
    done < <(npx tsx scripts/live/live-trip-record.ts windows --slug "$agency")
    # No window read at all is a failure too, never a green run.
    if [ $first = 1 ] || [ $bad = 1 ]; then failed=$((failed + 1)); fi
  else
    rm -rf "$DATA"; mkdir -p "$DATA"
    LABEL="$label" DAYS="$DAYS" LIVE_DATA="$DATA" bash scripts/live/live-trip-record.sh "$agency" || failed=$((failed + 1))
  fi
done
echo "trip record: $failed of ${#LIST[@]} agencies failed"
[ "$failed" = 0 ]
