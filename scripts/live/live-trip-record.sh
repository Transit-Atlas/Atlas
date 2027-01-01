#!/bin/bash
# CIV-5823: one agency's lasting trip record, start to end (the daily live-trip-record.yml runs it for every agency but the TTC;
# live-report-refresh.yml builds the TTC's from the analysis it has already done and does not use this).
#   DAYS=15 [THROUGH=2026-11-10] [LIVE_DATA=<dir>] bash scripts/live/live-trip-record.sh <agency>
# Fetches the archive for the window, gets each date's timetable, analyses every route with LIVE_TRIP_RECORD=1, then builds the
# gzipped files (scripts/live/live-trip-record.ts build) and hands them to `upload`, which writes only while
# LIVE_TRIP_RECORD_WRITES is on. THROUGH (a service date) makes a backfill window ending on that date instead of yesterday: the
# archive folders from the window's first date to the day after THROUGH are fetched (v1 positions/ for days before the recorder),
# and every date up to THROUGH is recorded.
# Each step's output goes to a file under $LIVE_DATA/review/, and this prints one line per step and no names: the public run log
# shows counts only (#1811), and the files are never uploaded. A failed step's agency and reason go to $TRIP_RECORD_REASONS, for the private alert,
# and a saved day with a route set aside to $TRIP_RECORD_NOTES, for a private note (CIV-7602).
# CIV-8098: a day that fails its timetable check is never saved, but the days that pass are. The script then still fails, and each such day goes to
# $TRIP_RECORD_UNSAVED, for a private note of its own.
set -u
cd "$(dirname "$0")/../.."
AGENCY="${1:?usage: live-trip-record.sh <agency>}"
[[ "$AGENCY" =~ ^[a-z0-9-]+$ ]] || { echo "bad agency" >&2; exit 2; }
DAYS="${DAYS:-15}"
DATA="${LIVE_DATA:?set LIVE_DATA}"
export LIVE_DATA="$DATA"
REVIEW="$DATA/review"; mkdir -p "$REVIEW" "$DATA/out"
LABEL="${LABEL:-agency}"
if [ "$AGENCY" = "ttc" ]; then ARCHIVE="$DATA/archive"; FEEDS_DIR="$DATA/gtfs/candidates/surface-feeds"; else ARCHIVE="$DATA/archive-$AGENCY"; FEEDS_DIR="$DATA/gtfs/candidates/$AGENCY-feeds"; fi

step() { # name, command...
  local name="$1"; shift
  if "$@" > "$REVIEW/$name.log" 2>&1; then echo "$LABEL: $name ok"; else echo "$LABEL: $name FAILED (exit $?)"; npx tsx scripts/live/tripRecordFailure.ts --slug "$AGENCY" --step "$name" --review "$REVIEW" --label "$LABEL"; return 1; fi
}

if [ -n "${THROUGH:-}" ]; then
  FIRST=$(date -u -d "$THROUGH -$((DAYS - 1)) days" +%F); NEXT=$(date -u -d "$THROUGH +1 day" +%F)
  FETCH=(--from "$FIRST" --to "$NEXT"); GTFS_EXTRA=(--through "$THROUGH"); ANALYSE_DAYS=$((DAYS + 1)); BUILD_EXTRA=(--through "$THROUGH")
else
  FETCH=(--days "$DAYS"); GTFS_EXTRA=(); ANALYSE_DAYS="$DAYS"; BUILD_EXTRA=()
fi

step fetch npx tsx scripts/live/live-fetch-archive.ts "${FETCH[@]}" --out "$ARCHIVE" --agency "$AGENCY" --routes all --prune --report "$REVIEW/fetch.json" || exit 1
# Exit 3: a backfill window with no recording at all (it ends before the agency's first one), so there is nothing to record.
if [ -n "${THROUGH:-}" ] && node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).days.every(d => d.snapshots === 0 && !d.skipped) ? 0 : 1)' "$REVIEW/fetch.json"; then
  echo "$LABEL: no recordings in this window"; exit 3
fi
if [ "$AGENCY" = "ttc" ]; then
  step timetable npx tsx scripts/live/live-gtfs-for-window.ts --days "$DAYS" "${GTFS_EXTRA[@]}" --feeds-dir "$FEEDS_DIR" --surface "$DATA/gtfs/candidates/surface" --archive "$ARCHIVE" --report "$REVIEW/timetable-match.json" || exit 1
else
  step timetable npx tsx scripts/live/live-gtfs-for-window.ts --agency "$AGENCY" --days "$DAYS" "${GTFS_EXTRA[@]}" --feeds-dir "$FEEDS_DIR" --archive "$ARCHIVE" --set-routes-aside 1 --leave-days-out 1 --report "$REVIEW/timetable-match.json" || exit 1
fi
UNSAVED=0
if node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).days.some(d => d.problem) ? 0 : 1)' "$REVIEW/timetable-match.json"; then
  UNSAVED=1; echo "$LABEL: timetable FAILED for some days, which are not saved"
  npx tsx scripts/live/tripRecordFailure.ts --slug "$AGENCY" --step timetable --review "$REVIEW" --label "$LABEL"
  # A replacement compares whole windows (live-trip-replace.yml), so it stops here.
  [ -z "${TRIP_RECORD_AGAIN:-}" ] || exit 1
fi
rm -f "$DATA"/out/"$AGENCY"-*-obs.json
LIVE_SET_ASIDE_REPORT="$REVIEW/timetable-match.json" LIVE_TRIP_RECORD=1 LIVE_ANALYZE_JOBS="${LIVE_ANALYZE_JOBS:-$([ "$AGENCY" = ttc ] && echo 3 || echo 1)}" step analyse bash scripts/live/live-analyze.sh all --agency "$AGENCY" --days "$ANALYSE_DAYS" || exit 1
step build npx tsx scripts/live/live-trip-record.ts build --slug "$AGENCY" --obs "$DATA/out" --out "$DATA/trips-out" --fetch "$REVIEW/fetch.json" --failed "$REVIEW/analyze-failed.txt" --match "$REVIEW/timetable-match.json" --notes "$REVIEW/set-aside-notes.txt" "${BUILD_EXTRA[@]}" ${TRIP_RECORD_AGAIN:+--again true} || exit 1
# The counts and sizes are the only output of build that is safe to print (no agency name).
tail -n 1 "$REVIEW/build.log" | sed -E 's/^trip record [a-z0-9-]+:/trip record:/'
# TRIP_RECORD_AGAIN=1 (live-trip-replace.yml, CIV-7398): the days are built whether saved or not, and nothing is uploaded here.
[ -z "${TRIP_RECORD_AGAIN:-}" ] || exit 0
step upload npx tsx scripts/live/live-trip-record.ts upload --slug "$AGENCY" --from "$DATA/trips-out" || exit 1
# Only now are the days saved, for good: the private note says which had a route set aside.
[ -z "${TRIP_RECORD_NOTES:-}" ] || cat "$REVIEW/set-aside-notes.txt" >> "$TRIP_RECORD_NOTES"
tail -n 1 "$REVIEW/upload.log" | sed -E 's/^trip record [a-z0-9-]+:/trip record:/'
# The saved days are saved; the run still fails for the ones that are not.
[ "$UNSAVED" = 0 ]
