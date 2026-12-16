# CIV-5567: one paced wait for every script that polls GitHub for a cloud run (merge checks, worker checks). Before,
# each poll ran every 5-30 seconds with its errors sent to /dev/null, so a rate-limited call read as "no run yet" and
# kept polling: the API limit hit 0 of 5000 on 2026-12-14. Sourced by bash and zsh alike (merge-batch-lib.sh, and
# _tools/cloud-check.zsh behind run-checks.sh --cloud).
#
#   gh_poll_delay <seconds waited>  the pause before the next poll: GH_WAIT_FAST_SEC (30) for the first
#                                   GH_WAIT_FAST_FOR_SEC (120) seconds, then GH_WAIT_SLOW_SEC (120).
#   gh_poll <gh args...>            runs gh once and prints its output. When the call fails, it reads `gh api rate_limit`
#                                   (free: it counts against no limit) and, if the core limit is spent, sleeps until
#                                   its reset, then returns 1 so the caller polls again without counting the wait
#                                   against its own time limit (GH_WAIT_SLEPT holds the seconds slept). Never exits.
#   gh_poll_again <gh args...>      gh_poll for a call made once: after a wait for the reset, it is asked again.
#   gh_download <dir> <file> <gh run download args...>
#                                   downloads a run's artifact into <dir> and returns 0 once <file> is there and not
#                                   empty. A spent limit waits for its reset and tries again; any other failure is tried
#                                   GH_DOWNLOAD_TRIES (3) times, 10 seconds apart. CIV-6282: a finished merge check was
#                                   thrown away on 2026-12-16 because its result was asked for once, at the limit.
# GH_BIN (gh), GH_WAIT_SLEEP (sleep) and GH_WAIT_NOW (date +%s) can be swapped for tests.

gh_poll_delay() {
  local waited=${1:-0}
  if [ "$waited" -lt "${GH_WAIT_FAST_FOR_SEC:-120}" ]; then echo "${GH_WAIT_FAST_SEC:-30}"; else echo "${GH_WAIT_SLOW_SEC:-120}"; fi
}

gh_now() { if [ -n "${GH_WAIT_NOW:-}" ]; then $GH_WAIT_NOW; else date +%s; fi; }

gh_poll() {
  local out rc remaining reset now pause
  GH_WAIT_SLEPT=0
  out=$("${GH_BIN:-gh}" "$@" 2>/dev/null); rc=$?
  if [ "$rc" -eq 0 ]; then printf '%s\n' "$out"; return 0; fi
  read -r remaining reset <<<"$("${GH_BIN:-gh}" api rate_limit -q '"\(.resources.core.remaining) \(.resources.core.reset)"' 2>/dev/null)"
  if [ "${remaining:-1}" = 0 ] && [ -n "${reset:-}" ]; then
    now=$(gh_now)
    pause=$(( reset - now + 5 ))
    [ "$pause" -lt 5 ] && pause=5
    [ "$pause" -gt 3700 ] && pause=3700
    echo "GitHub API limit reached; waiting ${pause}s for it to reset." >&2
    ${GH_WAIT_SLEEP:-sleep} "$pause"
    GH_WAIT_SLEPT=$pause
  fi
  return 1
}

gh_poll_again() {
  gh_poll "$@" && return 0
  [ "${GH_WAIT_SLEPT:-0}" -gt 0 ] && gh_poll "$@"
}

gh_download() {
  local dir="$1" file="$2" tries=0 resets=0
  shift 2
  while :; do
    if gh_poll run download "$@" -D "$dir" >/dev/null && [ -s "$dir/$file" ]; then return 0; fi
    # Two resets are two hours: past that the caller is told there is no result.
    if [ "${GH_WAIT_SLEPT:-0}" -gt 0 ] && [ "$resets" -lt 2 ]; then resets=$((resets + 1)); continue; fi
    tries=$((tries + 1))
    [ "$tries" -ge "${GH_DOWNLOAD_TRIES:-3}" ] && return 1
    ${GH_WAIT_SLEEP:-sleep} 10
  done
}
