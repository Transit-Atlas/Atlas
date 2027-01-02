#!/usr/bin/env bash
# CIV-7562: runs a cloud job (run-heavy.sh --cloud, cloud-job.zsh) and fails it when anything in it tried to read the public data
# address, which answers GitHub's machines with a bot check. Reads belong on the runner's own copy (ATLAS_CLOUD_DATA). A job
# that missed its data found every agency "missing", reported 0 changes and ended with exit 0 (December 25).
#
#   cloud-data-guard.sh <tsx|node|python3|bash> <script> [args...]
#
# How: the address points at this machine, where a listener notes each try and hangs up. So curl, Python, a browser and a
# script that lost NODE_OPTIONS are all caught, whatever they do with the error. Nothing here ever runs on the Mac.
set -uo pipefail
HOST=data.transitatlas.fyi
GUARD_DIR="${CLOUD_GUARD_DIR:-$(mktemp -d)}"   # cloud-job.sh names one, to read its tries when the job is stopped at the limit (CIV-7308)
refuse() { echo "cloud job: $1" >&2; exit 2; }
[ "${GITHUB_ACTIONS:-}" = true ] || [ -n "${GUARD_TEST_PORT:-}" ] || refuse "cloud-data-guard.sh is only for GitHub's machines"
case "${1:-}" in tsx) shift; set -- npx tsx "$@" ;; node|python3|bash) ;; *) refuse "can't run '${1:-}'" ;; esac

cat > "$GUARD_DIR/listen.py" <<'PY'
import socket, sys
server = socket.create_server(('127.0.0.1', int(sys.argv[1])), backlog=128)
open(sys.argv[2], 'a').close()
while True:
    conn, _ = server.accept()
    with open(sys.argv[2], 'a') as f: f.write('read\n')
    conn.close()
PY
port="${GUARD_TEST_PORT:-47562}"
python3 -I "$GUARD_DIR/listen.py" "$port" "$GUARD_DIR/tries" & listener=$!; disown
for _ in $(seq 1 50); do [ -e "$GUARD_DIR/tries" ] && break; sleep 0.1; done
[ -e "$GUARD_DIR/tries" ] || refuse "could not start the check that the job reads its data"
if [ -z "${GUARD_TEST_PORT:-}" ]; then
  # An address of its own, whose every port leads to the listener: some of GitHub's machines already use port 443 themselves.
  echo "127.7.5.62 $HOST" | sudo tee -a /etc/hosts >/dev/null \
    && sudo iptables -t nat -A OUTPUT -d 127.7.5.62 -p tcp -j REDIRECT --to-ports "$port" || refuse "could not guard the public data address"
  curl -s -m 5 "https://$HOST/" >/dev/null 2>&1   # its own try must be seen, or a job's wouldn't be
  sleep 0.2; [ -s "$GUARD_DIR/tries" ] || refuse "the check that the job reads its data doesn't work here"
  : > "$GUARD_DIR/tries"
fi

"$@"
code=$?
tries=$(wc -l < "$GUARD_DIR/tries" | tr -d ' ')
kill "$listener" 2>/dev/null
[ -n "${CLOUD_GUARD_DIR:-}" ] || rm -rf "$GUARD_DIR" 2>/dev/null
if [ "$tries" -gt 0 ]; then
  echo
  echo "cloud job FAILED: it tried $tries times to read https://$HOST directly, which never works on GitHub's machines, so its data is missing and its figures can't be used."
  echo "  Node: keep the old value when setting NODE_OPTIONS: export NODE_OPTIONS=\"\$NODE_OPTIONS --max-old-space-size=5000\""
  echo "  curl or Python: read \$ATLAS_CLOUD_DATA/<path> instead of https://$HOST/<path>"
  [ "$code" -ne 0 ] || code=2
fi
exit "$code"
