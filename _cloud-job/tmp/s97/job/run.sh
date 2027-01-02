#!/bin/bash
# The timetables of the named agencies, built for the week of January 4 from the files the run read; then the count on those.
R=$PWD; A=$R/tmp/also/fe05033cf643e49e0ebb03736b57c35c6e2c21f8; mkdir -p /tmp/bb /tmp/s97/o; export NODE_OPTIONS="$NODE_OPTIONS --max-old-space-size=7000"
L=$(ls tmp/feeds/*.zip | sed 's#.*/##; s#\.zip$##' | grep -v -- '--supplemental-'); echo "$L" | xargs -P 2 -I{} sh -c 'timeout 1200 npx tsx /tmp/s97/job/b.mts '$R' {} /tmp/bb > /tmp/bb/{}.log 2>&1 || echo "BUILD FAILED {}: $(tail -3 /tmp/bb/{}.log | tr "\n" " " | cut -c1-300)"'
rm -f /tmp/bb/*-stop-edges.json; [ -e $A/node_modules ] || ln -s $R/node_modules $A/node_modules
export NODE_OPTIONS="$NODE_OPTIONS --max-old-space-size=12000"; npx tsx /tmp/s97/job/n3.mts $A $R/tmp/dry-run/53171351295/change /tmp/s97/o b$1 "$(echo $L | tr ' ' ',')"
