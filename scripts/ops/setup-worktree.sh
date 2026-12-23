#!/bin/sh
# CIV-4724: make a fresh Atlas worktree work (tsc, tests, dev server) without hand steps. Safe to run again: it only adds
# what is missing and never replaces a file or link already there.
#   - .env.local -> the main checkout's .env.dev-public (dev and read-only keys; never its full .env.local, which holds R2 write keys)
#   - node_modules -> the main checkout's, when the two package-lock.json files match (else it says to run npm ci)
#   - public/data/index.json and the catalogs, written from config/agencies (CIV-2975)
# Runs by itself from the post-checkout hook when `git worktree add` makes a worktree (core.hooksPath=.githooks, set by
# npm install); by hand: scripts/ops/setup-worktree.sh [worktree folder]. Never blocks git: problems only print a hint.
root=$(git -C "${1:-.}" rev-parse --show-toplevel 2>/dev/null) || { echo "setup-worktree: not inside an Atlas checkout" >&2; exit 0; }
main=$(git -C "$root" worktree list --porcelain | awk '/^worktree /{print substr($0, 10); exit}')
[ "$root" = "$main" ] && exit 0   # the main checkout sets itself up (npm ci)
cd "$root" || exit 0

# CIV-4724: every worktree's .env.local is a link to this one file, so a tool writing "its" .env.local rewrote the
# shared file (2026-12-09: a helper replaced it with a 313-byte copy). It stays read-only; edit it on purpose with
# `chmod u+w` first, then make it read-only again.
[ -f "$main/.env.dev-public" ] && [ -w "$main/.env.dev-public" ] && chmod a-w "$main/.env.dev-public" \
  && echo "setup-worktree: made $main/.env.dev-public read-only (shared by every worktree's .env.local)" >&2

if [ ! -e .env.local ] && [ ! -L .env.local ]; then
  if [ -f "$main/.env.dev-public" ]; then ln -s "$main/.env.dev-public" .env.local && echo "setup-worktree: .env.local -> $main/.env.dev-public" >&2
  else echo "setup-worktree: no $main/.env.dev-public to link as .env.local (dev settings, no R2 write keys); dev servers may lack them" >&2; fi
fi

if [ ! -e node_modules ] && [ ! -L node_modules ]; then
  if [ -d "$main/node_modules" ] && cmp -s package-lock.json "$main/package-lock.json"; then
    ln -s "$main/node_modules" node_modules && echo "setup-worktree: node_modules -> $main/node_modules" >&2
  else
    echo "setup-worktree: package-lock.json differs from the main checkout's (or it has no node_modules): run npm ci here" >&2
  fi
fi

if [ ! -f public/data/index.json ] && [ -x node_modules/.bin/tsx ]; then
  node_modules/.bin/tsx scripts/write-agency-data.ts >/dev/null 2>&1 && echo "setup-worktree: wrote public/data/index.json and the catalogs" >&2 \
    || echo "setup-worktree: agency data not written; run npm run build:agency-data" >&2
fi
exit 0
