#!/usr/bin/env bash
# CIV-5291 (#2361): the History rebuild's agency list, keeping only agencies that still have a config. An agency whose
# config was removed (southportlandme, merged into portlandme by CIV-3238) is skipped with a message, instead of its
# fetch failing the whole batch with ENOENT. Its History files are untouched: removing them is an R2 write for Ryan.
#   history-slugs-with-config.sh <slug> [slug...]   prints the kept slugs, space-separated; skips go to stderr
set -euo pipefail
dir="${CONFIG_DIR:-config/agencies}"
kept=()
for s in "$@"; do
  if [ -f "$dir/$s.json" ]; then kept+=("$s")
  else echo "::warning::SKIPPED: $s has no $dir/$s.json (a removed agency); its History is left as published." >&2; fi
done
[ "${#kept[@]}" -gt 0 ] || { echo "No agency in the list has a config." >&2; exit 1; }
echo "${kept[*]}"
