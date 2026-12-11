# Reprocessing shared route data

Use this workflow when `process-core.ts` adds or changes a derived route field. A PMTiles rebuild alone is not enough: it only packages the already-published route JSON, and the normal refresh skips feeds whose schedule identity has not changed.

## Default: run it on GitHub Actions

Full rebuilds run in the cloud by default: start a dry run, review its report, then start a publish run. The `Data: rebuild and publish` workflow (`.github/workflows/rebuild-release.yml`) is manual only and uses the same R2 secrets as `refresh-feeds.yml`. The local commands below do the same steps; see [Running it locally](#running-it-locally) for when to use them.

```bash
# Dry run: reprocess + PMTiles dry run. Writes nothing to R2.
gh workflow run rebuild-release.yml -f ref=<branch or SHA> -f mode=dry-run
# Same, plus the regenerated JSON of two agencies as an artifact
gh workflow run rebuild-release.yml -f ref=<branch or SHA> -f mode=dry-run -f agencies="ttc translink"
# Publish: reprocess --write (staged), build-pmtiles, verify, build-history, MCP files, publish-data-release, promote
gh workflow run rebuild-release.yml -f ref=main -f mode=publish -f allow="communitytransit:drop"
```

- **Inputs:** `ref` (default `main`), `mode` (`dry-run` default, or `publish`), `allow` (space-separated `<slug>:<flag>`, passed to the reprocess and to `publish-data-release`), `concurrency` (agencies in parallel, 1-4, default 2), `start_at` and `resume_run_id` (publish only, see Resuming). `agencies` (dry run only): space-separated slugs whose regenerated JSON (routes, stops, corridors, trips, stops-meta) is uploaded as the `rebuild-agencies-dry-run-*` artifact, to check a pipeline fix on real agencies before publishing; a slug with no output (refused, failed or unknown) is listed in the job summary.
- **Comparing two dry runs (#1523):** the pipeline reads "today" for the service week, feed selection and expiry, so two runs that straddle midnight Toronto read different days even on the same zips. Give both runs of a before/after pair the same `run_at` (an ISO UTC time, e.g. `-f run_at=2026-11-15T04:00:00Z`; the base run's own value is `runAt` in its `build-settings.json`). An empty `run_at` pins the run to its start time and records it. `scripts/audit/diff-period-figures.ts` refuses two sides recorded at different dates (`--allow-run-date-mismatch` overrides) and notes when either side has no date. Local pairs pin the same way with `ATLAS_RUN_AT=<ISO time> npm run process -- ... --dry-run`. Publish refuses `run_at`: a live release reads the real date, once, when the job starts, so a run that crosses midnight picks and gates feeds as of the same day (#1380).
- **A change and its base in one go (CIV-3949):** push a `dryrun/<name>` tag (`git tag -a dryrun/civ-1234 -m "base=$(git merge-base <branch> main)" <branch> && git push origin dryrun/civ-1234`). `dryrun-tag.yml` starts by itself, builds the tagged commit and its base side by side (the local main named in the tag's `base=` message, so unpushed merges on local main don't show up as changes, CIV-4289; a plain tag uses the merge-base with GitHub's main and warns when the change carries merges GitHub doesn't have yet) through the same dry-run job, with one shared `run_at`, then deletes its own tag on GitHub (delete the local copy with `git tag -d`). Artifacts carry a `-change` or `-base` suffix (`rebuild-report-dry-run-<run id>-change`, `rebuild-all-agency-json-<run id>-base`, ...). A tag on main itself builds the change side only. Pushing the same tag again cancels the earlier run. It takes no inputs: for `agencies`, `flags` or a set `run_at`, dispatch `rebuild-release.yml` by hand.
- **Feed switches get a real test (CIV-3952):** a dry run compares every `config/agencies/<slug>.json` feedUrl with `feed_base` (input; empty = main; the tag pipeline passes the change's base) and downloads each changed or new agency's feed from its new URL (`scripts/ops/feed-switch-zips.ts`). Those agencies are reprocessed alone on the new feed, hidden ones included, into the `rebuild-feed-switch-<run id>` artifact (report, gate report, regenerated JSON), and the full reprocess reads the new zip too (through `ATLAS_LOCAL_ARCHIVE_DIR`) instead of the archive. A failed download is listed in the job summary and that agency reads its archive. An agency with no feed record yet (never refreshed) is still skipped by the reprocess. Publish never reads it.
- **Dry run:** runs the code of any branch, so it never sees a write-capable credential. It uses a read-only R2 token (repository secrets `R2_RO_ACCESS_KEY_ID` and `R2_RO_SECRET_ACCESS_KEY`: an R2 API token with Object Read only, scoped to the data and archive buckets) and a read-only GitHub token with no stored login. It fails at the start, with a message, if those two secrets are missing. It uploads `tmp/derived-reprocess/report.json` and the release diff (`tmp/release-diff/*.md`, `*.json`) as the `rebuild-report-dry-run-*` artifact. Read it before publishing, then repeat each reviewed `--allow` in the publish run. Refused agencies are a normal outcome (the reprocess exits 1 when any is refused): the run still builds the PMTiles dry run and uploads the report, and fails only on a crash or an agency with status `failed`. The job summary lists processed, refused (with reasons), failed and the red release gate flags.
- **Publish:** a separate job with the write keys. It writes public R2 data, so get explicit approval immediately before starting it. It refuses unless `ref` is the current tip of main. It opens the same two small pull requests the weekly refresh does (feed expiry stamps, agency pages) and auto-merges the agency pages one. Agencies the reprocess refuses (expired or older-than-live zip, or a release gate flag such as GRT mode-lost) are a normal outcome, as in the dry run: they keep their live data, and a run where every agency was written or refused goes on to the tiles. A real error (a crash with no report, or an agency with status `failed`) still stops the run before any tiles are built; the expiry stamps still go into their pull request either way. Opening that pull request switches branches, so the job then restores the stamped files and rebuilds the uncommitted agency index and catalogs (`npm run build:agency-data`), and the publish gate reads the stamped expiries (#1864). The job summary lists written, refused (with reasons) and failed.
- **Staged writes (CIV-522):** the publish job's reprocess writes each agency's files under `atlas/runs/<run id>/`, not over the top-level `atlas/<slug>.json` files. `build-pmtiles --source-prefix atlas/runs/<run id>` builds the release from there (agencies the run did not write, such as refused ones, come from their published files; a staged file that cannot be read fails the build). Only after `publish-data-release` succeeds does `promote-run-artifacts --run-prefix atlas/runs/<run id>` copy the run's files to top-level, for local dev and beta-only agencies, and bump the data version. A run that stops before that (a gate refusal at publish, a tile or verify failure, a cancel, a timeout) leaves the top-level files as last published. Old `atlas/runs/` prefixes are not deleted automatically yet. `process`, `refresh` and `refresh-release` still write top-level directly.
- **Atlas Studio MCP files (CIV-1855):** after History and before the pointer moves, `scripts/mcp/releaseMcpFiles.ts` builds the hosted MCP's files from the release's own agency files and History (`buildIndex.ts`, then `splitRelease.ts` with the release id) and uploads them to `atlas/releases/<id>/mcp/`, `manifest.json` last. With them go small Live reliability files (`mcp/live/<agency>/`, CIV-1860) made with `shared/liveReliability.ts` from Live's published summaries, for each agency Live publishes. The weekly refresh runs the same step. The dry run builds them from `tmp/derived-reprocess` and uploads nothing; its `tmp/mcp-release/report.json` (file count, size, agencies missing) is in the report artifact. A failure is a warning, never a stop: the hosted MCP keeps answering from the release it has until a release's `mcp/manifest.json` exists. Local `refresh-release` does not build them.
- **No overlap:** it shares the `atlas-data-release` concurrency group with the weekly refresh, so the two queue behind each other and never run at once. Do not start a publish run close to Monday 06:00 UTC.
- **Time:** one job with a 345 minute limit (GitHub's cap is 360). The last local full run was about 55 minutes of reprocess plus the tile build; the tile build and history timings on a runner are not measured yet.

### Resuming a publish run

The runner is thrown away at the end of a run, so a run saves what a later stage needs as artifacts (kept 14 days): `rebuild-stamps-<run id>` (the feed expiry stamps and the commit) and `rebuild-manifest-<run id>` (the release manifest that `verify-pmtiles-remote` and `publish-data-release` read, and the commit). To resume, run again with `mode=publish`, `ref=main`, `start_at` and `resume_run_id=<the earlier run id>`:

| `start_at` | Starts at | Needs | Notes |
|---|---|---|---|
| `reprocess` | the beginning | nothing | Stages every agency's artifacts under `atlas/runs/<this run id>/`. |
| `pmtiles` | `build-pmtiles` | `resume_run_id` of a run that finished the reprocess | Builds from that run's staged files. Builds a new release id each time; an unpublished one is just an unused upload. |
| `history` | `build-history` | `resume_run_id` of a run that finished `build-pmtiles` | Reuses that run's release manifest. |
| `publish` | `publish-data-release` | `resume_run_id` of a run that finished `build-pmtiles` | Reuses that run's manifest, then promotes its staged files. |
| `promote` | `promote-run-artifacts` | `resume_run_id` of a run whose release is public | Copies that run's staged files to top-level again. Safe to repeat. |

The manifest and the stamps belong to the commit the earlier run built, so `scripts/ops/rebuild-resume-check.sh` checks main first. A resume is accepted when main is that commit, or when main is exactly that commit plus the earlier run's own saved stamps (its stamps pull request merged and nothing else, #1865). It refuses when main has moved in any other way; start again from `reprocess` then. Not every stage is free to repeat: `build-history` writes `atlas/history-config.json` to the live bucket as soon as it runs, before the release is published.

## Running it locally

Use local runs only for exact before/after scans and small checks (for example one agency with `--only-slug`), not for full rebuilds. Run them throttled with `nice -n 15`.

### Dry run

This reads the newest archived GTFS snapshot for every production-visible agency and writes regenerated artifacts to `tmp/derived-reprocess/`:

```bash
npm run reprocess-derived-artifacts
ATLAS_LOCAL_PREVIEW_DIR=tmp/derived-reprocess npm run build-pmtiles -- --dry-run
```

Review `tmp/derived-reprocess/report.json`. The PMTiles build must succeed for the complete catalog; an old agency artifact fails the schema gate instead of being silently repackaged.

The reprocess fails closed per agency: it refuses (and writes nothing) when the newest archived zip cannot be identified, when its service dates are expired or older than the live feed's, or when the [release diff gate](#release-diff-gate) raises a red flag. The gate runs over the whole batch after processing and before any R2 write. Pass `--allow-drop` to accept reviewed drops, or `--allow <slug>:<flag>` for one reviewed flag on one agency. Limit a run with `--only-slug <slug>` (repeatable). Leave an agency out with `--skip-slug <slug>` (repeatable): it is not reprocessed and keeps its live artifacts, so the gate and a preview PMTiles build see it unchanged. An unknown slug, or one named by both `--only-slug` and `--skip-slug`, is an error. Hidden agencies are skipped unless named with `--only-slug <slug> --include-hidden`; they stay hidden and only their R2 artifacts are corrected. With `--write`, an agency in a country with no production-visible agencies is skipped, the same country-launch rule `process` and `refresh` apply, unless `--i-am-launching-country` is passed after explicit approval ([#668](https://github.com/Transit-Atlas/Atlas/issues/668)).

Processing an agency is CPU work on one core, so `REPROCESS_CONCURRENCY` only overlaps downloads. The cloud rebuild runs `pipeline/reprocess-sharded.sh` instead (CIV-1110). It starts `REPROCESS_SHARDS` processes (default 3, the workflow's `shards` input), each reprocessing every third agency with `--shard <i>/<n>` and a `REPROCESS_SHARD_HEAP_MB` heap cap (default 4608). The workflow's `concurrency` input defaults to 1, so each shard holds one agency at a time. At 2 the shard with TTC, STL and STO ran out of heap (publish run 46886438866, 2026-12-02); 3 shards at 4608 MB already use most of the runner's 16 GB, so the heap cap stays. Then `--merge-shards <n>` runs the release diff gate once over the whole batch, followed by the R2 writes when `--write` is passed. Shards never write to R2, and the merge refuses to run unless every shard covered exactly its own agencies. Each shard logs its time and peak memory.

If the report contains missing raw archives, recover and validate local inputs
before retrying the reprocess:

```bash
npm run recover-local-archive-inputs
ATLAS_LOCAL_ARCHIVE_DIR=tmp/derived-reprocess-inputs \
  NODE_OPTIONS='--max-old-space-size=8192' \
  REPROCESS_CONCURRENCY=2 npm run reprocess-derived-artifacts
```

Manually reviewed replacement URLs can be supplied without changing the
registry or R2:

```bash
npm run recover-local-archive-inputs -- --sources-file=tmp/source-overrides.json
```

The recovery report records the URL, feed dates, feature count, quality score,
and any unresolved blocker. A recovered local input is not approval to publish
it.

### Publish

After reviewing the dry-run report, publish the regenerated agency artifacts and then rebuild the verified release:

```bash
npm run reprocess-derived-artifacts -- --write
npm run build-pmtiles -- --allow-stale-data
npm run verify-pmtiles-remote
npm run build-history
npm run publish-data-release
```

`publish-data-release` compares the whole release with the public one again, so repeat every `--allow <slug>:<flag>` you accepted during the reprocess on it (for example `npm run publish-data-release -- --allow communitytransit:drop`).

A reprocess does not leave the refresh handoff marker that `build-pmtiles` normally requires, so this intentional repack needs `--allow-stale-data`. `build-pmtiles` checks full agency coverage locally before uploading an immutable release under `atlas/releases/{id}/`; `verify-pmtiles-remote` smoke-tests the upload, and only `publish-data-release` moves `atlas/release.json` to make it live.

These commands write public R2 data. Get explicit approval immediately before running the `--write` or publish commands.

## Release diff gate

`refresh` (and so `refresh-release`), `reprocess-derived-artifacts --write` and `publish-data-release` all run one shared check (`pipeline/releaseDiff.ts`, [#671](https://github.com/Transit-Atlas/Atlas/issues/671)) before any R2 write. It compares each agency's new output with what is live and writes a report to `tmp/release-diff/<run-id>.md` and `.json` (for publish, the run ID is the release ID), then prints a short summary.

- **What counts as live:** `refresh` and `reprocess` compare with `atlas/<slug>.json`. `publish-data-release` compares each snapshot in the new release with the same agency in the public release (`atlas/release.json`).
- **Hidden agencies:** checked by `refresh` and `reprocess`, where their data is written. They are not part of a release.
- **Duplicate peers:** the other agencies in the same run, plus the live output of registry agencies near the new output. At publish, peers are the agencies in the new release and nothing else. Every hidden or staged agency is also a peer, wherever it is. A match with one is a yellow `duplicate` that does not block, since the hidden copy does not reach users (#621, #674). A hidden agency that is itself being checked is still red against a visible peer (#615).

| Flag | Level | Fires when |
|---|---|---|
| `drop` | red | More than 20% of live routes, stops or stop points are lost. This is the same drop guard as before (#628, #657). Reprocess also refuses when live data cannot be read. |
| `empty` | red | Live had routes; the new output has none. |
| `mode-lost` | red | A mode present live is missing from the new output, for example Commuter Rail ([#616](https://github.com/Transit-Atlas/Atlas/issues/616)). |
| `drop`, `empty`, `mode-lost` | yellow | A seasonal pause (CIV-1076): the feed has not expired, and every route live has that the new output lacks has trips later in the same feed (the route file's `resumingRoutes`, the first date each runs within 400 days of the read week). Telluride's Goose (Oct 20 to Nov 22) and gondola (Oct 26 to Nov 19) are the cases. The message names the routes and the first restart date. A partial zip (Miami) or a route that never runs again in the feed stays red, as does a lost mode with no route missing. The PMTiles coverage gate (`verify-pmtiles-coverage`) lets the same pause through when an agency has no route lines at all (CIV-1082); an empty agency without `resumingRoutes`, or with an expired feed, still fails it. |
| `duplicate` | red | The route output is identical to a different agency's, or at least 90% of its route-ID and shape-endpoint signatures match (both need at least 3) ([#615](https://github.com/Transit-Atlas/Atlas/issues/615)). |
| `headway-shift` | red | The median weekday headway halves or doubles on at least 30% of the routes present in both. Needs at least 5 comparable routes and 3 shifted routes. Typical cause: a holiday picked as the reference weekday ([#658](https://github.com/Transit-Atlas/Atlas/issues/658)). |
| `headway-shift` | yellow | The same shift on 10% to 30% of routes. |
| `headway-shift` | yellow (same season) | In `refresh`, a red shift whose new output matches the agency's feed from the same date last year (CIV-2335): the latest-issued archived raw zip (`gtfs/archive/<slug>/`) whose service covered that date is read at that date, and every day/period/route figure that halved or doubled against live must be in last year's output and not halve or double against it. The message names the zip. With no archived zip for that date, or any figure that differs, the flag stays red. `publish-data-release`, which cannot read the archive, lets the same flag through from the agency's `sameSeasonMatch` while its `lastRefreshedAt` is that refresh's. Supplemental feeds are not compared. |
| `route-shift` | yellow | Any single route, whatever the agency's size: its weekday tier moves 2 or more steps (for example infrequent to 30), or its median weekday headway halves or doubles. Catches one wrong route at a small agency, which `headway-shift` never reaches ([#707](https://github.com/Transit-Atlas/Atlas/issues/707)). Not reported when `headway-shift` already fires for the agency. A second message lists routes that existed live with only weekend lines and now run on weekdays, so a wrong headway on newly weekday service is reviewed too ([#714](https://github.com/Transit-Atlas/Atlas/issues/714)). Tiers off the headway scale (`span`, legacy rail `5`) never count as a change. Yellow because real schedule changes trip it too (29 agencies, 59 routes on the 2026-10-11 dry run), so review each listed route before publishing. |
| `span-shift` | yellow | A weekday route/direction's first or last trip start moves by `SPAN_SHIFT_MINUTES` (60) or more against live; the message lists each with its old and new time (CIV-3657). Report only, never blocks: a real timetable change trips it too, so review the listed routes before publishing. |
| `headway-lost` | red | At least 75% of an agency's live weekday route/directions that had a headway (and at least 3 of them) still run on weekdays but have no headway now, so they drop out of every weekday frequency filter. Compared per route and direction. Typical cause: a pipeline change showing full Mon-Fri routes as limited ([#710](https://github.com/Transit-Atlas/Atlas/issues/710)); on the 2026-10-11 dry run lanta, lancaster and seattle-streetcar were at 100% and the next highest real case at 50%. |
| `headway-lost` | yellow | A smaller share: one route/direction losing its weekday headway, whatever the agency's size. Real partial-weekday routes (Friday-only, one-day-a-week) trip it too, so check each listed route. Route/directions dropped outright are left to `drop`. |
| `line-lost` | red | A line live has that the new output lacks and that doesn't run again later in the feed, whatever the share (the `drop` flag needs over 20%). CIV-3979: held for the publisher when its calendar's own name runs past its end, otherwise for Ryan; `--allow-drop` (or `--allow <slug>:drop`) covers it. Each is listed with the end date of the calendar that served it last, or "not in the feed", and a calendar whose name runs past its own end ("Nov - May" ending Dec 1) is called out. Check each against the agency's site before approving: a calendar ending with nothing replacing it is a publisher error, not a cut (Dutchess County [#1313](https://github.com/Transit-Atlas/Atlas/issues/1313), Advance Transit [#2074](https://github.com/Transit-Atlas/Atlas/issues/2074), CIV-3974). |
| `day-lost` | red | A day type (Weekday, Saturday or Sunday) had route lines live and has none in the new output, for example all weekend service gone ([#741](https://github.com/Transit-Atlas/Atlas/issues/741)). Typical cause: a reference week whose weekend is wiped by holiday exceptions; on the 2026-10-12 bundle dry run clallamtransit and raba lost Saturday and Sunday this way. A real seasonal end (summer weekend shuttles) trips it too: accept it with `--allow <slug>:day-lost` after review. Not reported when the output is `empty`. |
| `day-shrunk` | yellow | A day type's route lines fall below 65% of live, with at least 5 live. On the 2026-10-12 bundle dry run this caught cdta Saturday 92 to 56 (Albany routes missing) and nyc-ferry's summer weekend routes ending (21 to 13); every other day type stayed at 72% or more. |
| `expired` | red | Service has already ended and the output differs from live. |
| `expired` | yellow | Service has ended, but the output is unchanged from live. This keeps long-expired agencies from blocking every release. |
| `expired` | yellow | Service has ended on exactly the date an already-live agency's `expiredFeedPin` approves (Rockford, #1036), so code fixes still reach its pinned timetable; the other checks still apply (CIV-3028). The publish gate applies it when the agency record's last feed is the pinned version and expiry (CIV-3090). |
| `future-start` | yellow | Service does not start until a future date (refresh and reprocess, which read the zip). |
| `placeholder-expiry` | yellow | The calendar runs more than 2 years past today, likely a placeholder end date; the recorded expiry is capped so the agency can still show as outdated. |
| `added` | yellow | The agency has no live artifact to compare with (for example, new to the release), or its live artifact predates route schema v2. No before/after diff is taken. The duplicate and date checks still run. Reprocess still refuses an agency whose live artifact cannot be read at all. |
| `wrong-place` | red | The agency's configured center is outside the area its new stops and route line ends cover, and more than 25 km from every one: another agency's feed under this slug, such as Space Coast Area Transit's routes under Breeze Transit's `scat` ([#1982](https://github.com/Transit-Atlas/Atlas/issues/1982), CIV-3282). New agencies are checked too. See [Agency identity checks](#agency-identity-checks). |
| `wrong-place` | yellow | The same, but the live data already sits there: a center set in the wrong place, or a mix-up already live. Listed, not held, so one bad center cannot stop every release; the audit below lists them for fixing. |
| `name-mismatch` | yellow | `refresh` only: the feed's `agency_name` shares no distinguishing word, acronym or run-together name with any of the config's names (official, common, short, long, qualifier, parent, city). Operators and cities often publish under a name riders never see, so review it rather than block. |

A red flag blocks only its own agency. In refresh and reprocess, that agency keeps its live data and the rest of the batch continues. At publish, the pointer does not move. Yellow flags are informational and never block.

After reviewing a red flag, accept it for one agency with `--allow <slug>:<flag>` (repeatable; `--allow=<slug>:<flag>` also works). `--allow-drop` keeps its old meaning: it accepts the drop flag for every agency in the run, and nothing else. `refresh-release` passes both forms to `refresh` and to `publish-data-release`. Unknown flags or agencies are rejected.

### Agency identity checks

Twelve agency mix-ups shipped in a few months (CIV-3282, [#1983](https://github.com/Transit-Atlas/Atlas/issues/1983)). Three checks guard against them, sharing `pipeline/agencyIdentity.ts`:

- **Release gate:** `wrong-place` and `name-mismatch` above.
- **CI:** `pipeline/__tests__/agencyIdentity.guard.test.ts` fails when two visible agencies read the same feed URL and take the same thing out of it (no differing `agencyId`, `agencyName`, `routeTypes` or `preprocess`), one network under two slugs ([#621](https://github.com/Transit-Atlas/Atlas/issues/621)). Split the feed with one of those fields, or hide the copy.
- **Audit:** `npm run audit-agency-identity [-- --names]` runs all three over every config and the live release, read-only. `--names` reads only `agency.txt` from each feed URL with HTTP range requests; servers that refuse ranges are listed as unchecked.

The 25 km limit (`HOME_MAX_KM`): on the 2026-11-29 release, the farthest correct agencies whose center lies outside their stops sat at 22.5 km (Bay Transit) and 14.8 km (Chemung County); the mix-ups sat at 191 km (`scat`) and 385 km (`ycat`). A center inside the stops' own extent passes however far it is from a stop: BC Ferries' center is 98 km from the nearest terminal, in the middle of its routes.

Before writing anything, preview the gate with read-only reads of the public bucket (no credentials needed):

```bash
npm run release-diff -- --new-dir tmp/derived-reprocess --archive-dir <dir of <slug>.zip>
npm run release-diff -- --new-release <releaseId>   # an uploaded release, before publish-data-release
```


### Hold log (CIV-2312)

Every red flag a run raises is kept in `config/release-gate-holds.json` (`pipeline/gateHoldLog.ts`), so the checks can be tuned from how often they were right. `refresh` and `reprocess-derived-artifacts --write` update it after each gate run, and their automated pull requests carry it to main; dry runs never touch it. One entry per hold (agency, check, first and last day held, runs, the gate's message), with an outcome that fills in by itself: `let-through` when a run passes `--allow <slug>:<check>` for it (a rerun with the same allow within 7 days is the same hold), `cleared` when a later run gates the agency again and the check no longer fires, `held` until then. Since CIV-3979 the gate writes `cause` itself (a kind, a colon, then detail) and `sort`, who the hold goes to: `publisher` when a lost line's calendar contradicts its own name ("broken feed: ..."; live data stays, and the refresh opens one "Email <agency>: ..." issue labelled `publisher-email` with the draft, the feed's contact and the proof, closed by itself when a later refresh no longer holds the agency), else `ryan` ("needs Ryan: <check>: <message>"). A reviewer may replace the cause, for example `"seasonal: ski season"`. The kinds are seasonal, holiday weekday, real change, broken feed, pipeline bug and needs Ryan. Passes are never held: an ID-only change (CIV-3961), a seasonal pause (CIV-1076) and a same-season match (CIV-2335) are yellow. `npx tsx scripts/audit/gate-holds-tally.ts --month YYYY-MM` prints each check's holds, outcomes and cause kinds for a month. The log was seeded from the refresh logs of 2026-11-02 to 11-23.
