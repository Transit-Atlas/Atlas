#!/usr/bin/env bash
# The other Linear items a branch carries (CIV-7099): every CIV number in the messages of its commits that the base doesn't have, other
# than the item itself. A stacked branch brings another item's work in, and nothing said so (CIV-6743 carried CIV-6492 and CIV-6561).
#   scripts/ops/carried-items.sh <base> <ref> [<CIV-ID>...]     one line per item: "CIV-6492 <newest commit naming it> <its subject>"
# An item the commits only mention comes last and says so ("CIV-6931 only mentioned, <commit> <its subject>").
set -uo pipefail
[ $# -ge 2 ] || { sed -n '2,/^set -uo/p' "$0" | sed '$d; s/^# \{0,1\}//' >&2; exit 2; }
base="$1" ref="$2"; shift 2
own=" $(printf '%s ' "$@" | tr '[:lower:]' '[:upper:]')"
commits="$(git rev-list "$base..$ref")" || exit 2
# An item a commit is about: named before its subject's colon, or in the merge of its branch. The rest are only mentioned.
about="" mentioned=""
for c in $commits; do
  subject="$(git log -1 --format=%s "$c")"
  case "$subject" in
    "Merge main"*|"Merge branch 'main'"*) names="" ;;
    Merge*) names="$subject" ;;
    *:*) names="${subject%%:*}" ;;
    *) names="" ;;
  esac
  for id in $(git log -1 --format=%B "$c" | grep -oiE '\bCIV-[0-9]+' | tr '[:lower:]' '[:upper:]' | sort -u); do
    case "$own" in *" $id "*) continue ;; esac
    line="$id $(git log -1 --format=%h "$c") $subject"
    if grep -qiE "\b$id\b" <<<"$names"; then
      case "$about" in *"$id "*) ;; *) about+="$line"$'\n' ;; esac
    else
      case "$mentioned" in *"$id "*) ;; *) mentioned+="$id only mentioned, $(git log -1 --format=%h "$c") $subject"$'\n' ;; esac
    fi
  done
done
printf '%s' "$about"
while IFS= read -r line; do
  [ -z "$line" ] || case "$about" in *"${line%% *} "*) ;; *) echo "$line" ;; esac
done <<<"$mentioned"
