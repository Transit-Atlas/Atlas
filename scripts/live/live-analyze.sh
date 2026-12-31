#!/bin/bash
# Build the Live route analysis (schema v3) for one or more TTC routes from the local archive and timetable.
#   npm run live:analyze -- 505            one route, last 7 service dates
#   npm run live:analyze -- 505 510 --days 14
#   npm run live:analyze -- all            every TTC route in the timetable with archived positions (CIV-5248)
#   LIVE_ANALYZE_JOBS=3 npm run live:analyze -- all   three routes at a time (the weekly cloud run; needs bash 4.3+)
#   npm run live:analyze -- all --agency kingston --days 15   another archived agency (CIV-1686): every route in its archive
# Reads ../_live-data (archive/ = archived positions, gtfs/candidates/surface = the TTC surface timetable, or every folder under
# gtfs/candidates/surface-feeds/ when it exists: one timetable per feed, each service date uses the feed that covers it) and writes
# ../_live-data/out/ttc-<route>-segments.json, which the local API serves. Set LIVE_DATA to use another folder.
# Another agency (--agency <slug>) reads archive-<slug>/ (scripts/live/live-fetch-archive.ts --agency) and every timetable folder
# under gtfs/candidates/<slug>-feeds/ (scripts/live/live-gtfs-for-window.ts --agency), and writes out/<slug>-<route>-segments.json.
set -u
cd "$(dirname "$0")/../.."
DATA="${LIVE_DATA:-../_live-data}"
# LIVE_WINDOW_DAYS (shared/rules/live.ts); a shell script can't import it, so liveRules.test.ts checks this copy.
DAYS=7
AGENCY=ttc
ALL=0
ROUTES=()
while [ $# -gt 0 ]; do
  case "$1" in
    --days) DAYS="$2"; shift 2 ;;
    --agency) AGENCY="$2"; shift 2 ;;
    all) ALL=1; shift ;;
    *) ROUTES+=("$1"); shift ;;
  esac
done
[[ "$AGENCY" =~ ^[a-z0-9-]+$ ]] || { echo "live:analyze: bad --agency \"$AGENCY\"" >&2; exit 1; }
if [ "$AGENCY" = "ttc" ]; then
  ARCHIVE="$DATA/archive"
else
  ARCHIVE="$DATA/archive-$AGENCY"
  # No configured route list for other agencies: every route the archive holds positions for (<route>-<YYYY-MM-DD>.jsonl).
  if [ $ALL = 1 ] && [ -d "$ARCHIVE" ]; then
    while IFS= read -r r; do ROUTES+=("$r"); done < <(ls "$ARCHIVE" | sed -nE 's/^(.+)-[0-9]{4}-[0-9]{2}-[0-9]{2}\.jsonl$/\1/p' | sort -u)
  fi
fi
# CIV-5248: the TTC's "all" is listed below, once its timetable folders are found.
{ [ "$AGENCY" = "ttc" ] && [ $ALL = 1 ]; } || [ ${#ROUTES[@]} -gt 0 ] || { echo "live:analyze: give a route, e.g. npm run live:analyze -- 505 (or: all; for another agency, all needs positions in its archive folder)" >&2; exit 1; }
[ -d "$ARCHIVE" ] || { echo "live:analyze: no archive at $ARCHIVE. Set LIVE_DATA to the folder that holds archive/ and gtfs/." >&2; exit 1; }
if [ "$AGENCY" = "ttc" ]; then
  # One timetable folder, or several (a window that spans a feed change): every folder with a trips.txt under surface-feeds/.
  GTFS="$DATA/gtfs/candidates/surface"
  if [ -d "$DATA/gtfs/candidates/surface-feeds" ]; then
    FEEDS=()
    for d in "$DATA"/gtfs/candidates/surface-feeds/*/; do [ -f "${d}trips.txt" ] && FEEDS+=("${d%/}"); done
    if [ ${#FEEDS[@]} -gt 0 ]; then GTFS=$(IFS=,; echo "${FEEDS[*]}"); fi
  fi
  [ "$GTFS" != "$DATA/gtfs/candidates/surface" ] || [ -f "$DATA/gtfs/candidates/surface/trips.txt" ] || { echo "live:analyze: no timetable at $DATA/gtfs/candidates/surface (the TTC surface GTFS, trip numbers matching the live feed)." >&2; exit 1; }
else
  # The agency's own static timetables, one folder per feed (scripts/live/live-gtfs-for-window.ts --agency <slug>).
  FEEDS=()
  for d in "$DATA"/gtfs/candidates/"$AGENCY"-feeds/*/; do [ -f "${d}trips.txt" ] && FEEDS+=("${d%/}"); done
  [ ${#FEEDS[@]} -gt 0 ] || { echo "live:analyze: no timetable under $DATA/gtfs/candidates/$AGENCY-feeds/ (run scripts/live/live-gtfs-for-window.ts --agency $AGENCY)." >&2; exit 1; }
  GTFS=$(IFS=,; echo "${FEEDS[*]}")
fi
# CIV-5248 (Ryan, "1"): the TTC's "all" is every route in its timetable that the archive holds positions for
# (LIVE_ANALYSE_ALL_ROUTES), listed by scripts/live/live-analysis-routes.ts, not a typed list.
if [ "$AGENCY" = "ttc" ] && [ $ALL = 1 ]; then
  while IFS= read -r r; do ROUTES+=("$r"); done < <(npx tsx scripts/live/live-analysis-routes.ts --archive "$ARCHIVE" --gtfs "$GTFS") || true
  [ ${#ROUTES[@]} -gt 0 ] || { echo "live:analyze: no TTC route is both in the timetable and the archive" >&2; exit 1; }
fi
mkdir -p "$DATA/out" "$DATA/review"
JOBS="${LIVE_ANALYZE_JOBS:-1}"
FAILED="$DATA/review/analyze-failed.txt"
: > "$FAILED"
analyse_route() {
  local route="$1"
  ls "$ARCHIVE/$route-"*.jsonl >/dev/null 2>&1 || { echo "live:analyze: no archived positions for route $route in $ARCHIVE." >&2; echo "$route" >> "$FAILED"; return 1; }
  echo "live:analyze: route $route ..."
  local EXTRA=() SPOTS
  if [ "$AGENCY" = "ttc" ]; then
    # Some routes share a number with another service (506 runs streetcars and, in parallel, 506B replacement buses; 504
    # runs its streetcar diversion and 504C King replacement buses, CIV-1918): analyse the named service only.
    { [ "$route" = "506" ] || [ "$route" = "504" ]; } && EXTRA=(--exclude-headsign "replacement bus")
    # The 507M is a shuttle to Marine Parade, a separate service from the 507 Long Branch line.
    [ "$route" = "507" ] && EXTRA=(--separate-service "507M")
  else
    EXTRA=(--agency "$AGENCY")
  fi
  # CIV-4070: LIVE_SPEED=1 (Studio's cloud run) also writes the route's Speed file, <agency>-<route>-speed.json
  # (shared/liveSpeed.ts speedFileName). Off by default: the public Live report doesn't use it.
  [ "${LIVE_SPEED:-0}" = "1" ] && EXTRA+=(--speed-summary-out "$DATA/out/$AGENCY-$route-speed.json")
  # CIV-4173 trial: every counted stuck spot, tagged when it meets the red-light test, for review (review/ is the refresh
  # run's artifact; never published). One log line per route: spots, tagged, top signal.
  SPOTS="$DATA/review/stuck-spots-$route.json"
  [ "$AGENCY" = "ttc" ] || SPOTS="$DATA/review/stuck-spots-$AGENCY-$route.json"
  EXTRA+=(--stuck-spots-out "$SPOTS")
  # CIV-5823: LIVE_TRIP_RECORD=1 (the trip-record jobs) also writes the route's runs with their vehicle and the runs that matched
  # no timetable trip (<agency>-<route>-obs.json), which scripts/live/live-trip-record.ts keeps. Output only.
  [ "${LIVE_TRIP_RECORD:-0}" = "1" ] && EXTRA+=(--obs-out "$DATA/out/$AGENCY-$route-obs.json")
  # CIV-5248, CIV-6682: each route skips the agency summary rebuild; the summary is built once below, after the last route.
  # pipefail: a crash after the first log lines (a missing import, 2026-12-13) fails the route, not only grep finding nothing.
  ( set -o pipefail
    NODE_OPTIONS=--max-old-space-size=8192 npx tsx scripts/live/live-segment-delay.ts \
      --gtfs "$GTFS" --archive "$ARCHIVE" --route "$route" --days "$DAYS" ${EXTRA[@]+"${EXTRA[@]}"} \
      --out "$DATA/out/$AGENCY-$route-segments.json" --skip-agency-summary | grep -E "^(v3|dates|#1789|stuck-spots|timetables)" ) || { echo "$route" >> "$FAILED"; return 1; }
}
running=0
for route in "${ROUTES[@]}"; do
  if [ "$JOBS" -gt 1 ]; then
    analyse_route "$route" &
    running=$((running + 1))
    if [ $running -ge "$JOBS" ]; then wait -n; running=$((running - 1)); fi
  else
    analyse_route "$route"
  fi
done
wait
# Another agency's summary (its route names and ranking), from the routes that worked; the TTC's is built and checked at the end.
[ "$AGENCY" = "ttc" ] || LIVE_DATA="$DATA" npx tsx scripts/live/live-agency-summary.ts "$AGENCY" --gtfs "$GTFS" > /dev/null
# A core route (LIVE_TTC_FOLLOWED_ROUTES, kept for this gate since CIV-6088; the map now follows every analysed route)
# that fails fails the run, as before; any other route is left out and named, so one thin bus route can't stop the
# report (CIV-5248).
if [ -s "$FAILED" ]; then
  echo "live:analyze: routes left out (no analysis): $(sort -u "$FAILED" | tr '\n' ' ')" >&2
  if [ "$AGENCY" != "ttc" ] || [ $ALL = 0 ]; then exit 1; fi
  FOLLOWED=$(npx tsx scripts/live/live-analysis-routes.ts --followed) || exit 1
  for r in $(sort -u "$FAILED"); do
    if printf '%s\n' "$FOLLOWED" | grep -qx "$r"; then echo "live:analyze: core route $r failed" >&2; exit 1; fi
  done
fi
# The agency page (/apps/live/ttc) reads one summary of every route's analysis. Other agencies have no agency page.
[ "$AGENCY" = "ttc" ] || exit 0
# CIV-5681: the share is of the routes this run set out to analyse (Studio fetches only the followed ones).
npx tsx scripts/live/live-agency-summary.ts ttc --check-share --attempted "${#ROUTES[@]}" || exit 1
