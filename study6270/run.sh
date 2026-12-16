#!/usr/bin/env bash
# Study CIV-6270: one agency, five runs of the real refresh in no-write mode.
set -uo pipefail
LABEL="agency $1"; SLUG="$(sed -n "$1p" "$GITHUB_WORKSPACE/new/study6270/list.txt")"; NEW="$GITHUB_WORKSPACE/new"; OLD="$GITHUB_WORKSPACE/old"; W="$RUNNER_TEMP/w"; mkdir -p "$W/cache" "$W/bin"
if [ "$1" = 8 ]; then cd "$NEW" && npx tsx study6270/extra.ts "$SLUG" "$W" && python3 -I study6270/cmp.py "$W/old.zip" "$W/new.zip" | cut -c1-420; exit; fi
CFG="$NEW/config/agencies/$SLUG.json"
START="$(jq -r .heldFeedStart "$CFG")"
[ "$START" = "$(jq -r .heldFeedStart "$OLD/config/agencies/$SLUG.json")" ] || { echo "start dates differ"; exit 1; }
ON="${START:0:4}-${START:4:2}-${START:6:2}"; BEFORE="$(date -u -d "$ON -1 day" +%F)"
export STUDY_URLS="$(jq -r '[.feedUrl, .mdbFeedUrl, (.feedFallbackUrls // [])[]] | map(select(. != null)) | join(" ")' "$CFG")"
export STUDY_CACHE="$W/cache"
printf '#!/bin/sh\necho "curl: (22) blocked for the test" >&2\nexit 22\n' > "$W/bin/curl"; chmod +x "$W/bin/curl"
(cd "$NEW" && npx tsx study6270/kept.ts "$SLUG" "$W/kept.zip" "$LABEL") || exit 1
go() { # name, code folder, date, download mode
  local name="$1" dir="$2" day="$3" mode="$4" path="$PATH"
  [ "$mode" = block ] && path="$W/bin:$PATH"
  ( cd "$dir" && git reset -q --hard && cp "$W/index-$(basename "$dir").json" public/data/index.json
    export STUDY_NOW="${day}T15:00:00Z" STUDY_DOWNLOAD="$mode" STUDY_OUT="$W/$name" ATLAS_NO_WRITE=1
    export STUDY_OFFSET="$(( ( $(date -u -d "$STUDY_NOW" +%s) - $(date -u +%s) ) * 1000 ))" ATLAS_RUN_AT="$STUDY_NOW"
    export GITHUB_STEP_SUMMARY="$W/$name.md" NODE_OPTIONS="--max-old-space-size=12288 --import file://$NEW/study6270/preload.mjs"
    PATH="$path" npx tsx pipeline/refresh.ts "$SLUG" > "$W/$name.log" 2>&1; echo "exit $?" >> "$W/$name.log"
    cp "config/agencies/$SLUG.json" "$W/$name.json" )
  echo "RESULT $LABEL: $name ($day): $(tail -1 "$W/$name.log"); source $(jq -r '.lastFeedSourceKind // "-"' "$W/$name.json"), timetable from $(jq -r '.lastFeedStart // "-"' "$W/$name.json") to $(jq -r .lastFeedExpiry "$W/$name.json"), status $(jq -r .feedRefreshStatus "$W/$name.json"), still set aside: $(jq -r '.heldFeedStart // "no"' "$W/$name.json"), refused by the checks: $(jq -r 'if .refusedFeedSha256 then "yes" else "no" end' "$W/$name.json"); report names the copy: $(grep -q "Used the copy Atlas kept" "$W/$name.md" 2>/dev/null && grep -q "$SLUG: timetable that started $START" "$W/$name.md" && echo yes || echo no)"
  grep -aE " $SLUG: [a-z-]+ - |^  Blocked:" "$W/$name.log" | sort -u | head -8 | sed "s/$SLUG/$LABEL/g" | sed -E "s/[Rr]outes? [A-Za-z0-9]+/a route/g" | cut -c1-260
  grep -E "^ +$SLUG +\.\.\. |using the copy|no copy was kept|could not read the copy|Error:" "$W/$name.log" | head -5 | sed "s/$SLUG/$LABEL/g" | cut -c1-260
}
for d in "$NEW" "$OLD"; do cp "$d/public/data/index.json" "$W/index-$(basename "$d").json"; done
go blocked-on-start "$NEW" "$ON" block
go blocked-day-before "$NEW" "$BEFORE" block
go works-new-code "$NEW" "$ON" cache
go works-todays-code "$OLD" "$ON" cache
go kept-file-served-todays-code "$OLD" "$ON" "file:$W/kept.zip"
python3 -I "$NEW/study6270/compare.py" "blocked, kept copy vs today's code given that same file" "$W/blocked-on-start" "$W/kept-file-served-todays-code" "$W/blocked-on-start.json" "$W/kept-file-served-todays-code.json" "$LABEL"
python3 -I "$NEW/study6270/compare.py" "download works, new vs today's code" "$W/works-new-code" "$W/works-todays-code" "$W/works-new-code.json" "$W/works-todays-code.json" "$LABEL"
for f in "$W"/cache/*.zip; do [ -f "$f" ] && echo "RESULT $LABEL: file served now $(sha256sum "$f" | cut -c1-16)"; done
# The daily check on the start date, with the download refused.
for d in "$NEW" "$OLD"; do
  ( cd "$d" && git reset -q --hard && jq --arg s "$SLUG" '{agencies: [.agencies[] | select(.slug == $s)]}' "$W/index-$(basename "$d").json" > "$W/one.json"
    export STUDY_NOW="${ON}T15:00:00Z" STUDY_DOWNLOAD=block; export STUDY_OFFSET="$(( ( $(date -u -d "$STUDY_NOW" +%s) - $(date -u +%s) ) * 1000 ))"
    echo "RESULT $LABEL: daily check, refused, $(basename "$d") code starts a refresh for: $(PATH="$W/bin:$PATH" NODE_OPTIONS="--import file://$NEW/study6270/preload.mjs" npx tsx scripts/audit/check-expiring-feeds.ts --days 7 --index "$W/one.json" 2>/dev/null | tail -1 | sed "s/$SLUG/it/; s/^\$/nothing/")" )
done
