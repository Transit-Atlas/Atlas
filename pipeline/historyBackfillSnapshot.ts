/**
 * The history backfill scripts' shared snapshot steps (CIV-3683, refactor P6-g): writeBackfillSnapshot, which the CDTA and GCRTA
 * backfills used to copy (it writes each changed route's snapshot and the agency's latest.json to atlas-archive), and
 * snapshotRoutes, which the MBTA and NORTA dry-run backfills used to copy (each route's Weekday headline and the
 * snapshots that differ from the previous feed's). writeChangedSnapshots is the write itself, shared with the MDB backfill (CIV-5209).
 */
import { backfillRouteKey } from './historyRouteKey.js';
import { historyHeadlineWins, weekdayHeadlines } from './historyHeadlinePick.js';
import { historyNoTripPeriods, type NoTripPeriodsByRoute } from './noTripPeriods.js';
import { r2GetArchive, r2PutArchiveJson } from './r2.js';
import type { HeadwayByPeriod } from '../shared/config.js';

export async function writeBackfillSnapshot(slug: string, geojson: string, periodKey: string) {
  const fc = JSON.parse(geojson) as { features: Array<{ properties: Record<string, unknown> }> };
  const current = weekdayHeadlines(fc.features, backfillRouteKey, 'smallest');
  const { changed } = await writeChangedSnapshots(slug, periodKey, current, (route, prevHeadway, processedAt) =>
    ({ headway: route.headway, prevHeadway, tier: route.tier, routeLongName: route.routeLongName ?? null, processedAt }));
  return { changed, total: Object.keys(current).length };
}

/**
 * CIV-5209: the backfills' shared write (writeBackfillSnapshot here and backfill-mdb-history.ts both copied it): each
 * route whose headline differs from the agency's latest.json gets a snapshot at `periodKey` with the body `bodyOf`
 * gives, written 20 at a time, then latest.json. A dry run reads and writes nothing and diffs against `previous`.
 */
export async function writeChangedSnapshots<R extends { headway: number }>(
  slug: string,
  periodKey: string,
  current: Record<string, R>,
  bodyOf: (route: R, prevHeadway: number | null, processedAt: string, routeShortName: string) => Record<string, unknown>,
  options: { dryRun?: boolean; previous?: Record<string, { headway: number }> } = {},
) {
  const latestKey = `history/${slug}/latest.json`;
  let prev: Record<string, { headway: number }> = options.previous ?? {};
  if (!options.dryRun) {
    try {
      const raw = await r2GetArchive(latestKey);
      if (raw) prev = JSON.parse(raw).routes ?? {};
    } catch { /* first run */ }
  }

  const processedAt = new Date().toISOString();
  const writes: Array<() => Promise<void>> = [];
  const snapshots: Array<{ key: string; body: string }> = [];
  const changed: string[] = [];

  for (const [routeShortName, route] of Object.entries(current)) {
    const prevHeadway = prev[routeShortName]?.headway ?? null;
    if (prevHeadway !== null && prevHeadway === route.headway) continue;
    changed.push(routeShortName);
    const key = `history/${slug}/${routeShortName}/${periodKey}.json`;
    const body = JSON.stringify(bodyOf(route, prevHeadway, processedAt, routeShortName));
    snapshots.push({ key, body });
    writes.push(() => r2PutArchiveJson(key, body));
  }

  const latest = Object.fromEntries(Object.entries(current).map(([sn, r]) => [sn, { headway: r.headway }]));
  if (!options.dryRun) {
    const CHUNK = 20;
    for (let i = 0; i < writes.length; i += CHUNK) {
      await Promise.all(writes.slice(i, i + CHUNK).map(fn => fn()));
    }
    await r2PutArchiveJson(latestKey, JSON.stringify({ processedAt, routes: latest }));
  }
  return { changed, latest, snapshots };
}

export function snapshotRoutes(slug: string, geojson: string, previous: Record<string, { headway: number }>, periodKey: string, noTripPeriodsByRoute?: NoTripPeriodsByRoute) {
  const fc = JSON.parse(geojson) as { features: Array<{ properties: Record<string, unknown> }> };
  const noTrips = historyNoTripPeriods(fc.features, backfillRouteKey, noTripPeriodsByRoute);
  const current: Record<string, { headway: number; tier: string | null; routeLongName?: string; headwayByPeriod?: HeadwayByPeriod }> = {};
  for (const feature of fc.features) {
    const properties = feature.properties;
    if (properties.day !== 'Weekday' || properties.directionId !== 0) continue;
    const route = backfillRouteKey(properties);
    if (!route) continue;
    const headway = properties.headway == null ? null : Number(properties.headway);
    if (headway == null) continue;
    // CIV-1081: a feature with period values beats one with none (historyHeadlinePick.ts).
    if (historyHeadlineWins({ headway, headwayByPeriod: properties.headwayByPeriod as HeadwayByPeriod | undefined }, current[route])) {
      current[route] = {
        headway,
        tier: properties.tier == null ? null : String(properties.tier),
        routeLongName: properties.routeLongName ? String(properties.routeLongName) : undefined,
        headwayByPeriod: properties.headwayByPeriod as HeadwayByPeriod | undefined,
      };
    }
  }
  const snapshots = Object.entries(current)
    .filter(([route, value]) => previous[route]?.headway !== value.headway)
    .map(([route, value]) => ({
      key: `history/${slug}/${route}/${periodKey}.json`,
      route,
      headway: value.headway,
      prevHeadway: previous[route]?.headway ?? null,
      tier: value.tier,
      routeLongName: value.routeLongName ?? null,
      headwayByPeriod: value.headwayByPeriod ?? null,
      noTripPeriods: noTrips[route] ?? null,
    }));
  return { current, snapshots };
}
