#!/usr/bin/env bash
# CIV-5842: how many whole minutes the Mac slept since <start> (epoch seconds), printed only when it slept a minute or
# more; nothing otherwise, and nothing off a Mac. On Dec 20, 2026 the Mac slept 151 min on a flat battery and three jobs
# read as hung (b73, rev-5990, civ6300-shot).
#
# CIV-6713: pass the run's own <mark> and every stretch of sleep since then counts. The mark is the seconds the Mac has
# slept since it booted: the clock that runs through sleep less the one that stops. Without it only the kernel's last
# sleep and wake times are read (kern.sleeptime, kern.waketime), and a closed Mac's brief background wakes reset those:
# on Dec 21, 2026 a 110 min sleep would have read as 2.
#
#   mark=$(scripts/ops/mac-slept.sh --mark)              at the start of the run, e.g. "346440" (nothing off a Mac)
#   scripts/ops/mac-slept.sh <start-epoch> "$mark"       at its end, e.g. "110"
set -uo pipefail
start=${1:?usage: mac-slept.sh --mark | <start-epoch> [mark]}
# 4 is CLOCK_MONOTONIC_RAW (counts sleep), 8 is CLOCK_UPTIME_RAW (doesn't), from macOS's time.h.
asleep_total() {
  [[ $(uname) == Darwin ]] || return 0
  perl -MTime::HiRes=clock_gettime -e 'printf "%d\n", clock_gettime(4) - clock_gettime(8)' 2>/dev/null
}
if [[ $start == --mark ]]; then asleep_total; exit 0; fi

mark=${2:-}
now=${mark:+$(asleep_total)}
if [[ $mark =~ ^[0-9]+$ && $now =~ ^[0-9]+$ ]]; then
  minutes=$(( (now - mark) / 60 ))
  (( minutes >= 1 )) && echo "$minutes"
  exit 0
fi

secs() { sysctl -n "$1" 2>/dev/null | sed -n 's/.*sec = \([0-9]*\),.*/\1/p'; }
slept=$(secs kern.sleeptime); woke=$(secs kern.waketime)
[[ -n $slept && -n $woke ]] || exit 0
(( woke > slept && woke > start )) || exit 0
from=$(( slept > start ? slept : start ))
minutes=$(( (woke - from) / 60 ))
(( minutes >= 1 )) && echo "$minutes"
exit 0
