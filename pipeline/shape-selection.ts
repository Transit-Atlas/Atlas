import { MIN_TRIPS } from './convergingOrigins.js';
import type { GtfsData, GtfsRoute } from '../types/gtfs.js';
import { resolveDisplayHeadsign } from '../shared/headsignDisplay.js';
import { haversineDistance } from './utils.js';
import { lastOpenStopByTrip } from './lastOpenStop.js';
import type { GeoJsonFeature } from './geojson-types.js';
import type { DayType } from '../shared/dayTypes.js';
import { totalDepartures } from '../shared/combinedService.js';
import { SHORT_TURN_LEN_RATIO } from '../shared/rules/limits.js';
import { MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency.js';
import { readStopTimes } from './stopTimesView.js';

/**
 * Real geographic length (meters), not raw point count — a shape's point count
 * reflects how densely it was digitized, not its actual distance. Using point
 * count as a length proxy let a sparsely-digitized-but-dominant shape (e.g.
 * STAR Rennes 77: 439 of ~560 direction-1 trips, 374 points) fall below the
 * short-turn threshold against a rarely-used, densely-digitized shape (18
 * trips, 561 points), silently filtering out nearly all of that direction's
 * real departures at phase 1 (#249).
 */
function shapeLengthMeters(points: [number, number][] | undefined): number {
  if (!points || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineDistance(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  }
  return total;
}

export interface ShapeSelectionContext {
  shapeById: Map<string, [number, number][]>;
  shapeCounts: Map<string, Map<string, number>>;
  headsignShapeCounts: Map<string, Map<string, number>>;
  headsignDisplayShape: Map<string, string>;
  /** Representative headsign shape selected from trips active on that day type. */
  headsignDisplayShapeByDay: Map<string, string>;
  routeDirToHeadsign: Map<string, string>;
  routeDirToDisplayShape: Map<string, string>;
  routeDirToAnalysisShapes: Map<string, Set<string>>;
  shapeFilterForPhase1: Map<string, Set<string>>;
  /** CIV-1720: per headsign key, the shapes in shapeFilterForPhase1 that only a day's pick added. */
  dayPickShapes: Map<string, Set<string>>;
  lastStopByTrip: Map<string, string>;
  stopNameById: Map<string, string>;
}

function busAnalysisShapeIds(shapeEntries: { sid: string; trips: number; len: number }[]): Set<string> {
  if (shapeEntries.length === 0) return new Set();
  const clusters: { shapeIds: string[]; trips: number; repLen: number }[] = [];
  for (const e of shapeEntries) {
    const tol = Math.max(10, Math.round(e.len * 0.01));
    const cluster = clusters.find(c => Math.abs(c.repLen - e.len) <= tol);
    if (cluster) {
      cluster.shapeIds.push(e.sid);
      cluster.trips += e.trips;
    } else {
      clusters.push({ shapeIds: [e.sid], trips: e.trips, repLen: e.len });
    }
  }
  const maxLen = Math.max(...shapeEntries.map(e => e.len));
  const shapeIds = new Set<string>();
  for (const c of clusters) {
    if (c.repLen >= maxLen * SHORT_TURN_LEN_RATIO) {
      for (const sid of c.shapeIds) shapeIds.add(sid);
    }
  }
  const totalTrips = totalDepartures(shapeEntries.map(e => e.trips));
  const coveredTrips = totalDepartures(shapeEntries.filter(e => shapeIds.has(e.sid)).map(e => e.trips));
  // Length normally correlates inversely with trip share (a real short-turn is both shorter
  // AND rarer), but that can invert: a rarely-used long detour/extension can be the single
  // longest shape while carrying a small minority of trips (STAR Rennes 77 direction 1: the
  // longest shape had 18 of 560 trips — 3%). Trusting length alone then excludes the shape
  // nearly all real trips actually use. If the length-qualifying set covers less than half
  // of all trips, it's not capturing the dominant pattern — fall back to trip volume instead.
  if (shapeIds.size === 0 || coveredTrips < totalTrips * 0.5) {
    shapeIds.clear();
    const winning = clusters.sort((a, b) => b.trips - a.trips)[0];
    if (winning) for (const sid of winning.shapeIds) shapeIds.add(sid);
  }
  return shapeIds;
}

/**
 * CIV-1718 (#1543): the shapes above are picked from trip counts across all days, so a pattern
 * that runs on one day type only can lose to a busier one from another day, and phase 1 then
 * drops every trip that day. Medicine Hat 30: the 8 weekday full loops (shape 257) lost to the
 * weekend half-loop (322), and the route had no Weekday row. When the chosen shapes run no trip
 * at all on a day, that day's own pick is added; a day they serve at all changes nothing, so a
 * day's short turns and minority patterns stay out as before.
 * #1607: unless they run under DAY_PICK_MIN_SHARE of that day's trips, include a shape the day never runs (so other
 * days set the pick), and the day's own pick, counting only patterns with MIN_SCHEDULE_DEPARTURES that day, makes up
 * the rest (Ulster UPL-EB: Saturday's long trips share the weekday headsign, so the all-days pick ran 2 of the 8 weekday
 * trips and the row lost its figure). That pick is the day's main service, so it is not listed in dayPickShapes. Dry run
 * 48928040978 of a wider version split Beaver County 3's rows and lost Ontario Northland's coach line.
 * The day's pick is added only when it carries DAY_PICK_MIN_SHARE of that day's trips, so it is
 * the day's whole service. A day split between patterns stays as before: Barrie 8A on Sundays
 * runs two hourly legs that meet at the downtown terminal, and the pick would keep one of them
 * on a 13-13 tie. In the 530-agency dry run, picks covered all or at least 80% of their day
 * (Space Coast 29 Saturday: 8 of 10, the other 2 on a 2-stop piece), or 74% and under.
 * CIV-5407: except on a day the chosen shapes run no trip at all: there the pick is added under the share too, since the
 * alternative is no row for the direction that day (GO Lakeshore West's Saturday trips toward Union). Legs are joined
 * first (CIV-1719), so Barrie 8A still reads both legs.
 * CIV-1720 (#1547): the shapes a headsign gets only from a day's pick are listed in dayPickShapes,
 * and phase 1 keeps their trips only on a day when no other pattern of the direction makes a
 * row, so the pick fills a missing direction and never adds a second line beside one: LeeTran
 * 595 Sunday's "SB" trips in the northbound direction, Beeline 4's "Getty Square" beside
 * "Yonkers Getty Square", TTC 329's Wilson short trips (46 such lines in the dry run).
 */
const DAY_PICK_MIN_SHARE = 0.8;

/** CIV-1719: stops two legs of one trip may share (the stop where they meet, and a loop's end). */
const MAX_LEG_SHARED_STOPS = 2;

/**
 * CIV-1719 (#1546): two shapes are legs of one route when one ends at the stop where the other
 * starts and they share no more than that: Barrie 8A on Sundays runs 725 to 9005 and 9005 to
 * Georgian College, hourly each, meeting only at the downtown terminal. A short turn or branch
 * shares the main pattern's stops, so it is never a leg, and two halves that meet at both ends
 * are a trip out and back.
 */
export function joinsAsLeg(a: readonly string[], b: readonly string[]): boolean {
  if (a.length < 2 || b.length < 2) return false;
  const aThenB = a[a.length - 1] === b[0];
  const bThenA = b[b.length - 1] === a[0];
  // Meeting at both ends is a trip out and back (LeeTran 595's two halves), not two legs.
  if (aThenB === bThenA) return false;
  const inA = new Set(a);
  let shared = 0;
  for (const stop of new Set(b)) if (inA.has(stop)) shared++;
  return shared <= MAX_LEG_SHARED_STOPS;
}

function withEachDaysPattern(
  selected: Set<string>,
  countsByDay: Iterable<Map<string, number>>,
  shapeLen: (sid: string) => number,
  stopsOfShape?: (sid: string) => readonly string[],
): { shapes: Set<string>; fillsEmptyDay: Set<string> } {
  let result = selected;
  const fillsEmptyDay = new Set<string>();
  const days = [...countsByDay];
  // #1607: a chosen shape some day runs on a schedule of its own (MIN_SCHEDULE_DEPARTURES), so it is that day's pattern.
  const scheduledSomeDay = new Set<string>();
  for (const counts of days) for (const [sid, n] of counts) if (selected.has(sid) && n >= MIN_SCHEDULE_DEPARTURES) scheduledSomeDay.add(sid);
  for (const counts of days) {
    let total = 0;
    let covered = 0;
    for (const [sid, n] of counts) {
      total += n;
      if (selected.has(sid)) covered += n;
    }
    // #1607: a day the chosen shapes run in part gets its own pick only when they include a shape this day never runs that
    // another day runs on a schedule of its own, so other days' patterns set the pick (Ulster UPL-EB: Saturday's long shape
    // cut the weekday's main one as a short turn). A chosen shape no day runs on a schedule sets nothing (SEPTA 63's
    // "59th-Columbia": one trip a day on each chosen shape, so Sunday's 3-trip short turn got rows on both weekend days).
    const otherDaysShape = [...selected].some(sid => !counts.has(sid) && scheduledSomeDay.has(sid));
    if (total === 0 || (covered > 0 && (!otherDaysShape || covered >= total * DAY_PICK_MIN_SHARE))) continue;
    // #1607: and only when no chosen shape the day runs has a schedule of its own that day: such a shape is the day's own
    // pattern already, and a pick beside it adds a second row or widens the first (TransLink 640 weekday to Scott Rd: 18
    // trips on 23 stops became 40 on 36; NJT 27 Saturday to Irvington: a second "IRVINGTON VIA PRU CTR" row, 78 trips), or
    // a pick that leaves it out reads it as a short turn of the pick's longer shape and drops its trips (NJT 400 Saturday to
    // Philadelphia: the 45-stop shape's 8 trips were lost; dry run 48973752612).
    if (covered > 0 && [...selected].some(sid => (counts.get(sid) ?? 0) >= MIN_SCHEDULE_DEPARTURES)) continue;
    const dayPick = busAnalysisShapeIds([...counts].map(([sid, trips]) => ({ sid, trips, len: shapeLen(sid) })));
    let picked = 0;
    for (const [sid, n] of counts) if (dayPick.has(sid)) picked += n;
    // CIV-1719: a pick that is one leg of a route run in legs takes the legs it joins, so the
    // day's whole route is read, not one leg of it.
    // #1607: on a day the chosen shapes run in part, the day's own pick is its main pattern, never a leg it joins: TTC 52
    // Sunday's 2-stop leg into Lawrence Station got its own row and took 36 of 99 trips (dry run 48987893773).
    if (picked < total * DAY_PICK_MIN_SHARE && stopsOfShape && covered === 0) {
      for (let grew = true; grew;) {
        grew = false;
        for (const [sid, n] of counts) {
          if (dayPick.has(sid)) continue;
          if (![...dayPick].some(p => joinsAsLeg(stopsOfShape(p), stopsOfShape(sid)))) continue;
          dayPick.add(sid);
          picked += n;
          grew = true;
        }
      }
    }
    // #1607: on a day the chosen shapes run in part, only a pattern with a schedule of its own that day is added (one-trip
    // coach patterns, Ontario Northland, are not), and with the chosen shapes the day runs it must make up its service.
    if (covered > 0) {
      for (const sid of [...dayPick]) {
        if ((counts.get(sid) ?? 0) < MIN_SCHEDULE_DEPARTURES) { dayPick.delete(sid); picked -= counts.get(sid) ?? 0; }
      }
      if (![...dayPick].some(sid => !selected.has(sid))) continue;
    }
    let kept = picked;
    for (const [sid, n] of counts) if (!dayPick.has(sid) && selected.has(sid)) kept += n;
    // CIV-5407: a day the chosen shapes don't run at all still gets its own pick under the share: without it the day has
    // no row for this direction at all (GO Lakeshore West's 21 Saturday trips toward Union, split 12/5/4 between three
    // origins, none on the all-days pick). Phase 1 still keeps the pick only where no other pattern of the direction
    // makes a row (CIV-1720), so it fills a missing direction and never adds a second line beside one.
    if (covered > 0 && kept < total * DAY_PICK_MIN_SHARE) continue;
    if (result === selected) result = new Set(selected);
    for (const sid of dayPick) {
      // A pick for a day the chosen shapes don't run at all fills a missing direction (CIV-1720: phase 1 keeps it only
      // where no other pattern makes a row). One for a day they run only in part (#1607) is that day's own main service.
      if (covered === 0 && !selected.has(sid)) fillsEmptyDay.add(sid);
      result.add(sid);
    }
  }
  return { shapes: result, fillsEmptyDay };
}

export function buildShapeSelectionContext(
  gtfs: GtfsData,
  routeById: Map<string, GtfsRoute>,
  activeServiceIds: Set<string>,
  activeServiceIdsByDay: ReadonlyMap<DayType, ReadonlySet<string>> = new Map(),
  agencySlug?: string,
  keepOriginShapes: ReadonlySet<string> = new Set(),
  fullRouteShapes: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): ShapeSelectionContext {
  const lastStopByTrip = lastOpenStopByTrip(gtfs.stopTimes ?? [], gtfs.skipClosedLastStops, gtfs.stops);

  const stopNameById = new Map((gtfs.stops ?? []).map(s => [s.stop_id, s.stop_name]));
  const shapeCounts = new Map<string, Map<string, number>>();
  const headsignCounts = new Map<string, Map<string, number>>();
  const headsignShapeCounts = new Map<string, Map<string, number>>();
  const headsignShapeCountsByDay = new Map<string, Map<string, number>>();
  /** Per route direction, per day type: trips by shape (CIV-1718). */
  const shapeCountsByDay = new Map<string, Map<DayType, Map<string, number>>>();

  const dayTypesForServiceId = new Map<string, DayType[]>();
  for (const [dayType, serviceIds] of activeServiceIdsByDay) {
    for (const serviceId of serviceIds) {
      const dayTypes = dayTypesForServiceId.get(serviceId);
      if (dayTypes) dayTypes.push(dayType);
      else dayTypesForServiceId.set(serviceId, [dayType]);
    }
  }

  for (const trip of gtfs.trips ?? []) {
    if (!activeServiceIds.has(trip.service_id)) continue;
    const key = `${trip.route_id}::${trip.direction_id ?? '0'}`;

    let headsign = trip.trip_headsign?.trim() || null;
    if (!headsign) {
      const lastStopId = lastStopByTrip.get(trip.trip_id);
      if (lastStopId) headsign = stopNameById.get(lastStopId) ?? null;
    }

    if (trip.shape_id) {
      if (!shapeCounts.has(key)) shapeCounts.set(key, new Map());
      const m = shapeCounts.get(key)!;
      m.set(trip.shape_id, (m.get(trip.shape_id) ?? 0) + 1);

      for (const dayType of dayTypesForServiceId.get(trip.service_id) ?? []) {
        if (!shapeCountsByDay.has(key)) shapeCountsByDay.set(key, new Map());
        const byDay = shapeCountsByDay.get(key)!;
        if (!byDay.has(dayType)) byDay.set(dayType, new Map());
        const dm = byDay.get(dayType)!;
        dm.set(trip.shape_id, (dm.get(trip.shape_id) ?? 0) + 1);
      }

      if (headsign) {
        const hKey = `${key}::${headsign}`;
        if (!headsignShapeCounts.has(hKey)) headsignShapeCounts.set(hKey, new Map());
        const hm = headsignShapeCounts.get(hKey)!;
        hm.set(trip.shape_id, (hm.get(trip.shape_id) ?? 0) + 1);

        for (const dayType of dayTypesForServiceId.get(trip.service_id) ?? []) {
          const dayHKey = `${hKey}::${dayType}`;
          if (!headsignShapeCountsByDay.has(dayHKey)) headsignShapeCountsByDay.set(dayHKey, new Map());
          const dayHm = headsignShapeCountsByDay.get(dayHKey)!;
          dayHm.set(trip.shape_id, (dayHm.get(trip.shape_id) ?? 0) + 1);
        }
      }
    }
    if (headsign) {
      if (!headsignCounts.has(key)) headsignCounts.set(key, new Map());
      const hm = headsignCounts.get(key)!;
      hm.set(headsign, (hm.get(headsign) ?? 0) + 1);
    }
  }

  const headsignDisplayShape = new Map<string, string>();
  for (const [hKey, counts] of headsignShapeCounts) {
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (best) headsignDisplayShape.set(hKey, best);
  }
  const headsignDisplayShapeByDay = new Map<string, string>();
  for (const [hKey, counts] of headsignShapeCountsByDay) {
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (best) headsignDisplayShapeByDay.set(hKey, best);
  }

  const routeDirToHeadsign = new Map<string, string>();
  for (const [key, counts] of headsignCounts) {
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (best) {
      const routeId = key.split('::')[0];
      const route = routeById.get(routeId);
      const sn = route?.route_short_name?.trim() ?? null;
      const ln = route?.route_long_name?.trim() ?? null;
      const cleaned = resolveDisplayHeadsign(best, sn, ln);
      if (cleaned) routeDirToHeadsign.set(key, cleaned);
    }
  }

  const shapeById = new Map((gtfs.shapes ?? []).map(s => [s.id, s.points]));
  // CIV-7637: joining two halves at a stated stop makes no other version of the route a short turn: a joined shape counts as long as its
  // longer half. The TTC 52's trips to Lawrence that never go to the airport would otherwise fall under the cut-off and lose their line.
  const joinedFrom = new Map((gtfs.shapes ?? []).flatMap(s => (s.joinedFrom ? [[s.id, s.joinedFrom] as const] : [])));
  const shapeLenCache = new Map<string, number>();
  const shapeLen = (sid: string): number => {
    let len = shapeLenCache.get(sid);
    if (len === undefined) {
      const halves = joinedFrom.get(sid)?.filter(half => shapeById.has(half));
      len = halves?.length ? Math.max(...halves.map(half => shapeLengthMeters(shapeById.get(half)))) : shapeLengthMeters(shapeById.get(sid));
      shapeLenCache.set(sid, len);
    }
    return len;
  };
  // CIV-1719: each shape's stops in order, from one of its trips, read only when a day's pick
  // needs to find its legs.
  let shapeStops: Map<string, string[]> | null = null;
  const stopsOfShape = (sid: string): readonly string[] => {
    if (!shapeStops) {
      const tripOfShape = new Map<string, string>();
      for (const trip of gtfs.trips ?? []) if (trip.shape_id && !tripOfShape.has(trip.shape_id)) tripOfShape.set(trip.shape_id, trip.trip_id);
      const shapeOfTrip = new Map([...tripOfShape].map(([shapeId, tripId]) => [tripId, shapeId]));
      const seqStops = new Map<string, [number, string][]>();
      for (const st of readStopTimes(gtfs)) {
        const shapeId = shapeOfTrip.get(st.trip_id);
        if (shapeId == null) continue;
        const list = seqStops.get(shapeId) ?? [];
        list.push([parseInt(st.stop_sequence), st.stop_id]);
        seqStops.set(shapeId, list);
      }
      shapeStops = new Map([...seqStops].map(([shapeId, list]) => [shapeId, list.sort((a, b) => a[0] - b[0]).map(([, stop]) => stop)]));
    }
    return shapeStops.get(sid) ?? [];
  };
  /** CIV-3808: in a named direction (convergingOriginRows) every shape with MIN_TRIPS trips stays, so a short origin line is not dropped as a short turn. */
  const keepOrigins = (key: string, counts: ReadonlyMap<string, number>, picked: Set<string>): Set<string> => {
    // CIV-4854: a hand-checked full-route version under the short-turn cut-off is always read (fullRouteShapes.ts).
    const named = fullRouteShapes.get(key.split('::').slice(0, 2).join('::'));
    const shapes = named ? new Set([...picked, ...[...named].filter(sid => counts.has(sid) && shapeById.has(sid))]) : picked;
    if (!keepOriginShapes.has(key.split('::').slice(0, 2).join('::'))) return shapes;
    const out = new Set(shapes);
    for (const [sid, n] of counts) if (n >= MIN_TRIPS && shapeById.has(sid)) out.add(sid);
    return out;
  };
  const routeDirToDisplayShape = new Map<string, string>();
  const routeDirToAnalysisShapes = new Map<string, Set<string>>();

  // CIV-2025 (Ryan, 2026-11-21): every mode keeps its busy shapes for analysis and draws its longest, as buses do (trains
  // took only their longest shape and skipped the shape filter).
  for (const [key, counts] of shapeCounts) {
    const byLength = [...counts.keys()]
      .filter(sid => shapeById.has(sid))
      .sort((a, b) => shapeLen(b) - shapeLen(a) || (joinedFrom.has(b) ? 1 : 0) - (joinedFrom.has(a) ? 1 : 0))[0];
    if (byLength) routeDirToDisplayShape.set(key, byLength);

    const shapeEntries = [...counts.entries()]
      .map(([sid, trips]) => ({ sid, trips, len: shapeLen(sid) }))
      .filter((e): e is { sid: string; trips: number; len: number } => e.len != null);
    const analysisShapes = keepOrigins(key, counts, busAnalysisShapeIds(shapeEntries));
    if (analysisShapes.size > 0) routeDirToAnalysisShapes.set(key, analysisShapes);
  }

  const shapeFilterForPhase1 = new Map<string, Set<string>>();
  for (const [key, shapeIds] of routeDirToAnalysisShapes) {
    shapeFilterForPhase1.set(key, withEachDaysPattern(shapeIds, shapeCountsByDay.get(key)?.values() ?? [], shapeLen, stopsOfShape).shapes);
  }

  const dayPickShapes = new Map<string, Set<string>>();
  for (const [hKey, hShapeCounts] of headsignShapeCounts) {
    const shapeEntries = [...hShapeCounts.entries()]
      .map(([sid, trips]) => ({ sid, trips, len: shapeLen(sid) }))
      .filter((e): e is { sid: string; trips: number; len: number } => e.len != null);
    if (shapeEntries.length === 0) continue;
    const analysisShapes = keepOrigins(hKey, hShapeCounts, busAnalysisShapeIds(shapeEntries));
    if (analysisShapes.size === 0) continue;
    const countsByDay = [...activeServiceIdsByDay.keys()]
      .map(dayType => headsignShapeCountsByDay.get(`${hKey}::${dayType}`))
      .filter((m): m is Map<string, number> => !!m);
    const withDays = withEachDaysPattern(analysisShapes, countsByDay, shapeLen, stopsOfShape);
    shapeFilterForPhase1.set(hKey, withDays.shapes);
    if (withDays.fillsEmptyDay.size) dayPickShapes.set(hKey, withDays.fillsEmptyDay);
  }

  return {
    shapeById,
    shapeCounts,
    headsignShapeCounts,
    headsignDisplayShape,
    headsignDisplayShapeByDay,
    routeDirToHeadsign,
    routeDirToDisplayShape,
    routeDirToAnalysisShapes,
    shapeFilterForPhase1,
    dayPickShapes,
    lastStopByTrip,
    stopNameById,
  };
}

/**
 * CIV-4215: the shapes of a route direction (`routeId::dirId`) that the analysis left out as short turns (shorter than
 * SHORT_TURN_LEN_RATIO of the longest), sorted. Their trips still leave from their own stops, so a stop only they serve
 * gets the row's stop values (pipeline/featureDedupe.ts), whatever their share of the direction's trips.
 *
 * CIV-6706: `unrated` (the routes an agency names in unratedPatternStopRoutes) adds the full-length shapes too. One with too few
 * trips to rate is neither a short turn nor a rated pattern, so a stop only it serves had no value (NJ Transit's Gladstone
 * Branch trains from New York Penn, on a row drawn from Hoboken). The caller leaves out the row's drawn and rated shapes.
 */
export function shortTurnShapes(ctx: Pick<ShapeSelectionContext, 'shapeCounts' | 'routeDirToAnalysisShapes'>, key: string, unrated = false): string[] {
  const analysed = unrated ? new Set<string>() : ctx.routeDirToAnalysisShapes.get(key) ?? new Set<string>();
  return [...(ctx.shapeCounts.get(key)?.keys() ?? [])].filter(shapeId => !analysed.has(shapeId)).sort();
}

export function annotateShortTurnVariants(
  features: GeoJsonFeature[],
  ctx: Pick<ShapeSelectionContext, 'shapeCounts' | 'headsignShapeCounts' | 'routeDirToAnalysisShapes'>,
): void {
  const dirTripTotals = new Map<string, number>();
  for (const [key, counts] of ctx.shapeCounts) {
    dirTripTotals.set(key, [...counts.values()].reduce((s, n) => s + n, 0));
  }

  const headsignByShape = new Map<string, string>();
  for (const [hKey, hShapeCounts] of ctx.headsignShapeCounts) {
    const headsign = hKey.split('::').slice(2).join('::');
    for (const [sid] of hShapeCounts) {
      if (!headsignByShape.has(sid)) headsignByShape.set(sid, headsign);
    }
  }

  for (const feature of features) {
    const dirId = String(feature.properties.directionId ?? '0');
    const routeId = feature.properties.routeId as string;
    const key = `${routeId}::${dirId}`;
    const counts = ctx.shapeCounts.get(key);
    if (!counts) continue;
    const total = dirTripTotals.get(key) ?? 0;
    if (total === 0) continue;

    const dominantShapes = ctx.routeDirToAnalysisShapes.get(key) ?? new Set<string>();
    const headsignTripCounts = new Map<string | null, number>();
    for (const [sid, tripCount] of counts) {
      if (dominantShapes.has(sid)) continue;
      const share = tripCount / total;
      if (share < 0.15) continue;
      const hs = headsignByShape.get(sid) ?? null;
      headsignTripCounts.set(hs, (headsignTripCounts.get(hs) ?? 0) + tripCount);
    }

    const variants: { headsign: string | null; tripShare: number }[] = [];
    for (const [hs, tripCount] of headsignTripCounts) {
      variants.push({
        headsign: resolveDisplayHeadsign(
          hs,
          feature.properties.routeShortName as string,
          feature.properties.routeLongName as string | null,
        ),
        tripShare: Math.round(tripCount / total * 100),
      });
    }
    if (variants.length > 0) {
      feature.properties.shortTurnVariants = variants.sort((a, b) => b.tripShare - a.tripShare);
    }
  }
}
