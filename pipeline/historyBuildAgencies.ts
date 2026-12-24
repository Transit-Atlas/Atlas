/**
 * build-history.ts's per-agency build (step 4): each route's published snapshots from its change files
 * (and v2 sidecars), the current Atlas endpoint, and a stable trip-duration comparison.
 */
import { resolveCurrentHistoryRoute, currentRouteShortNamesFor, aliasesFor, weekendOnlyKeysFor, type HistoryRouteAliases } from './historyIdentity.js';
import { applyLimitedReadings, buildRouteSnapshots, filterSnapshotsForPublish, isFlatRouteToSkip, joinCandidates, visibilityCheck, type BuildReport, type Candidate } from './historyV2Build.js';
import type { ShapeRouteYear } from './historyShapes.js';
import { parsePeriodKey, getPeriodKeySortValue, labelFromRefDate, afterBuildMonth } from './historyPeriods.js';
import { isDrawableLineCoordinates } from '../shared/routeGeometry.js';
import type { HeadwayByPeriod, PeriodKey } from '../shared/config.js';
import type { ArchiveChange, TripDurationEntry } from './historyBuildArchive.js';
import type { SidecarRouteEntry } from './historyBuildV2Reads.js';
import type { CurrentHistoryRoute } from './historyBuildCurrent.js';
import { BASE_HISTORY } from './historyBuildSeeds.js';
import { HISTORY_EVERY_SCHEDULE_CHANGE } from '../shared/historyScheduleChanges.js';
import { hiddenFigureMiss, hideHistoryFigures, type HistoryHiddenFigure } from './historyHiddenFigures.js';

export type HistoryRegistryEntry = { slug: string; name: string; region?: string; center: [number, number]; supplementalFeedUrls?: string[] };

export interface HistoryBuildInputs {
  v2: boolean;
  buildYear: number;
  buildYm: number;
  buildReport: BuildReport;
  archiveRoutes: Record<string, Record<string, ArchiveChange[]>>;
  registryBySlug: Map<string, HistoryRegistryEntry>;
  currentHeadways: Record<string, Record<string, CurrentHistoryRoute>>;
  routeAliases: HistoryRouteAliases;
  retiredRoutes: Record<string, string[]>;
  holidayPeriods: Record<string, Set<string>>;
  sidecarRoutes: Record<string, Record<string, SidecarRouteEntry[]>>;
  sidecarRefDates: Record<string, Record<string, string>>;
  sidecarSupplementalPeriods: Record<string, Record<string, string[]>>;
  splitOrigin: Record<string, Record<string, string>>;
  coverageBySlug: Record<string, { coverageYears: number[]; materializeAllPeriods?: boolean }>;
  tripDurationRoutes: Record<string, Record<string, TripDurationEntry[]>>;
  /** CIV-5448: per agency, single History figures left out (config/agencies/{slug}.json historyHiddenFigures). */
  hiddenFigures?: Record<string, HistoryHiddenFigure[]>;
}

/**
 * Independent trip-duration comparison: the longest trailing run of periods (ending at the newest) that
 * all share an identical stop sequence, when it spans 2+ periods.
 */
function stableTripDuration(tripDurationEntries: Array<TripDurationEntry & { label: string }>) {
  let tripDuration: { firstLabel: string; firstMinutes: number; lastLabel: string; lastMinutes: number } | undefined;
  if (tripDurationEntries.length >= 2) {
    // Requiring the *entire* archive to match is unrealistic -- agencies
    // relabel stop/platform IDs over a decade+ of history (confirmed:
    // BART did this around Jan 2026) without the physical alignment
    // actually changing, and the conservative exact-match rule can't
    // tell that apart from a real change. So instead of the whole range,
    // use the longest trailing run of periods (ending at the newest)
    // that all share an identical stop sequence -- i.e. "how long has
    // today's alignment been unchanged," which is also the more useful
    // comparison for a rider than an arbitrary older baseline.
    let start = tripDurationEntries.length - 1;
    while (
      start > 0 &&
      JSON.stringify(tripDurationEntries[start - 1].stopSequence) === JSON.stringify(tripDurationEntries[start].stopSequence)
    ) {
      start--;
    }
    const stableRun = tripDurationEntries.slice(start);
    if (stableRun.length >= 2) {
      const firstEntry = stableRun[0];
      const lastEntry = stableRun[stableRun.length - 1];
      tripDuration = {
        firstLabel: firstEntry.label,
        firstMinutes: firstEntry.durationMinutes,
        lastLabel: lastEntry.label,
        lastMinutes: lastEntry.durationMinutes,
      };
    }
  }
  return tripDuration;
}

/** 4. Every agency's published history (agencies with no listed route are left out). */
export function buildHistoryData(inputs: HistoryBuildInputs) {
  const {
    v2, buildYear, buildYm, buildReport, archiveRoutes, registryBySlug, currentHeadways, routeAliases, retiredRoutes, holidayPeriods,
    sidecarRoutes, sidecarRefDates, sidecarSupplementalPeriods, splitOrigin, coverageBySlug, tripDurationRoutes, hiddenFigures = {},
  } = inputs;
  const hiddenMatched = new Set<HistoryHiddenFigure>();
  let tripDurationUndated = 0;
  const currentYear = new Date().getFullYear();
  const historyData: any[] = [];
  const shapeRouteYears: Record<string, ShapeRouteYear[]> = {};

  // 4. Build per-agency history from per-route change events
  for (const [slug, routeMap] of Object.entries(archiveRoutes)) {
    const registryEntry = registryBySlug.get(slug);
    const current = currentHeadways[slug] ?? {};
    const agencyRoutes: any[] = [];
    const weekendOnlyKeys = weekendOnlyKeysFor(routeAliases[slug]);
    const keptByRoute: Record<string, Array<{ label: string; year: number; weekdayHeadwayMin: number | null }>> = {};
    const scheduleChanges: Record<string, Array<{ v2?: { refDate: string } }>> = {};

    const retired = new Set(retiredRoutes[slug] ?? []);
    for (const [routeShortName, changes] of Object.entries(routeMap)) {
      if (retired.has(routeShortName)) continue;
      let snapshots: Array<{ label: string; year: number; weekdayHeadwayMin: number | null; headwayByPeriod?: HeadwayByPeriod; noTripPeriods?: PeriodKey[]; geometry?: number[][] }>;
      if (v2) {
        // v2: join change files with sidecar entries by period key, drop invalid snapshots,
        // order by real date and keep one snapshot per year (see historyV2Build.ts).
        const candidates: Candidate[] = joinCandidates(holidayPeriods[slug] ? changes.filter(c => !holidayPeriods[slug].has(c.periodKey)) : changes, sidecarRoutes[slug]?.[routeShortName] ?? []);
        const hidden = hideHistoryFigures(routeShortName, buildRouteSnapshots(slug, routeShortName, candidates, buildYear, buildReport, { weekendOnlyRoute: weekendOnlyKeys.has(routeShortName), buildYm, everyScheduleChange: HISTORY_EVERY_SCHEDULE_CHANGE[slug] }), hiddenFigures[slug]);
        for (const e of hidden.matched) hiddenMatched.add(e);
        const all = hidden.snapshots;
        // CIV-5110: the year's main readings feed everything as before; the extra schedule-change readings go on the
        // route as scheduleChanges (route_history reads them; the History page will in CIV-5227).
        const built = all.filter(b => !b.scheduleChange);
        const extra = all.filter(b => b.scheduleChange);
        if (extra.length) scheduleChanges[routeShortName] = extra.map(({ periodKey: _pk, processedAt: _pa, geometry: _g, scheduleChange: _sc, ...snap }) => snap);
        for (const b of built) {
          (shapeRouteYears[slug] ??= []).push({ routeKey: routeShortName, year: b.year, periodKey: b.periodKey, lookupKeys: [routeShortName, ...(splitOrigin[slug]?.[routeShortName] ? [splitOrigin[slug][routeShortName]] : []), ...aliasesFor(routeAliases, slug, routeShortName)] });
        }
        snapshots = built
          .map(({ periodKey: _pk, processedAt: _pa, ...snap }) => ({
            ...snap,
            geometry: isDrawableLineCoordinates(snap.geometry) ? snap.geometry : undefined,
          }));
        keptByRoute[routeShortName] = snapshots;
      } else {
        // Default (origin/main): sort change events chronologically, one snapshot per archived change.
        changes.sort((a, b) => getPeriodKeySortValue(a.periodKey) - getPeriodKeySortValue(b.periodKey));
        snapshots = changes.map(c => {
          const { year, label } = parsePeriodKey(c.periodKey);
          return { label: c.label ?? label, year, weekdayHeadwayMin: c.headway, headwayByPeriod: c.headwayByPeriod, ...(c.noTripPeriods ? { noTripPeriods: c.noTripPeriods } : {}), ...(c.trunkHeadway != null ? { trunkHeadwayMin: c.trunkHeadway } : {}), ...(c.trunkHeadwayByPeriod ? { trunkHeadwayByPeriod: c.trunkHeadwayByPeriod } : {}), geometry: isDrawableLineCoordinates(c.geometry) ? c.geometry : undefined };
        });
      }

      const materializeAllPeriods = coverageBySlug[slug]?.materializeAllPeriods === true;
      // Normal history is change-only. The period-materialization experiment
      // deliberately keeps each archived period so the scrubber can land on
      // a documented schedule even when the route's headway is unchanged.
      // v2: a sidecar-backed snapshot is never dropped for being unchanged (every year the route ran
      // is listed); old change-file snapshots still follow the change-only rule.
      let deduped: any[] = filterSnapshotsForPublish(snapshots, { materializeAllPeriods, keepEveryV2Year: v2 });
      // Default: whether the live endpoint is appended is decided from the archive as origin/main saw it
      // (including any future-dated last point), then future-dated points are dropped: a period after the
      // build year is a feed that has not started, not a past year.
      const lastArchivedYear: number | undefined = deduped[deduped.length - 1]?.year;
      if (!v2) deduped = deduped.filter(s => s.year <= buildYear);

      // Add current Atlas data as the final point whenever it is newer than
      // the archive. Even an unchanged headway gets a current endpoint when
      // the route has a meaningful historical series. In v2 its figures are the current grade
      // (historyBuildCurrent's v2 loader), so the endpoint is marked currentReading: without a
      // v2 body the reader would class it reread and no real change to today would ever compare.
      const manualRoute = BASE_HISTORY
        .find(a => a.slug === slug)?.routes
        .find(r => r.routeShortName === routeShortName);
      const currentRoute = resolveCurrentHistoryRoute(
        { routeShortName, currentRouteShortNames: v2 ? currentRouteShortNamesFor(routeShortName, manualRoute?.currentRouteShortNames, routeAliases[slug]) : manualRoute?.currentRouteShortNames },
        current,
      );
      // v2: a route with no all-day value now (limited, or no stamp) gets no current endpoint:
      // the old fastest-pattern value is never used in its place. Default: origin/main's rule.
      if (currentRoute && (!v2 || currentRoute.headway != null)) {
        const alreadyCurrentYear = v2 ? snapshots.some(s => s.year === currentYear) : lastArchivedYear === currentYear;
        if (!alreadyCurrentYear) {
          deduped.push({
            label: String(currentYear),
            year: currentYear,
            ...(v2 ? { currentReading: true as const } : {}),
            weekdayHeadwayMin: currentRoute.headway,
            headwayByPeriod: currentRoute.headwayByPeriod,
            ...(currentRoute.trunkHeadway != null ? { trunkHeadwayMin: currentRoute.trunkHeadway } : {}),
            ...(currentRoute.trunkHeadwayByPeriod ? { trunkHeadwayByPeriod: currentRoute.trunkHeadwayByPeriod } : {}),
            geometry: currentRoute.geometry,
          });
        }
      }

      // Independent trip-duration comparison: only attaches when the route's
      // stop sequence was identical across every archived period being
      // compared. Never a caveat when unstable -- just omitted, so a rider
      // never sees a comparison that might be comparing two different
      // physical alignments (see docs/roadmap/EXPERIMENT_IDEAS.md).
      // De-dupe by periodKey (routine weekly refreshes can archive the same
      // service period more than once) before looking for a stable run.
      // v2: a trip-duration file is keyed by its feed's END date, so the key is never its label: each
      // period is dated by when its feed ran (the file's refDate, else the same period's v2 sidecar),
      // a period with no such date is left out, and so is one dated after the build month (CIV-1124:
      // BART "Jan 2027"). Default: origin/main's period-key labels.
      const rawTripDurationEntries = tripDurationRoutes[slug]?.[routeShortName] ?? [];
      const uniqueTripDurationEntries = rawTripDurationEntries
        .filter((entry, i) => i === 0 || entry.periodKey !== rawTripDurationEntries[i - 1].periodKey);
      const tripDurationEntries = !v2
        ? uniqueTripDurationEntries.map(entry => ({ ...entry, label: parsePeriodKey(entry.periodKey).label }))
        : uniqueTripDurationEntries
          .flatMap(entry => {
            const refDate = entry.refDate ?? sidecarRefDates[slug]?.[entry.periodKey];
            const label = labelFromRefDate(refDate);
            if (!label) { tripDurationUndated++; return []; }
            return afterBuildMonth(label, Number(refDate!.slice(0, 4)), buildYm) ? [] : [{ ...entry, refDate: refDate!, label }];
          })
          .sort((a, b) => Number(a.refDate) - Number(b.refDate));

      const tripDuration = stableTripDuration(tripDurationEntries);

      // Always require at least 2 snapshot points structurally -- the History
      // UI's oldest-vs-newest display needs a real range regardless of
      // whether a trip-duration comparison also exists for this route.
      // v2: a route with a sidecar-backed snapshot ran in that year, so a single point is listed
      // (every route that ran in a year is drawn). A v1-only single snapshot is still dropped.
      if (deduped.length < 2 && !(v2 && deduped.some(s => s.v2 !== undefined))) continue;

      // Only include if headway actually changed between first and last in
      // normal change-only mode. Materialized periods are intentionally kept
      // even when a route's value stayed constant across the archive. A
      // stable trip-duration comparison is also reason enough to keep a
      // route whose headway itself never changed.
      if (isFlatRouteToSkip(deduped, { materializeAllPeriods, hasTripDuration: !!tripDuration, keepEveryV2Year: v2 })) continue;

      // CIV-5952: a published year whose own reading is limited reads "limited", never another month's number.
      const limited = applyLimitedReadings(slug, routeShortName, deduped, buildReport);
      deduped = limited.snapshots.map(s => (s.geometry && !isDrawableLineCoordinates(s.geometry) ? { ...s, geometry: undefined } : s));
      if (limited.displaced.length) {
        scheduleChanges[routeShortName] = [...(scheduleChanges[routeShortName] ?? []), ...limited.displaced.map(({ geometry: _g, ...snap }) => snap)]
          .sort((a, b) => Number(a.v2?.refDate ?? 0) - Number(b.v2?.refDate ?? 0));
      }

      const routeLongName = currentRoute?.routeLongName
        ?? changes.find(c => c.routeLongName)?.routeLongName
        ?? sidecarRoutes[slug]?.[routeShortName]?.find(e => e.v2.name)?.v2.name
        ?? routeShortName;

      agencyRoutes.push({
        routeShortName,
        routeName: routeLongName,
        currentRouteType: currentRoute?.routeType,
        currentBusSubType: currentRoute?.busSubType,
        snapshots: deduped,
        ...(scheduleChanges[routeShortName] ? { scheduleChanges: scheduleChanges[routeShortName] } : {}),
        tripDuration,
      });
    }

    // Report-only visibility checks (nothing is dropped or changed).
    const currentKeys = v2 ? Object.keys(current) : [];
    if (v2) buildReport.visibility.push(visibilityCheck(slug, keptByRoute, currentKeys, buildYear, key =>
      resolveCurrentHistoryRoute({ routeShortName: key, currentRouteShortNames: currentRouteShortNamesFor(key, undefined, routeAliases[slug]) }, current) != null,
      { urls: registryEntry?.supplementalFeedUrls ?? [], sidecarPeriodsByUrl: sidecarSupplementalPeriods[slug] }));

    if (agencyRoutes.length === 0) continue;

    // Sort routes by magnitude of change (biggest % shift first)
    agencyRoutes.sort((a, b) => {
      // A weekend-only route has no weekday value to compare: it sorts as unchanged.
      const pct = (r: any[]) => r[0].weekdayHeadwayMin == null || r[r.length - 1].weekdayHeadwayMin == null ? 0 : Math.abs(r[r.length - 1].weekdayHeadwayMin / r[0].weekdayHeadwayMin - 1);
      return pct(b.snapshots) - pct(a.snapshots);
    });

    const name = registryEntry?.name ?? slug;
    const region = registryEntry?.region ?? '';
    const center = registryEntry?.center;

    historyData.push({
      slug,
      name,
      region,
      center,
      coverageYears: coverageBySlug[slug]?.coverageYears?.filter(y => y <= buildYear),
      routes: agencyRoutes,
    });
    console.log(`  ${name}: ${agencyRoutes.length} routes with changes`);
  }
  // CIV-5448: an entry that hid nothing is warned about, never thrown: a stale entry must not stop every agency's History.
  const hiddenFigureMisses = v2 ? Object.entries(hiddenFigures).flatMap(([slug, entries]) => entries.filter(e => !hiddenMatched.has(e)).map(e => hiddenFigureMiss(slug, e))) : [];
  return { historyData, shapeRouteYears, tripDurationUndated, hiddenFigureMisses };
}
