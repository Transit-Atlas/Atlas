# shellcheck shell=bash
# CIV-6662: merge-ready.sh's one-run-at-a-time lock (a folder made with mkdir, holding the run's pid). Sourced, not run.
#
#   take_merge_lock <lock folder>    0 when this run now holds the lock, 1 when another run does
#
# A lock left by a run that died is cleared and taken. Two runs can both find the same dead pid, so the clearing happens
# under a kernel file lock (flock on <lock folder>.clearing), and the pid is read again there: the second run then sees
# the first one's live pid and refuses, instead of deleting its lock. The kernel drops that file lock when its holder
# exits, so a crash can't leave it stuck. perl takes it because macOS has no flock command.
merge_lock_dead() {
  local holder
  holder="$(cat "$1/pid" 2>/dev/null)"
  [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null
}
take_merge_lock() {
  local lock="$1"
  if mkdir "$lock" 2>/dev/null; then echo $$ > "$lock/pid"; return 0; fi
  merge_lock_dead "$lock" || return 1
  # The pid ($$: this run's, not the subshell's) goes in before the file lock is let go, so the next run reads a live one.
  (
    perl -MFcntl=:flock -e 'open(my $f, ">&=", 9) or exit 1; flock($f, LOCK_EX) or exit 1' && merge_lock_dead "$lock" || exit 1
    rm -rf "$lock"
    mkdir "$lock" 2>/dev/null && echo $$ > "$lock/pid"
  ) 9> "$lock.clearing"
}
