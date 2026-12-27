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
#   gh_checks_done <run id>         0 once every job of a run but its last, delete-tag, has ended: its result is there, and
#                                   delete-tag can wait many minutes for a runner (22 on 2026-12-25, CIV-7357). GitHub lists
#                                   a job only when the jobs before it have ended, so a run without delete-tag in its list
#                                   isn't done, even when every job listed is.
#   gh_groups_done <run id>         0 once a merge check's four check groups have all ended, passed or not (CIV-7655).
#   gh_read <gh args...>            runs gh for a read, on Atlas's own GitHub app when this Mac has its key, so another
#                                   project using up the account's limit can't stop Atlas's checks (CIV-6288). Without a
#                                   key, or when the app's call fails, it runs on the normal sign-in. The app can only
#                                   read, so pushes, issues and tag deletes never come through here.
#   gh_timed <command...>           runs a gh call, stopped after GH_CALL_SEC (120) seconds, so one that hangs (a dead
#                                   connection after the Mac slept) fails and is asked again instead of holding the wait (CIV-6704).
#   gh_pause <seconds>              sleeps between polls, and adds to GH_ASLEEP_SEC any time the clock jumped past it by a
#                                   minute or more: the Mac was asleep (a sleep's own count stops while the Mac does).
#                                   It sleeps 15 seconds at a time and returns at once after such a jump, so the caller
#                                   asks for the run's state as soon as the Mac is awake, not at the end of the old pause.
#   gh_asleep_note                  says how long that was in all, or nothing (CIV-6704: a run that ended while the lid was
#                                   closed for 1h50m read as a wait that noticed it 1h40m late).
# The key is one keychain item, GH_APP_ITEM (atlas-github-app): "<app id> <installation id> <the .pem file in base64>".
# No value is ever printed or put on a command line.
# GH_BIN (gh), GH_WAIT_SLEEP (sleep) and GH_WAIT_NOW (date +%s) can be swapped for tests.

gh_poll_delay() {
  local waited=${1:-0}
  if [ "$waited" -lt "${GH_WAIT_FAST_FOR_SEC:-120}" ]; then echo "${GH_WAIT_FAST_SEC:-30}"; else echo "${GH_WAIT_SLOW_SEC:-120}"; fi
}

gh_now() { if [ -n "${GH_WAIT_NOW:-}" ]; then $GH_WAIT_NOW; else date +%s; fi; }

gh_b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

# Prints the app's one-hour token, or nothing. It is kept in the keychain until five minutes before it ends.
gh_app_token() {
  local item="${GH_APP_ITEM:-atlas-github-app}" sec="${GH_SECURITY_BIN:-security}" now saved app install pem unsigned sig token
  [ -z "${GITHUB_ACTIONS:-}" ] && command -v "$sec" >/dev/null 2>&1 || return 0
  now=$(gh_now)
  saved=$("$sec" find-generic-password -s "$item-token" -w 2>/dev/null)
  if [ -n "$saved" ] && [ "${saved%% *}" -gt "$now" ] 2>/dev/null; then printf '%s' "${saved#* }"; return 0; fi
  read -r app install pem <<<"$("$sec" find-generic-password -s "$item" -w 2>/dev/null)"
  [ -n "${pem:-}" ] || return 0
  unsigned="$(printf '{"alg":"RS256","typ":"JWT"}' | gh_b64url).$(printf '{"iat":%s,"exp":%s,"iss":"%s"}' $((now - 60)) $((now + 540)) "$app" | gh_b64url)"
  sig=$(printf '%s' "$unsigned" | openssl dgst -sha256 -sign <(printf '%s' "$pem" | openssl base64 -d -A) 2>/dev/null | gh_b64url)
  [ -n "$sig" ] || return 0
  token=$(printf 'header = "Authorization: Bearer %s"\n' "$unsigned.$sig" | "${GH_CURL_BIN:-curl}" -s --max-time 20 -X POST -H 'Accept: application/vnd.github+json' -K - \
    "https://api.github.com/app/installations/$install/access_tokens" | sed -n 's/.*"token": *"\([^"]*\)".*/\1/p' | head -1)
  [ -n "$token" ] || return 0
  printf 'add-generic-password -U -a atlas -s %s -w "%s"\n' "$item-token" "$((now + 3300)) $token" | "$sec" -i >/dev/null 2>&1
  printf '%s' "$token"
}

# perl watches the call because macOS has no `timeout`, and gh ignores a plain alarm signal.
gh_timed() {
  perl -e 'my $t = shift; my $p = fork; if (!$p) { exec @ARGV or exit 127 } $SIG{ALRM} = sub { kill 9, $p }; alarm $t; waitpid $p, 0; exit($? & 127 ? 124 : $? >> 8)' "${GH_CALL_SEC:-120}" "$@"
}

GH_ASLEEP_SEC=0
gh_pause() {
  local left=$1 part from over
  while :; do
    part=$left; if [ "$part" -gt 15 ]; then part=15; fi
    from=$(gh_now)
    ${GH_WAIT_SLEEP:-sleep} "$part"
    over=$(( $(gh_now) - from - part ))
    if [ "$over" -ge 60 ]; then GH_ASLEEP_SEC=$((GH_ASLEEP_SEC + over)); return 0; fi
    left=$((left - part))
    if [ "$left" -le 0 ]; then return 0; fi
  done
}
gh_asleep_note() {
  if [ "$GH_ASLEEP_SEC" -ge 60 ]; then echo "The Mac was asleep for $((GH_ASLEEP_SEC / 60)) min of this wait; the cloud run went on without it."; fi
}

gh_read() {
  local token out
  token=$(gh_app_token)
  # Held until it has worked, so a call that fails halfway leaves nothing in front of the second one's output.
  if [ -n "$token" ] && out=$(GH_TOKEN="$token" gh_timed "${GH_BIN:-gh}" "$@" 2>/dev/null); then printf '%s\n' "$out"; return 0; fi
  gh_timed "${GH_BIN:-gh}" "$@"
}

gh_poll() {
  local out rc remaining reset now pause
  GH_WAIT_SLEPT=0
  out=$(gh_read "$@" 2>/dev/null); rc=$?
  if [ "$rc" -eq 0 ]; then printf '%s\n' "$out"; return 0; fi
  read -r remaining reset <<<"$(gh_timed "${GH_BIN:-gh}" api rate_limit -q '"\(.resources.core.remaining) \(.resources.core.reset)"' 2>/dev/null)"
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

gh_checks_done() {
  [ "$(gh_poll api "repos/{owner}/{repo}/actions/runs/$1/jobs?per_page=100" \
    -q '[.jobs[] | select(.name != "delete-tag")] as $checks | ($checks | length) > 0 and ($checks | length) < (.jobs | length) and all($checks[]; .status == "completed")')" = true ]
}

gh_groups_done() {
  [ "$(gh_poll api "repos/{owner}/{repo}/actions/runs/$1/jobs?per_page=100" \
    -q '[.jobs[] | select(.name | test("^Check (types|static|tests|build)$"))] | length == 4 and all(.[]; .status == "completed")')" = true ]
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
