# Route service metrics

Atlas route surfaces should derive scheduled service values from the named projections in `RouteFacts.service`.

## How the underlying numbers are computed

`PIPELINE.md` describes the methodology at a high level ("median gap between departures"). This section documents the specific mechanics in `pipeline/headway-utils.ts` and `pipeline/process-core.ts` — the level of detail someone auditing a specific field's behavior actually needs.

### Service classification and the irregular filter

`tier` and regularity are separate output fields. `tier` describes the frequency while service is operating; `serviceClass` describes the operating pattern:

- `regular`: service covers the normal analysis window. The tier may be finite (`30`, `60`, etc.) or `infrequent`.
- `time-limited`: the schedule covers only part of the day but has at least three repeated departures and a finite sustained tier. This includes predictable evening routes such as NRT's 2xx and 4xx services.
- `irregular`: the limited-period candidate has only one or two departures, or its gaps do not produce a finite sustained tier. This includes exceptional, burst, school, and one-sided patterns that do not provide a sustained scheduled cadence.

The classifier still uses the route's active span and the 40% comparison against the normal analysis window as coverage signals. Those signals identify service that may be time-limited; they do not, by themselves, make a route irregular. A route is `time-limited` only when the active departures show a finite sustained tier and at least three repeated trips. A route that covers the normal window but does not fit a finite tier is `regular` with tier `infrequent`.

The default irregular-service filter hides `serviceClass: "irregular"` and any route/day stamped with `routeHasIrregularDirection`. The latter is applied when a direction has no non-irregular pattern, so a genuinely one-sided or uneven route can be hidden as a whole. Predictable time-limited service remains visible and keeps its period-specific `headwayByPeriod` values; periods outside its operation remain `null` rather than being presented as all-day service.

For backward compatibility, the filter treats a missing `serviceClass` plus `tier: "span"` as legacy irregular data. New output reserves `tier: "span"` for the irregular class.

### `medianHeadwayInWindow` (the shared primitive)

De-duplicates departures, filters them to `[start, end]`, sorts them, computes consecutive gaps, sorts the gaps, and returns their median (averaging the two middle values for an even count), rounded to whole minutes. Requires a minimum departure count (`minDeps`, default 2, but every call site in the pipeline passes `3`).

**Fixed (#280, 2026-07-25).** Used to return the upper-middle element for an even-length gap array instead of averaging the two middle values (`hasGenuineBranchPattern` a few lines down in the same file already averaged correctly — this helper didn't). Now averages correctly in both cases.

### `headwayByHour` — an adaptive 60-to-90-minute window, not a strict hourly bucket

Computed via `adaptiveMedianHeadwayInWindow` (`headway-utils.ts`): tries a strict 60-minute window (`h*60` to `h*60+60`) first, and only widens to 90 minutes when the strict window doesn't already have the ≥3 departures required. This replaced an always-90-minute window (issue #282) that blended real adjacent-hour differences together even when an hour had enough departures to stand on its own -- e.g. TTC 5's real AM ramp from ~20min to ~5min service around 6–7 AM had its 6 AM reading pulled down by borrowing 7 AM's tighter trips. The 90-minute ceiling still exists for hours that genuinely need it (TTC 10's real 30-min service only clears 3 departures within 90 minutes at some stops).

The field name still reads as a stricter hourly measurement than what's computed -- an hour's true window is now *either* 60 or 90 minutes depending on that hour's own data, and the UI doesn't currently expose which one applies to a given bar (its tooltip states the conservative 90-minute upper bound in both cases). Treat it as a smoothed rolling estimate for sparklines, not a precise per-hour fact.

This same adaptive-window computation is shared by three call sites in `process-core.ts` (the branch-level feature value, the per-stop `allStopHourHw`, and the headsign-scoped terminal value) -- all three call the one function rather than each inlining their own window logic, specifically so a future change to this window can't miss a call site the way an earlier fix attempt did (one of the three used a differently-named times variable and didn't turn up in a grep for the other two).

### `headwayByPeriod` — median plus a longest-gap companion

#### Full-window frequency qualification

`periodCoverageHeadway` is an additive qualification metric, separate from the median below. It measures the largest gap between departures inside a period, including the wait from the period start to its first departure and from its last departure to the period end. It rounds upward to whole minutes; a period with no departures is `null`. Sparse periods are measured rather than borrowing an all-day average. Plain and extended post-midnight times use the same normalization as other period calculations.

For example, departures every five minutes beginning at 04:30 have a 150-minute leading gap in Overnight (02:00–06:00). They cannot qualify for a 10-minute overnight filter. Departures spaced at ten minutes throughout the window do qualify. The same rule applies to every named period.

Route and stop qualification use their own departure scopes. Existing medians, hourly estimates, all-day tiers and history values retain their definitions. Older artifacts without the new field retain legacy behavior until reprocessed; publication therefore requires reprocessing followed by a new data release (see [`DATA_REPROCESSING.md`](../operations/DATA_REPROCESSING.md)), not just a frontend deployment.

Each period (AM Peak, Midday, PM Peak, etc.) filters departures to its own `[start, end]` window independently, then computes the median gap between departures inside that same window. The median stays unchanged so existing consumers and historical values remain compatible.

An attempted fix (2026-07-25: let a period's gap list reach forward to the next departure past its boundary) was built, tested, and reverted before committing. It has the same failure signature as the all-day fallback below: TTC route 10 (Van Horne → Victoria Park) has real departures every 30 min in AM Peak, then a genuine 315-minute gap with zero service, then 30 min again in PM Peak. The fix let midday's gap list borrow the 30 min edge-gaps from both neighboring periods, so its 3-gap median became `30` — completely outvoting the one real 315 min gap that *is* midday's actual story. The current behavior returns `173` for that cell. `maxGapByPeriod.midday` now adds the missing `315`-minute gap, and the route card shows that the period is uneven instead of presenting the median by itself.

#### `maxGapByPeriod` — longest wait represented inside each period (#281)

This additive field finds the largest departure gap that overlaps a period and clips it to the period window. A gap from 8:00 to 10:00 contributes 60 minutes to Midday, so a gap crossing a boundary is not silently dropped from both periods. The field is paired with `headwayByPeriodSustained` and is shown on route cards when the median is not representative.

#### `headwayByPeriodSustained` — a parallel diagnostic flag (#281)

Rather than changing `headwayByPeriod`'s reported number, a separate optional field flags whether that number is actually representative: `isSustainedHeadway` (in `headway-utils.ts`) re-checks a period's own gap list against its reported median and marks the period `sustained: false` when the longest gap exceeds the median by at least 15 minutes **and** is at least 1.7× the median. (It previously reused `determineTier`'s grace/violation-count tolerance from `transit-phase2.ts`, which misfired on routes whose frequency legitimately tapers across a period.) For TTC route 10's midday cell above (gaps `[315, 30]`, median `173`), the 315 min gap is 142 minutes over and 1.82× the median, so the cell reports `sustained: false` — flagging exactly the case the reverted boundary fix was trying (and failing) to solve, without touching the published number.

This is deliberately a **separate field**, not a change to `headwayByPeriod`'s value shape. An earlier attempt changed `headwayByPeriod` entries to `{value, sustained}` objects directly — type-checked cleanly (0 `tsc` errors after fixing every direct consumer) but was caught before committing: several pipeline consumers (`refresh.ts`, which writes `headwayByPeriod` into R2 history snapshots that already exist as bare numbers; `route-report.ts`; Corridors) declare their **own independent** `Record<string, number|null>` type for this field instead of importing the shared type, so they'd have silently misread the new object shape as a plain number with no compiler error — and reshaping already-persisted history snapshots isn't something a consumer-side fix can address anyway. The parallel-field design means every existing reader of `headwayByPeriod` is untouched; `headwayByPeriodSustained` and `maxGapByPeriod` are additive fields.

Validated via dry-run reprocess: TTC route 10 midday reports `headwayByPeriod.midday: 173`, `maxGapByPeriod.midday: 315`, and `headwayByPeriodSustained.midday: false`; the full trusted-feed spot check covered TTC, Rennes, Bordeaux, and Dijon.

### All-day per-stop headway (internal) — midday, then PM Peak, then sustained-check raw all-day

`process-core.ts`'s per-stop `allStopHw` calculation is `medianHeadwayInWindow(9-15h) ?? medianHeadwayInWindow(15-19h) ?? sustainedMedianHeadwayInWindow(6-22h)`. The third step, added in #279 (2026-07-25) and validated against Halifax/TTC/Madison dry-run reprocesses, rescues routes with real all-day service that happens to fall outside 9 AM–7 PM (e.g. TTC 32, 5-15min gaps all day) without reintroducing the original AI-217 bug (Halifax 330, a peak-only commuter express whose all-day median would otherwise look misleadingly frequent) — `sustainedMedianHeadwayInWindow` rejects the raw all-day median whenever one gap dominates disproportionately (>4x the median gap), which is the actual signature distinguishing the two cases. Returning `null` when none of the three steps qualify is intentional — it's what prevents a peak-only route from showing a misleading frequency dot.

## Canonical projections

- `display`: the destination/branch cadence shown on route cards, agency cards, search, Recent routes, Near You, and live scheduled comparisons. It uses the period summary, then hourly data, then the headline (`headway`).
- The frequency filter is not a `RouteFacts.service` projection: `tileEffectiveHeadwayExpr` (`shared/tileFilterExprs.ts`) is its single definition, and `shared/routeHeadwayFilter.ts` runs that same expression in the app. It reads the stretch-selector values (`rv_*`, and the internal `routeAllDayHeadway`), then the worst-direction fields, and never the minimum-stop value. See [FREQUENCY_RULES.md](../product/FREQUENCY_RULES.md).
- `branch`: destination-specific branch cadence used by route rows and branch sparklines.
- `shared`: combined cadence on shared stops/sections, including headsign-scoped trunk values used for branch ranges and shared-section sparklines.
- stop-specific metric: `buildRouteStopMetric()` projects a route's cadence at one named stop for stop cards and transfer rows.

The projections intentionally may differ. The important invariant is that a surface names the metric it intends to show instead of independently choosing a raw GeoJSON field.

## Intentional raw-data exceptions

These consumers operate on a different representation and should not be silently changed to route-card display cadence:

- MapLibre/PMTiles filters and paint expressions read serialized tile properties because they run inside the map renderer.
- Corridors and the service timeline use from-stop/to-stop segment metrics to describe a specific corridor leg.
- History uses archived snapshot headways, which are historical observations rather than current route service facts.
- Live adherence rows use the live feature's scheduled branch value for the selected trip/direction.
- Route variant aggregation uses branch values while calculating combined variant frequency.

If one of these surfaces needs a rider-facing route cadence, it should project the relevant `RouteFacts.service` metric at its boundary and keep its representation-specific value separately named.

## Filter semantics

Every direction must pass and the worst direction decides; a busy stretch never passes a route on its own. This replaced the earlier "best qualifying stop during the active period" behaviour from [#166](https://github.com/Transit-Atlas/Atlas/issues/166) (rules 4 and 11 in [FREQUENCY_RULES.md](../product/FREQUENCY_RULES.md), settled in [How a route's frequency is decided](../product/decisions/rules-frequency.md)). The route card still shows destination and branch cadence, so display and filter values stay explicitly separate.

## Post-deploy verification

Any route with multiple branches/destinations works for this check — for example, TTC 900 Airport Express (used as the fixture route in the automated tests too, so a manual click-through and the test suite are checking the same scenario). Using that route with the same active period, verify:

1. The route card, agency card, search result, Recent routes, and Near You show the same display cadence.
2. The route card may show a different value than the filter because display and filter values are separate (worst direction decides for the filter); the filter behavior remains consistent between sidebar and map.
3. Stop panels show the named stop-specific cadence, not the route-wide display cadence.
4. Shared-section/branch ranges and sparklines use their shared and branch projections respectively.
5. Live Vehicles' scheduled comparison matches the route-card scheduled branch metric.
