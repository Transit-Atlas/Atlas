/** The weekly refresh's History snapshot writer (CIV-4131, split out of refresh.ts). */
import '../loadEnv.js';
import { r2PutArchiveJson, r2GetArchive } from '../r2.js';
import type { HeadwayByPeriod } from '../../shared/config.js';
import { historyHeadlineWins } from '../historyHeadlinePick.js';
import { historyNoTripPeriods, type NoTripPeriodsByRoute } from '../noTripPeriods.js';
import { historyRouteKey } from '../historyRouteKey.js';
import { routeGradeByPeriod } from '../../shared/routeGradeByPeriod.js';
import { baselineFingerprint, buildV2Routes, fingerprintChanged, fingerprintOf, r2ArchiveSink, historyListLowEnd, historyListLowEndByPeriod, type LatestRouteEntry } from '../historyV2.js';
import { writeRefreshSidecar, type HistoryV2Input } from '../historyRefreshSidecar.js';
import { historySupersedeEnabled } from '../historyV2Flag.js';
import { historyGeometryForRoute } from '../historyGeometry.js';

// All agencies with a feedUrl get history snapshots — no manual opt-in needed.

interface RouteSummary {
  headway: number;
  tier: string | null;
  routeLongName?: string;
  headwayByPeriod?: HeadwayByPeriod;
  /** CIV-555: the route's shared-stretch value (historyListLowEnd), when better than the headway, and per period. */
  trunkHeadway?: number;
  trunkHeadwayByPeriod?: HeadwayByPeriod;
}


/**
 * History v2 is an explicit opt-in (ATLAS_HISTORY_V2=1): it writes an immutable sidecar
 * history-v2/{slug}/{periodKey}.json to the archive bucket and adds weekday/sat/sun
 * fingerprints to latest.json. Off by default, so a normal refresh writes exactly what it did.
 */
export async function writeHistorySnapshot(slug: string, geojson: string, feedExpiry: string | null, feedVersion: string | null, v2Input?: HistoryV2Input, noTripPeriodsByRoute?: NoTripPeriodsByRoute): Promise<string> {
  const fc = JSON.parse(geojson) as { features: Array<{ properties: Record<string, unknown> }> };
  // CIV-471: the weekday periods each route runs no trip at all; History reads them for "No midday buses".
  const noTrips = historyNoTripPeriods(fc.features, p => historyRouteKey(p), noTripPeriodsByRoute);
  const current: Record<string, RouteSummary> = {};
  for (const f of fc.features) {
    const p = f.properties;
    if (p.day !== 'Weekday' || p.directionId !== 0) continue;
    const sn = historyRouteKey(p);
    if (!sn) continue;
    const h = p.headway != null ? Number(p.headway) : null;
    if (h == null) continue;
    const t = p.tier != null ? String(p.tier) : null;
    const ln = p.routeLongName ? String(p.routeLongName) : undefined;
    const byp = p.headwayByPeriod as HeadwayByPeriod | undefined;
    // CIV-1081: a feature with period values beats one with none (historyHeadlinePick.ts).
    if (historyHeadlineWins({ headway: h, headwayByPeriod: byp }, current[sn])) {
      current[sn] = {
        headway: h, tier: t,
        routeLongName: ln ?? current[sn]?.routeLongName,
        headwayByPeriod: byp ?? undefined,
      };
    }
  }
  // CIV-555: each route's shared-stretch value from all its Weekday features, for History's "every 8–60".
  const weekdayByRoute = new Map<string, Array<Record<string, unknown>>>();
  for (const f of fc.features) {
    if (f.properties.day !== 'Weekday') continue;
    const sn = historyRouteKey(f.properties);
    if (sn && current[sn]) (weekdayByRoute.get(sn) ?? weekdayByRoute.set(sn, []).get(sn)!).push(f.properties);
  }
  for (const [sn, route] of Object.entries(current)) {
    // GitHub #1515 (CIV-4851): each part of the day's figure is the route's map grade (the filter value, worst across its
    // Weekday features), by the map's own reader (routeGradeByPeriod over routeFilterReading), not direction 0's own headway: Brampton 1 Evening read 20
    // while the map and route_frequency graded it 37.
    route.headwayByPeriod = (routeGradeByPeriod(weekdayByRoute.get(sn) ?? []) as HeadwayByPeriod | undefined) ?? route.headwayByPeriod;
    const t = historyListLowEnd(weekdayByRoute.get(sn) ?? []);
    if (t != null && t < route.headway) route.trunkHeadway = t;
    const tp = historyListLowEndByPeriod(weekdayByRoute.get(sn) ?? [], route.headwayByPeriod);
    if (tp) route.trunkHeadwayByPeriod = tp;
  }

  // Load previous headways from agency-level latest.json (compact baseline for diffing).
  const latestKey = `history/${slug}/latest.json`;
  let prev: Record<string, LatestRouteEntry & { headway: number }> = {};
  try {
    const raw = await r2GetArchive(latestKey);
    if (raw) prev = JSON.parse(raw).routes ?? {};
  } catch { /* first run for this agency */ }

  // Key by feed_end_date (distinct service period). Fallback to feed_version, then today.
  const periodKey = feedExpiry ?? feedVersion ?? new Date().toISOString().slice(0, 10);
  const processedAt = new Date().toISOString();
  const changed: string[] = [];

  let v2Routes: ReturnType<typeof buildV2Routes>['routes'] | undefined;
  let collisionNote = '';
  if (v2Input) {
    const r2 = await import('../r2.js');
    const written = await writeRefreshSidecar(slug, periodKey, fc.features, v2Input, { sink: await r2ArchiveSink(), peek: key => r2.r2GetArchive(key), list: prefix => r2.r2ListArchive(prefix), supersede: historySupersedeEnabled() });
    v2Routes = written.routes;
    collisionNote = written.note;
  }

  // Collect per-route writes — only for routes whose headway changed.
  const routeWrites: Array<() => Promise<void>> = [];
  for (const [routeShortName, route] of Object.entries(current)) {
    const prevHeadway = prev[routeShortName]?.headway ?? null;
    // v2: a change is a different weekday/sat/sun headline; unknown (including any old
    // baseline) is a wildcard, so old -> new is not a change by itself.
    const unchanged = v2Routes && v2Routes[routeShortName]
      ? prev[routeShortName] !== undefined && !fingerprintChanged(baselineFingerprint(prev[routeShortName]), fingerprintOf(v2Routes[routeShortName]))
      : prevHeadway !== null && prevHeadway === route.headway;
    if (unchanged) continue;
    changed.push(routeShortName);
    const key = `history/${slug}/${routeShortName}/${periodKey}.json`;
    // Capture the route's geometry at this historical period for map rendering in History app (AI-162, AI-161)
    // Only a real line is stored; routes with no map shape (Point features) store null.
    const geometry = historyGeometryForRoute(fc.features, routeShortName);
    const body = JSON.stringify({ headway: route.headway, prevHeadway, tier: route.tier, routeLongName: route.routeLongName ?? null, headwayByPeriod: route.headwayByPeriod ?? null, ...(route.trunkHeadway != null ? { trunkHeadway: route.trunkHeadway } : {}), ...(route.trunkHeadwayByPeriod ? { trunkHeadwayByPeriod: route.trunkHeadwayByPeriod } : {}), noTripPeriods: noTrips[routeShortName] ?? null, geometry, processedAt });
    routeWrites.push(() => r2PutArchiveJson(key, body));
  }

  // Flush in chunks of 20 to avoid overwhelming R2 on first run for large agencies (e.g. TTC).
  const CHUNK = 20;
  for (let i = 0; i < routeWrites.length; i += CHUNK) {
    await Promise.all(routeWrites.slice(i, i + CHUNK).map(fn => fn()));
  }

  // Always update latest.json as the baseline for the next diff.
  await r2PutArchiveJson(latestKey, JSON.stringify({
    processedAt,
    routes: Object.fromEntries(Object.entries(current).map(([sn, r]) => {
      const rec = v2Routes?.[sn];
      if (!rec) return [sn, { headway: r.headway }];
      const fp = fingerprintOf(rec);
      return [sn, { headway: r.headway, v: 2, wk: fp.wk, sat: fp.sat, sun: fp.sun }];
    })),
  }));

  if (changed.length === 0) return `unchanged${collisionNote}`;
  return `${changed.length} route${changed.length !== 1 ? 's' : ''} changed (${changed.slice(0, 4).join(', ')}${changed.length > 4 ? '…' : ''})${collisionNote}`;
}
