# Fixing pipeline and data issues

Use this runbook for shared processing, metrics, transformations, and published data. Browser spot-checks alone never validate a pipeline change.

## Required validation

1. Add a regression test for the reported case and at least one legitimate case the change could accidentally suppress or alter.
2. Run the full automated test suite.
3. Run a dry-run reprocess and produce a before/after diff for the affected output. Quantify changed, newly-null, newly-present, and materially different values.
4. Follow the [six-agency rule](FIXING_ISSUES.md#the-six-agency-rule-pipeline-and-ui-runbooks): six additional trusted agencies in at least two countries. For pipeline changes, prefer feed-family diversity too before taking duplicate samples from the same country.
5. If the changed path is country- or feed-family-specific, cover every country and known feed family that will consume it. If a country or feed family has only one applicable agency, test it and record that limitation. At least one passing agency must be outside the country that motivated the change.
6. Include relevant risk cases: for example, multi-branch routes, sparse service, foreign feeds, short turns, and known historical regressions. Test every affected service state, not only a successful default case.
7. Investigate every unexplained output change before committing. Expand to the full catalog when the diff cannot establish a safe boundary.
8. Record the exact agencies, countries, feed families, commands, diff summary, and result in the GitHub issue or commit message (as the six-agency rule says).

Issue [#279](https://github.com/Transit-Atlas/Atlas/issues/279) compared 44,886 route/stop combinations across Halifax, TTC, and Madison and three spot-check agencies were not enough: it still found 5.2% newly-null values and 23% materially changed values. The size and shape of the output diff matters more than the agency count alone.

The commit hook blocks changes to core pipeline files unless the commit changes a pipeline test or includes a `Validated:` line. `Validated: n/a - <reason>` is valid for a pure refactor, but unexplained output changes are not.

## Seeing a fix on the map before it ships (local data preview)

Use this for before/after screenshots or a review page. Nothing is uploaded.

1. In the worktree, link `.env.local` to the main checkout's key-free `.env.dev-public` (`scripts/ops/new-worktree.sh` does this). Never link the full `.env.local`, which holds R2 write keys.
2. Dry-run the agency on the fix branch: `npm run process -- <feed> <slug> --dry-run`. This writes `tmp/process-preview/<slug>/`.
3. Start the dev server with `VITE_USE_LOCAL_PREVIEWS=true` (off by default; `.env.dev-public` doesn't set it). Use a free port of 5300 or above with `--strictPort`, and never 5182.
   - `vite.config.ts` (the `local-agency-data-preview` plugin) then serves that slug's JSON from `tmp/process-preview/<slug>/`, for both the unversioned and the data-release paths. Every other agency, and any file not on disk, still comes from R2.
4. The "before" shot is the same server with the preview turned off, or a main worktree without the folder. Delete `tmp/process-preview/<slug>/` when you're done, so stale files don't stand in for real data later.

Screenshots go through `../_tools/run-heavy.sh`; a helper views them, never the chat itself. More on previews, including drawing tiles: [Adding agencies](../data/ADDING_AGENCIES.md).

## Do not generalize prematurely

If the evidence does not separate the real problem from legitimate cases that merely look similar, keep the fix narrow: use an agency override, exclusion, or group-specific transform rather than a global rule.

## Run-date agencies

Agencies with `referenceDateFromRunDate` (NCSU Wolfline, #774) are read as of the day they are processed, so a reprocess or restore on another date can legitimately produce a different timetable (semester, summer, break). Their diffs are not regressions on their own.

Feeds listed in an agency's `nextServiceDatesFeedUrls` (LA Metro Rail's supplemental zip, #1019; Sound Transit's main feed, #1035) give each day or few days its own short service_id. Each day type is read from one typical real date in the two weeks after the run date (one weekday for Monday-Friday, one Saturday, one Sunday), counting only the services that run that date (`pipeline/serviceDates.ts`). Their output follows the run date the same way.
