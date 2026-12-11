# Branch and deployment workflow

Atlas has one source branch and three deployments. The `main` branch is the source of truth for Public, Preview, and Beta; deployment mode is a Vercel environment setting, not a code branch.

## Branches

- `main` is the only long-lived integration branch.
- Start short-lived feature, fix, or data branches from the latest `origin/main`.
- Open pull requests into `main`. Keep unrelated work in separate branches and worktrees.
- Do not use a long-lived `beta` branch for feature flags, UI experiments, or agency visibility. The historical `beta` branch is legacy and must not receive new work.
- `main` branch protection blocks force-pushes and deletion. It does not enforce a required review. The "Vercel – atlas" deploy is a required status check; waiting for the `Type Check · Test · Build` CI check is the working rule rather than a GitHub setting.

Typical start:

```bash
git fetch origin
git switch main
git pull --ff-only origin main
git switch -c fix/short-description
```

New worktree: `scripts/ops/new-worktree.sh <name> <branch>` creates it under `../Atlas-worktrees/` from `origin/main` and links `.env.local` to the main checkout's key-free `.env.dev-public` (never the full `.env.local`, which holds R2 write keys). Any new worktree, however it is made (`git worktree add` too), then sets itself up through the post-checkout hook running `scripts/ops/setup-worktree.sh` (CIV-4724): it links `.env.local` to `.env.dev-public`, links `node_modules` to the main checkout's when the lockfiles match (else it says to run `npm ci`), and writes `public/data/index.json` and the catalogs, which aren't committed (CIV-2975). It only adds what is missing; run it by hand in an older worktree.

## Deployments

All Vercel projects build the same `main` commit:

| Deployment | Mode | Update policy | Purpose |
|---|---|---|---|
| Public | `public` | Automatic from `main` | Public site |
| Preview | `preview` (see below) | Automatic from `main` | Stable outreach/demo link for agencies |
| Beta | `beta` | Manual promotion from `main` | Experimental feature validation |

Preview is not an independent project: the 2026-09-28 topology check in [`../FEATURE_FLAGS.md`](../FEATURE_FLAGS.md#verified-deployment-topology) found it attached to the `atlas-beta` Vercel project, so it shares Beta's configuration and has no verified `preview` mode (FEATURE_FLAGS.md is the one place that records this; `vercel.json` in the repo does not say). Re-verify before relying on the Preview row above.

Keep differences between the deployments in project-scoped Vercel environment variables, not source branches. `VITE_ATLAS_MODE` is the source of truth; legacy `VITE_BETA_BUILD` and `VITE_PREVIEW_BUILD` values are compatibility fallbacks only.

CI runs on every pull request into `main` and every push to `main`: the normal build plus a second build with the beta flags enabled. A green beta build proves that the same source can serve both deployments; it does not approve a feature for production.

CI builds the full checkout, but Vercel builds only what `.vercelignore` lets through, so a build-time import of an ignored file passes CI and fails every deploy (#1301). Before pushing to `main`, commit and run `npm run check:vercel`: it copies HEAD minus the ignored files to a temp folder and runs `npm ci` plus the public and beta builds there.

Vercel builds only `main`: both projects (`atlas`, `atlas-beta`) have `main` as their production branch, so the ignore script skips a push of any other branch outright, before the path check, and helper or work branches never use up the 24h deploy limit. On `main`, Vercel skips a build when nothing that can change the site changed since the branch's last successful deploy, so docs, research, pipeline, workflow and changelog-only pushes don't use up the 24h deploy limit. `vercel.json`'s `ignoreCommand` runs `scripts/vercel-ignore-build.sh`, which diffs `VERCEL_GIT_PREVIOUS_SHA` against the pushed commit over an allowlist of site paths: `src/`, `shared/`, `public/`, `api/`, `config/`, `docs/legal/`, `index.html`, `vite.config.ts`, the package and site tsconfig files, `vercel.json`, `.vercelignore`, and every file `.vercelignore` re-includes with a `!path` line (the build scripts). A missing or unreachable previous SHA always builds. When a new file starts affecting the build from outside those paths (say, `src/` imports a doc), add it to the script's list; a new build script only needs its `.vercelignore` line. To force a build, redeploy from the Vercel dashboard. `scripts/__tests__/vercelIgnoreBuild.test.ts` covers the branch, skip and build cases.

## Feature work

1. Create an issue when the work needs a durable record.
2. Branch from current `origin/main` and add the regression test before broadening shared behavior.
3. Follow [`FIXING_ISSUES.md`](FIXING_ISSUES.md) and its scope-specific runbook.
4. Keep immature features behind an environment flag so beta can validate them without branch drift.
5. Update `[Unreleased]`, commit the logical change, and open a PR into `main`.
6. Merge only after CI, preview checks, and the required data/UI validation pass.

## Before a version cut

1. Add the release's entry to `src/data/whatsNew.ts` before the cut: about six plain points, big launches first. Each point is either public or `beta: true`, never mixed.
2. Get Ryan's word-for-word OK on the wording before it is committed.
3. Show him the list as it will read on the public site and on the beta site.
4. Make the entry's version and date match the CHANGELOG release header.
5. After the tag is pushed, publish the GitHub release in the one format (Ryan, 2026-11-14): title "Atlas X.Y.Z", "- **Lead**: text" bullets, then a changelog link pinned to the tag. `gh release create vX.Y.Z --title "Atlas X.Y.Z" --notes "$(npx tsx scripts/ops/release-notes.ts X.Y.Z)"` prints it from the public What's new entry.

## Deployment verification

Run `../_tools/run-heavy.sh --shots npm run verify:deployments` after a deployment change or when a hosted site appears stale. It loads each address in a headless browser, because Vercel's Bot Protection challenges plain fetches (CIV-5030); beta and preview report SKIP while they sit behind the beta gate (CIV-1761). It checks that each hostname serves its app shell and the matching mode-specific catalog rather than falling back to the single-page app's `index.html`. It does not prove which mode a hostname was built with. The check accepts `ATLAS_PUBLIC_URL`, `ATLAS_PREVIEW_URL`, and `ATLAS_BETA_URL` overrides for protected or temporary hostnames.

For Preview, also open the outreach URL and verify the current on-demand demo manually. The catalog check catches stale builds; the browser check confirms the map overlay and route interactions.

When a beta feature is ready for everyone, graduate its production environment flag in a separate, deliberate change. Do not merge a beta branch to achieve that.

## Beta-domain cutovers

When the beta deployment is changing projects or domains:

1. Deploy the candidate `main` commit to `atlas-beta`.
2. Check the protected generated deployment URL and confirm the beta flags are present.
3. Attach `beta.transitatlas.fyi` to the new beta project and verify the public hostname.
4. Check production separately, including that beta-only flags remain off.
5. Remove the hostname from the legacy project and retire the old beta branch only after both sites are confirmed.

Keep the legacy project and branch available during the cutover so the old hostname can be restored without rewriting source history.
