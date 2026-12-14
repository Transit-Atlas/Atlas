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
