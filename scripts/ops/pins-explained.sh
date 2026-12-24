#!/usr/bin/env bash
# CIV-6058: which commits changed the MCP gate's pins without saying why. The one rule behind the commit-msg hook, so
# merge-ready.sh and the as-merge check (both run the hook through merge_refusal, merge-batch-lib.sh) agree with it.
#
#   scripts/ops/pins-explained.sh <base> <tip>    prints "<sha> <subject>" for each unexplained commit; exit 1 if any
#   scripts/ops/pins-explained.sh --merge <a> <b> <tree-or-commit>   exit 0 when its pins are just a and b merged
#
# A commit explains its pins with an "MCP-pins: ..." line. A merge commit needs none when its pins are exactly what git
# makes of its two parents: every change then came from a merged commit, which is checked itself. A pin edited or picked
# by hand while merging differs from that, so it needs the line.
set -uo pipefail
pins=(mcp/gate/pins mcp/gate/pins.json)

only_merged() { # <a> <b> <result>
  local tree
  tree="$(git merge-tree --write-tree --no-messages "$1" "$2" 2>/dev/null | head -1)"
  [ -n "$tree" ] && git diff --quiet "$tree" "$3" -- "${pins[@]}"
}

if [ "${1:-}" = --merge ]; then only_merged "$2" "$3" "$4"; exit; fi

commits="$(git rev-list "$1..$2" -- "${pins[@]}")" || exit 2
bad=0
for c in $commits; do
  git log -1 --format=%B "$c" | grep -qE '^MCP-pins: .+' && continue
  # shellcheck disable=SC2046
  set -- $(git rev-list --parents -n 1 "$c")
  [ $# = 3 ] && only_merged "$2" "$3" "$c" && continue
  git --no-pager log -1 --format='%h %s' "$c"
  bad=1
done
exit "$bad"
