#!/usr/bin/env bash
# Publishes the on-demand zones' beta release by hand, or checks it when --write isn't given (on-demand-publish.yml,
# CIV-7509). Arguments go to pipeline/publish-on-demand.ts. The daily deploy's step (vercel-daily-deploy.yml, CIV-4640) has
# its own copy of these commands for now; onDemandByHand-7509.test.ts keeps the two equal.
# The beta release lives in the staging bucket, which only a .env.staging can name (pipeline/loadEnv.ts refuses a staging
# run without one), so this writes one from the R2 key in the environment and removes it however the publish ends.
set -euo pipefail
read -r beta_bucket beta_url < <(npx tsx -e "import('./shared/rules/paths.ts').then(m => console.log(m.BETA_R2_BUCKET, m.DEFAULT_BETA_R2_PUBLIC_URL))") || true
[ -n "${beta_bucket:-}" ] && [ -n "${beta_url:-}" ] || { echo "::error::Couldn't read the beta bucket from shared/rules/paths.ts."; exit 1; }
umask 077
trap 'rm -f .env.staging' EXIT
{
  echo "R2_ACCOUNT_ID=$R2_ACCOUNT_ID"
  echo "R2_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID"
  echo "R2_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY"
  echo "R2_BUCKET_NAME=$beta_bucket"
  echo "R2_PUBLIC_URL=$beta_url"
} > .env.staging
npm run -s publish-on-demand -- "$@" || { echo "::error::The on-demand beta publish or its check failed; new zones won't show on beta until it runs."; exit 1; }
