/** Release diff gate: the per-agency artifact summary the checks compare (CIV-4129, split out of releaseDiff.ts). */
import { type EndedRoute } from './seasonalPause.js';
import { type DayTrips, type LineService } from './ordinaryService.js';
import type { StackedTimetables } from './stackedTimetables.js';
import { createHash } from 'node:crypto';
import { tallyDepartures } from '../shared/combinedService.js';
import { findModeOverride, getGtfsModeName, VIRTUAL_LRT_MODE } from '../shared/modes.js';
import { countArtifacts, lineKeyOf, type ArtifactCounts } from './dropGuard.js';
import { TIER_RANK } from './headway-utils.js';
import { PERIOD_KEYS } from '../shared/config.js';
import { routeFilterHeadway } from '../shared/routeHeadwayFilter.js';
import { median } from '../shared/segmentStats.js';
import { routeReading } from '../shared/routeReading.js';
import { withoutSavedMarks } from '../shared/steadyCardRows.js';
import type { ShapeProperties } from '../shared/cardTypes.js';
import { stopsJsonPoints, type LatLon } from './agencyIdentity.js';
import { placePoints as agencyPlacePoints } from '../shared/agencyPlace.js';
import { GATE_TIERS, GATE_DAYS } from './releaseDiffRules.js';

/** A line out for the week: its trips in an ordinary week, and what a rename is matched by. `ends`: its 'start|end' pairs. */
export interface OutLine { trips: DayTrips; routeIds: string[]; name?: string; ends: string[] }

export interface CarriedService {
  /** The lines out for the week. */
  out?: Record<string, OutLine>;
  /** Every line's ordinary trips as last known, where the file ends before its next ordinary week and so can't say. */
  ordinary?: Record<string, DayTrips>;
}

export interface ArtifactSummary {
  counts: ArtifactCounts;
  /** Top-level atlasSchemaVersion, or null for artifacts that predate it. */
  schemaVersion?: number | null;
  /** Mode labels (GTFS base types via shared/modes) present in the route lines. */
  modes: string[];
  /** sha256 of the route line features, ignoring top-level stamps and the marks a release build saves on them (CIV-8093). */
  contentHash: string;
  /**
   * One `line|start|end` signature per distinct route line shape. CIV-3961: every per-route check below keys by line
   * (lineKeyOf: the short name, or the id without one), so a feed that pairs or splits its route ids is still compared
   * line by line (STL, #2094).
   */
  routeSignatures: string[];
  /** CIV-3961: each line's route ids, so a seasonal pause (resumingRoutes, keyed by route id) can be read per line. */
  lineRouteIds?: Record<string, string[]>;
  /** CIV-4307: each line's route long name, so a line whose short name changed (40 to 40x) is read as renamed, not lost. */
  lineLongNames?: Record<string, string>;
  /**
   * Routes with trips in the feed but none in the read week, and the first later date each runs (CIV-1076).
   * A route live has that is missing here but listed is a seasonal pause, not a loss.
   */
  resumingRoutes?: Record<string, string>;
  /** CIV-3974: routes with trips in the feed but none in the read week or later, and the calendar that served each last. */
  endedRoutes?: Record<string, EndedRoute>;
  /** CIV-5563: route ids with trips in the anchor week (the week after the run date), or (CIV-6064) in the ordinary weeks either side of a holiday week, that the week read has none of. A lost line with one is never passed as plain. */
  anchorWeekRoutes?: string[];
  /** CIV-6050: each line's trips in the week read and in the feed's ordinary weeks (ordinaryServiceByLine); older artifacts lack it. */
  ordinaryService?: Record<string, LineService>;
  /** CIV-6325: timetables that normally replace each other, all running on dates this output was read from; most have none. */
  stackedTimetables?: StackedTimetables[];
  /** CIV-6050: the week read is a holiday or break week; absent in an ordinary one. */
  unusualWeek?: 'holiday' | 'break';
  /** CIV-6050: the lines this output left out for the week, still to be looked for (carriedService.ts); most have none. */
  carriedService?: CarriedService;
  /** CIV-6050: each line's trips per day type as the output has them (departuresInDay), the baseline where ordinaryService is missing. */
  lineTrips?: Record<string, DayTrips>;
  /** CIV-6050: the content key of the zip the output was built from (builtFrom.feed), so a move within one file is known. */
  builtFeed?: string;
  /** CIV-4398: every route's last service date in the feed (YYYYMMDD); older artifacts lack it. */
  routeLastDates?: Record<string, string>;
  /** Median weekday headway per route, from the route lines' `headway`. Names a route-shift's minutes. */
  weekdayHeadways: Record<string, number>;
  /**
   * The map filter's value per route, day and period ('Weekday|midday|routeId'): the worst direction's
   * routeFilterHeadway, the rule the visible frequency filter applies (CIV-117 item 2). Routes with no
   * qualifying service in a period have no entry. Optional: older summaries fall back to weekdayHeadways.
   */
  filterHeadways?: Record<string, number>;
  /**
   * Most frequent weekday tier per route across its directions and variants
   * ('10' ... 'infrequent'). Tiers outside the headway scale ('span', legacy
   * rail '5'/'8') are left out, so they never count as a tier change.
   */
  weekdayTiers: Record<string, string>;
  /**
   * Every weekday route/direction ('routeId|directionId') mapped to whether any
   * of its weekday lines carries a headway. Lets the gate see one direction
   * lose its headway while the other keeps it (kalamazoo 1, #710).
   */
  weekdayDirectionHeadway: Record<string, boolean>;
  /**
   * CIV-3657: each weekday route/direction's ('routeId|directionId') first and last trip start, in minutes after the
   * service day's midnight (the route lines' tripStartFirst / tripStartLast). Optional: older summaries skip span-shift.
   */
  weekdaySpans?: Record<string, [number, number]>;
  /**
   * Route line features per day type (GATE_DAYS). Optional: summaries built
   * without it skip the day-lost / day-shrunk checks instead of reading as 0.
   */
  dayFeatures?: Record<string, number>;
  /** Mean of the route line endpoints, [lon, lat], or null with no lines. */
  centroid: [number, number] | null;
  /**
   * Where the agency runs, [lat, lon], for the wrong-place check (CIV-3282): the stops index, the route file's stop
   * points (#2062) and every route line's two ends (shared/agencyPlace.ts). The stops index holds only stops some line
   * lists in stopOrder, so on its own it can cover one corridor of a network (Ontario Northland: 8 of 223 stops).
   * Optional: older summaries skip the check.
   */
  placePoints?: LatLon[];
}

export interface ServiceWindow {
  start?: string | null;
  end?: string | null;
  /** Latest calendar end (calendar.txt / calendar_dates), when it differs from `end`. */
  calendarEnd?: string | null;
  /** CIV-5982: feed_info.txt's own end, for the hold on a passed one under a placeholder calendar. */
  feedInfoEnd?: string | null;
  /** Expiry of the feed the live data was built from: a future start is red while it still runs (#1144). */
  liveFeedExpiry?: string | null;
  /**
   * Expiry of an expiredFeedPin that approved this exact feed (#1036, CIV-3028). An already-live
   * agency whose service ended on that date is yellow, so code changes can reach its pinned timetable.
   */
  pinnedExpiry?: string | null;
  /** CIV-6242: the end of the live file, when it has ended and this output is its usual week in place of a holiday or break week. */
  usualAfterEnd?: string | null;
  /** CIV-3979: the new feed's feed_info contact (email or url), for a publisher hold's email. */
  contact?: string | null;
  /** CIV-6258: the feed's weekday services when no trip in it runs on a weekday (weekdayServicesWithoutTrips); refresh and rebuild, not publish. */
  weekdayWithoutTrips?: string[];
  /** CIV-7883: the lines left out here because another agency shows them (shownElsewhere): line -> that agency. */
  shownElsewhere?: Record<string, string>;
}

interface LineFeature {
  geometry?: { type?: string; coordinates?: unknown } | null;
  properties?: Record<string, unknown> | null;
}

function lineEndpoints(geometry: LineFeature['geometry']): [number[], number[]] | null {
  const coords = geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length === 0) return null;
  const line = (geometry?.type === 'MultiLineString' ? coords.flat() : coords) as number[][];
  const first = line[0];
  const last = line[line.length - 1];
  return Array.isArray(first) && Array.isArray(last) ? [first, last] : null;
}

const roundCoord = (point: number[]) => `${Number(point[0]).toFixed(3)},${Number(point[1]).toFixed(3)}`;

/**
 * The mode label the gate compares: the published route_type, or the agency's listed correction
 * for it (config modeOverrides), so a feed that relabels a route the override already covers does
 * not read as a lost mode (#861). Light rail (virtual mode 100) keeps the tram/light rail label.
 */
function gateModeName(p: Record<string, unknown>, slug: string | undefined): string {
  const routeType = p.routeType == null || p.routeType === '' ? 3 : p.routeType as number;
  const override = slug ? findModeOverride({
    agencySlug: slug,
    routeType,
    routeShortName: p.routeShortName as string | null | undefined,
    routeLongName: p.routeLongName as string | null | undefined,
  }) : undefined;
  if (!override) return getGtfsModeName(routeType);
  return getGtfsModeName(override.mode === VIRTUAL_LRT_MODE ? 0 : override.mode);
}

/** Summarize a route artifact (and its stops index) for the gate. Pass the slug to apply its mode overrides. */
export function summarizeArtifact(geojson: string, stopsJson: string | null, slug?: string): ArtifactSummary {
  const counts = countArtifacts(geojson, stopsJson);
  const parsed = JSON.parse(geojson) as { features?: LineFeature[]; atlasSchemaVersion?: unknown; carriedService?: CarriedService; stackedTimetables?: StackedTimetables[]; unusualWeek?: 'holiday' | 'break'; resumingRoutes?: Record<string, string>; endedRoutes?: Record<string, EndedRoute>; anchorWeekRoutes?: string[]; routeLastDates?: Record<string, string>; ordinaryService?: Record<string, LineService>; builtFrom?: { feed?: string } };
  const features = (parsed.features ?? [])
    .filter(f => f.geometry?.type === 'LineString' || f.geometry?.type === 'MultiLineString');
  const modes = new Set<string>();
  const signatures = new Set<string>();
  const headways: Record<string, number[]> = {};
  const tiers: Record<string, string> = {};
  const directionHeadway: Record<string, boolean> = {};
  const dayFeatures: Record<string, number> = Object.fromEntries(GATE_DAYS.map(day => [day, 0]));
  const filterHeadways: Record<string, number> = {};
  const routeDayRows = new Map<string, Record<string, unknown>[]>();
  const spans: Record<string, [number, number]> = {};
  const lineRouteIds: Record<string, Set<string>> = {};
  const lineLongNames: Record<string, string> = {};
  const lineTrips: Record<string, DayTrips> = {};
  let lonSum = 0;
  let latSum = 0;
  let points = 0;
  for (const feature of features) {
    const p = feature.properties ?? {};
    if (p.routeId == null) continue;
    // CIV-3961: keyed by line, not route id (the name stays: every map below is per line now).
    const routeId = lineKeyOf(p);
    (lineRouteIds[routeId] ??= new Set()).add(String(p.routeId));
    if (typeof p.routeLongName === 'string' && p.routeLongName.trim() && !lineLongNames[routeId]) lineLongNames[routeId] = p.routeLongName.trim();
    if (typeof p.day === 'string' && p.day in dayFeatures) {
      dayFeatures[p.day]++;
      const trips = (lineTrips[routeId] ??= [0, 0, 0]);
      if (typeof p.departuresInDay === 'number') tallyDepartures(trips, GATE_DAYS.indexOf(p.day as (typeof GATE_DAYS)[number]), p.departuresInDay);
    }
    modes.add(gateModeName(p, slug));
    const ends = lineEndpoints(feature.geometry);
    if (ends) {
      signatures.add(`${routeId}|${roundCoord(ends[0])}|${roundCoord(ends[1])}`);
      for (const pt of ends) { lonSum += Number(pt[0]); latSum += Number(pt[1]); points++; }
    }
    const headway = Number(p.headway);
    const hasHeadway = p.headway != null && Number.isFinite(headway) && headway > 0;
    if (p.day === 'Weekday' && hasHeadway) {
      (headways[routeId] ??= []).push(headway);
    }
    if (p.day === 'Weekday') {
      const key = `${routeId}|${p.directionId == null ? '' : String(p.directionId)}`;
      directionHeadway[key] = (directionHeadway[key] ?? false) || hasHeadway;
      const first = p.tripStartFirst, last = p.tripStartLast;
      if (typeof first === 'number' && typeof last === 'number' && Number.isFinite(first) && Number.isFinite(last)) {
        const span = spans[key];
        spans[key] = span ? [Math.min(span[0], first), Math.max(span[1], last)] : [first, last];
      }
    }
    if (typeof p.day === 'string' && p.day in dayFeatures) {
      (routeDayRows.get(`${p.day}|${routeId}`) ?? routeDayRows.set(`${p.day}|${routeId}`, []).get(`${p.day}|${routeId}`)!).push(p);
      // Kept on purpose (CIV-3944): the whole-day figure stays the largest over rows, because routeReading gives no
      // all-day figure for some routes (30 of 132,807 figures) and route-shift needs one to compare.
      const allDayMax = routeFilterHeadway(p, 'all');
      if (allDayMax != null) {
        const key = `${p.day}|all|${routeId}`;
        filterHeadways[key] = Math.max(filterHeadways[key] ?? 0, allDayMax);
      }
    }
    const tier = p.tier == null ? '' : String(p.tier);
    if (p.day === 'Weekday' && GATE_TIERS.has(tier) && (tiers[routeId] == null || TIER_RANK[tier] < TIER_RANK[tiers[routeId]])) {
      tiers[routeId] = tier;
    }
  }
  // CIV-3944: each period's figure is the route's own reading, as the MCP and the map read it (CIV-4258: through the
  // shared reader itself, shared/routeReading.ts; the pipeline never imports src/, CIV-3184).
  for (const [dayRoute, rows] of routeDayRows) {
    const [day, ...rest] = dayRoute.split('|');
    const routeId = rest.join('|');
    for (const period of PERIOD_KEYS) {
      const value = routeReading(rows as unknown as ShapeProperties[], period).filter.wait;
      if (value != null) filterHeadways[`${day}|${period}|${routeId}`] = value;
    }
  }
  return {
    counts,
    schemaVersion: typeof parsed.atlasSchemaVersion === 'number' ? parsed.atlasSchemaVersion : null,
    modes: [...modes].sort(),
    contentHash: createHash('sha256').update(JSON.stringify(features.map(f => (f.properties ? { ...f, properties: withoutSavedMarks(f.properties) } : f)))).digest('hex'),
    routeSignatures: [...signatures].sort(),
    lineRouteIds: Object.fromEntries(Object.entries(lineRouteIds).map(([line, ids]) => [line, [...ids].sort()])),
    ...(Object.keys(lineLongNames).length ? { lineLongNames } : {}),
    ...(parsed.resumingRoutes && Object.keys(parsed.resumingRoutes).length ? { resumingRoutes: parsed.resumingRoutes } : {}),
    ...(parsed.endedRoutes && Object.keys(parsed.endedRoutes).length ? { endedRoutes: parsed.endedRoutes } : {}),
    ...(parsed.anchorWeekRoutes?.length ? { anchorWeekRoutes: parsed.anchorWeekRoutes } : {}),
    ...(parsed.routeLastDates && Object.keys(parsed.routeLastDates).length ? { routeLastDates: parsed.routeLastDates } : {}),
    ...(parsed.ordinaryService ? { ordinaryService: parsed.ordinaryService } : {}),
    ...(parsed.stackedTimetables?.length ? { stackedTimetables: parsed.stackedTimetables } : {}),
    ...(parsed.unusualWeek ? { unusualWeek: parsed.unusualWeek } : {}),
    ...(parsed.carriedService ? { carriedService: parsed.carriedService } : {}),
    lineTrips,
    ...(parsed.builtFrom?.feed ? { builtFeed: parsed.builtFrom.feed } : {}),
    weekdayHeadways: Object.fromEntries(Object.entries(headways).map(([id, values]) => [id, median(values) ?? NaN])),
    weekdayTiers: tiers,
    weekdayDirectionHeadway: directionHeadway,
    weekdaySpans: spans,
    filterHeadways,
    dayFeatures,
    centroid: points ? [lonSum / points, latSum / points] : null,
    placePoints: agencyPlacePoints(stopsJsonPoints(stopsJson), parsed.features ?? []),
  };
}

