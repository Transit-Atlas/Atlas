#!/usr/bin/env bash
# CIV-6419: points git's atlas-changelog merge driver (.gitattributes: CHANGELOG.md) at scripts/ops/changelog-merge.mjs,
# which merges [Unreleased] as a list: main's entries plus the branch's own new ones, nothing an older branch still
# carries. Run by `npm install` (prepare) and by merge-batch-lib.sh before every merge-ready and cloud merge, so the Mac
# and the merge runner both use it. Without it git falls back to its plain text merge and a clash shows as a conflict.
git config merge.atlas-changelog.name "Atlas CHANGELOG [Unreleased] list merge (CIV-6419)" &&
  git config merge.atlas-changelog.driver 'node "$(git rev-parse --show-toplevel)/scripts/ops/changelog-merge.mjs" %O %A %B'
