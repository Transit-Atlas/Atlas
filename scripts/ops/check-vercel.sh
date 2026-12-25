#!/usr/bin/env bash
# Build the committed HEAD the way Vercel does: copy the tracked files minus
# everything .vercelignore drops into a temp folder, then `npm ci` and
# `npm run build` there, once as Public and once with the beta flags CI uses.
# A build that passes here but imports an ignored file (#1301: a test importing
# scripts/build-area-page-list.ts) fails the Vercel deploy, so run this before
# pushing to main. Uncommitted changes are not included.
#
# Usage: npm run check:vercel
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/atlas-check-vercel.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

git archive HEAD | tar -x -C "$TMP"
git ls-files --cached --ignored --exclude-from=.vercelignore | (cd "$TMP" && xargs rm -f --)
echo "check:vercel: $(git rev-parse --short HEAD) copied to $TMP without .vercelignore files"

cd "$TMP"
# Vercel sets VERCEL=1 for its builds; scripts/vercel-root-shell.mjs only moves the app shell when it is set.
export VERCEL=1
npm ci --no-audit --no-fund
echo "check:vercel: public build"
# Without GITHUB_ACTIONS, which vite.config.ts reads as base /Atlas/ (CIV-5051): this build is served at / below.
env -u GITHUB_ACTIONS npm run build
# CIV-7197: the built page is opened in a browser and the map must be on screen. In GitHub Actions only, never a browser on
# the Mac. The install is tried twice, so one failed download doesn't fail a branch.
if [ "${GITHUB_ACTIONS:-}" = true ]; then
  (cd "$ROOT" && { npx playwright install chromium || npx playwright install chromium; })
  (cd "$ROOT" && npx tsx scripts/ci/mapVisible.ts "$TMP/dist")
else
  echo "check:vercel: the map-on-screen check runs in GitHub Actions only; skipped here"
fi
echo "check:vercel: beta build"
# The switches the deployed beta site has (docs/FEATURE_FLAGS.md): reports on, Live map off.
VITE_ATLAS_MODE=beta VITE_BETA_BUILD=true VITE_LIVE_REPORTS_ENABLED=true VITE_HISTORY_ENABLED=true \
  VITE_CARD_CLICK_TO_FLAG_ENABLED=true VITE_UNEVEN_BANNER_ENABLED=true \
  npm run build
# CIV-4895: agency pages are prerendered under dist/agencies/ (paths.ts AGENCY_PATH_PREFIX).
for f in dist/app.html dist/area dist/agencies; do [ -e "$f" ] || { echo "check:vercel: $f missing" >&2; exit 1; }; done
[ ! -e dist/index.html ] || { echo "check:vercel: dist/index.html still sits at / (the share-preview rewrite would never fire)" >&2; exit 1; }
echo "check:vercel: both builds passed"
