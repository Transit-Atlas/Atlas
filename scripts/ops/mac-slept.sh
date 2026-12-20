#!/usr/bin/env bash
# CIV-5842: how many whole minutes the Mac slept since <start> (epoch seconds), printed only when it slept a minute or
# more; nothing otherwise, and nothing off a Mac. Reads the kernel's last sleep and wake times (kern.sleeptime,
# kern.waketime): instant, unlike the pmset log (7 s), and it covers the latest sleep, the one that holds up a running
# job. On Dec 20, 2026 the Mac slept 151 min on a flat battery and three jobs read as hung (b73, rev-5990, civ6300-shot).
#
#   scripts/ops/mac-slept.sh <start-epoch>      e.g. "151"
set -uo pipefail
start=${1:?usage: mac-slept.sh <start-epoch>}
secs() { sysctl -n "$1" 2>/dev/null | sed -n 's/.*sec = \([0-9]*\),.*/\1/p'; }
slept=$(secs kern.sleeptime); woke=$(secs kern.waketime)
[[ -n $slept && -n $woke ]] || exit 0
(( woke > slept && woke > start )) || exit 0
from=$(( slept > start ? slept : start ))
minutes=$(( (woke - from) / 60 ))
(( minutes >= 1 )) && echo "$minutes"
exit 0
