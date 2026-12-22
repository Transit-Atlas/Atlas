/**
 * Converging origins (#879 class, TTC 29 northbound): a route direction whose trips start at two
 * different places and then run the same line to one destination under one headsign. Feature
 * dedupe keeps one pattern per (route, direction, day, headsign), so the second origin never
 * drew and the one row read a range ("every 8-16") with no shared-stretch row, while diverging
 * destinations (TTC 52's branches, each with its own headsign) already draw one row each.
 *
 * Each such origin pattern gets a route variant, "from <origin stop>", on every trip that has
 * none. The variant is already part of the dedupe slot and of the card's row label, so the
 * direction then shows "Shared stretch every 8", "from Dufferin Gate every 16" and "from
 * Princes' Gates every 16", exactly as the diverging case does.
 *
 * Two patterns are converging origins when their first stops are different stations, they end
 * at the same stop, they share at least MIN_SHARED_STOPS stops, and each has at least MIN_TRIPS
 * trips in the feed and MIN_TRIP_SHARE of the slot's trips, and both run on the same service date
 * (serviceDates below). A start-side short turn counts (TTC 29's Dufferin Gate trips start on the
 * Princes' Gates pattern's line; TTC 94 from Wellesley starts on the Ossington pattern): the
 * end-side short turn already has its own row under its own headsign, and the start side gets
 * the same treatment. Feeds that give every trip block its own shape from one origin (CapMetro)
 * share a first stop and are untouched. Rail lines too (CIV-1152; CTA Green Harlem-bound).
 */
import type { DayName, DayType, GtfsData } from '../types/gtfs.js';
import { ALL_DAYS, WEEKDAYS } from '../shared/dayTypes.js';
import { getActiveServiceIds } from './activeServiceIds.js';
import { readWeekOf } from './readWeek.js';
import { EARTH_RADIUS_M } from '../shared/rules/limits.js';
import { totalDepartures } from '../shared/combinedService.js';
import { PIECE_PARAMS } from './pieceParams.js';
import { PERIOD_KEYS } from '../shared/rules/periods.js';
import { MIN_OWN_DEPARTURES, ownDeparturesInPeriod } from '../shared/ownDepartures.js';
import { closedStopIds } from './lastOpenStop.js';
import { gtfsTimeToMinutes } from '../shared/connections.js';
import { DEFAULT_CRITERIA } from './defaults.js';
import { FROM_ROWS_PER_DAY_IN_WINDOW } from '../shared/rules/flags.js';
import { OWN_ROW_MIN_DAY_TRIPS } from '../shared/rules/frequency.js';
import { readStopTimes } from './stopTimesView.js';

/**
 * Both origins must run on the same calendar day the pipeline draws: on at least one of the
 * seven days (read with the pipeline's own reference date and active service sets) each has
 * MIN_TRIPS trips and MIN_TRIP_SHARE of the slot's trips that day. Two origins that never share
 * a drawn day are one terminal across two service periods, not two starting branches (TriMet 79
 * and 35: Oregon City Transit Center, then its on-street relocation at Main & 12th from the
 * next period), and an event service that shares one date with the regular timetable (the CNE
 * at Dufferin Gate) never reaches a drawn day. Trips are labelled per origin and day: every
 * trip of an origin pattern active on a qualifying day is labelled, and so is every trip of
 * that pattern on any other day a labelled trip runs, so one row never splits into a labelled
 * and an unlabelled half (a service that spans the week and a Saturday-only service of the
 * same origin). A day where that leaves one origin labelled on its own is cleared again by
 * clearLoneOriginRows once the features exist.
 */
export function activeServiceIdsByCalendarDay(gtfs: GtfsData): Map<DayName, Set<string>> | null {
  if (!(gtfs.calendar?.length || gtfs.calendarDates?.length)) return null;
  // CIV-1101: the one service-day model's week (readWeekOf), as process-core reads it.
  const { calendar, calendarDates, referenceDate } = readWeekOf(gtfs);
  return new Map(ALL_DAYS.map(day => [day, getActiveServiceIds(calendar, calendarDates, day, referenceDate)]));
}

/** The origin label of a feature's row, or null when the feature carries no origin label. */
export function originLabelOf(variant: unknown): string | null {
  const v = typeof variant === 'string' ? variant.trim() : '';
  return v.startsWith('from ') ? v : null;
}

/**
 * A day where only one origin of a slot (route, direction, day, headsign) is drawn gets its
 * plain row back: the label names a sibling that does not run that day. Features are the
 * pipeline's route lines (one per slot and variant); only 'from <origin>' variants are touched.
 * A slot that also has a plain row (no variant at all) is left alone: clearing would leave two
 * plain rows that each read part of the trips. Labelling extends over whole day types so that
 * case does not arise; the guard keeps it from splitting a row if it ever did.
 */
export function clearLoneOriginRows(features: Array<{ properties: Record<string, unknown> }>): number {
  const slots = new Map<string, { labelled: Array<Record<string, unknown>>; plain: number }>();
  for (const f of features) {
    const p = f.properties;
    if (p.stopId != null) continue;
    const variant = typeof p.routeVariant === 'string' ? p.routeVariant.trim() : '';
    const label = originLabelOf(variant);
    if (label == null && variant !== '') continue;
    const key = `${p.routeId}::${p.directionId ?? ''}::${p.day ?? ''}::${String(p.headsign ?? '').trim().toLowerCase()}`;
    const slot = slots.get(key) ?? { labelled: [], plain: 0 };
    if (label == null) slot.plain++; else slot.labelled.push(p);
    slots.set(key, slot);
  }
  let cleared = 0;
  for (const slot of slots.values()) {
    if (slot.labelled.length === 0 || slot.plain > 0) continue;
    if (new Set(slot.labelled.map(p => originLabelOf(p.routeVariant))).size > 1) continue;
    for (const p of slot.labelled) { p.routeVariant = null; cleared++; }
  }
  return cleared;
}

export const MIN_SHARED_STOPS = PIECE_PARAMS.convergingMinSharedStops;
/** Each origin must be a real service: at least this many trips and MIN_TRIP_SHARE of the slot's trips. */
export const MIN_TRIPS = OWN_ROW_MIN_DAY_TRIPS;
/** CapMetro gives every 4-6 trip block its own shape, some from another first stop: a one-block origin is not a starting branch. */
export const MIN_TRIP_SHARE = 0.25;
/**
 * A start-side short turn well under the full line (TTC 94 from Wellesley: 11 of the Ossington
 * pattern's 26 stops) is not drawn by shape selection (SHORT_TURN_LEN_RATIO) and keeps pooling
 * into the one row, as before; only an origin whose line is at least this share of the slot's
 * longest, by stop count, is a starting branch of its own (TTC 29 from Dufferin Gate: 44 of 49).
 */
export const MIN_STOP_SHARE = 0.75;
/**
 * At least one origin must run this far on its own before the two lines meet (first stop to
 * the first shared stop, straight line). Two patterns whose first stops are a block apart on
 * one street are one origin with a different first stop, not two starting branches; TTC 29's
 * Princes' Gates pattern runs four stops and about a kilometre of its own before it meets the
 * Dufferin Gate pattern. Both a stop count and a distance: two stops so a single far-off first
 * stop does not count, a distance so two close stops do not either.
 */
export const MIN_STUB_METERS = 500;
/**
 * CIV-4511 (option 1, pending Ryan's pick): a pattern under this many stops (TTC 52's 2-stop Terminal 1 to Terminal 3 shuttle,
 * 187 trips under the Lawrence Station headsign) is not a line riders take toward the slot's end, so it doesn't count toward
 * the slot's trips that MIN_TRIP_SHARE is a share of.
 */
export const MIN_COUNTED_PATTERN_STOPS = 3;
/**
 * CIV-4511 (option 1): an origin that runs at least this many stops of its own (and MIN_STUB_METERS) before it meets another
 * origin with the same end is a starting branch whatever its share of the trips (TTC 52 from Westwood: 15 stops of its own,
 * 52 of the eastbound trips beside the Airport's 74), where neither starts on the other's line.
 */
export const OWN_START_MIN_STOPS = 5;

/**
 * CIV-3808 (agency-only, rule CIV-2889): a named route direction whose origin patterns are judged without the stop-share
 * floor. RIPTA 20 inbound: Job Lot (27 stops) and TF Green Airport (50) trips both end at Kennedy Plaza under one headsign,
 * 31 and 49 trips, but the Job Lot line is 54% of the Airport's and fell under MIN_STOP_SHARE, so only the Airport pattern
 * drew and the card read it alone as "Irregular", with no row for the every-15 Elmwood Ave stretch. The setting names only
 * where; the trip floors (MIN_TRIPS, MIN_TRIP_SHARE), the stub test and the same-day gate still apply.
 */
export interface ConvergingOriginRow {
  /** The route's group key as the stretches name it (routeShortName, or `id:<route_id>` for a route with none). */
  routeShortName: string;
  directionId: number;
  /** Why, with what the card showed (shown in review, not on the map). */
  reason: string;
}

/** The direction keys (`route::dir`) the settings name. */
export function convergingOriginKeys(rows: readonly ConvergingOriginRow[] | undefined): Set<string> {
  return new Set((rows ?? []).map(r => `${r.routeShortName}::${r.directionId}`));
}

/**
 * The named directions as `route_id::direction_id`, for shape selection: a short origin line (Job Lot, 30 stops beside a 50-stop
 * line) is dropped there as a short turn before any labelling, so a named direction keeps its origin shapes (keepOriginShapes).
 */
export function convergingOriginShapeKeys(routes: ReadonlyArray<{ route_id: string; route_short_name?: string }> | undefined, rows: readonly ConvergingOriginRow[] | undefined): Set<string> {
  const named = convergingOriginKeys(rows);
  const out = new Set<string>();
  for (const r of routes ?? []) {
    const group = r.route_short_name?.trim() || `id:${r.route_id}`;
    for (const key of named) if (key.startsWith(`${group}::`)) out.add(`${r.route_id}::${key.slice(group.length + 2)}`);
  }
  return out;
}

/** Marks the origin rows (a "from <origin>" variant) of the named directions: each reads its own trips on the card. Returns how many. */
export function stampOriginRowOwnTrips(features: Array<{ properties: Record<string, unknown> }>, keys: ReadonlySet<string>): number {
  if (keys.size === 0) return 0;
  let stamped = 0;
  for (const f of features) {
    const p = f.properties;
    if (p.stopId != null || originLabelOf(p.routeVariant) == null) continue;
    const group = String(p.routeShortName ?? '').trim() || `id:${p.routeId}`;
    if (!keys.has(`${group}::${p.directionId}`)) continue;
    p.originRowOwnTrips = true; stamped++;
  }
  return stamped;
}

/**
 * CIV-3964 (#2164; agency-only, rule CIV-2889; Ryan picked 1: "fix only SFMTA 38 with an SFMTA agency setting; no CIV-1152
 * rule change"): a named route direction whose origin rows each read their own trips in every period, Late and Overnight
 * included. SFMTA 38 inbound to Transit Center runs from 48th Ave & Point Lobos (all the owl trips), from V.A. Hospital
 * (6 AM to 8:30 PM only) and from Geary & 32nd Ave; each origin already has its own row, but a bus row reads every trip of its
 * headsign, so "from V.A. Hospital" showed Late "every 17" and Overnight "every 30" with no V.A. trip after 8:30 PM.
 * Unlike convergingOriginRows (CIV-3808) the setting changes nothing about which origins are labelled or drawn: no stop-share
 * waiver, no shape keep. It keys the direction's stop data by headsign and origin (as a rail line's, CIV-1152), marks the
 * origin rows (originRowOwnTrips, originRowStays) and clears every period value a row borrowed in a period its own trips do
 * not run (clearOriginRowBorrowedPeriods).
 */
export type OriginOwnTripRow = ConvergingOriginRow;

/** The period-keyed row fields a period value is published in, cleared together (clearOriginRowBorrowedPeriods). */
const ORIGIN_ROW_PERIOD_NULLS = ['headwayByPeriod', 'periodCoverageHeadway', 'maxGapByPeriod', 'headwayRangeByPeriod'] as const;
const ORIGIN_ROW_PERIOD_DELETES = ['headwayByPeriodSustained', 'headwayByPeriodSustainedMid', 'minStopHeadwayByPeriod', 'headsignMinStopHeadwayByPeriod', 'rowPeriodEdge', 'rowPeriodEdgeStop', 'rowSubstituteEdge', 'rowPeriodGap', 'periodGapSpread', 'periodTopGaps'] as const;
const NIGHT_FLAGS = ['nightService', 'nightService30', 'nightService60', 'nightService90'] as const;

/**
 * CIV-3964: the origin rows (a "from <origin>" variant) of the named directions keep their row on every period of a day they
 * run (originRowStays, read by the card) and lose every period value their own trips do not give: a period with none of the
 * row's own departures (departuresByHour) under MIN_OWN_DEPARTURES, or too few at its reading stop (noOwnServiceByPeriod, CIV-1069), reads no value, and a row
 * with no own Overnight service has no night grade. Returns the number of row-periods cleared. Rows of other directions,
 * other variants and stop features are untouched.
 */
export function clearOriginRowBorrowedPeriods(features: Array<{ properties: Record<string, unknown> }>, keys: ReadonlySet<string>): number {
  if (keys.size === 0) return 0;
  let cleared = 0;
  for (const f of features) {
    const p = f.properties;
    if (p.stopId != null || originLabelOf(p.routeVariant) == null) continue;
    const group = String(p.routeShortName ?? '').trim() || `id:${p.routeId}`;
    if (!keys.has(`${group}::${p.directionId}`)) continue;
    p.originRowOwnTrips = true;
    p.originRowStays = true;
    const byHour = (p.departuresByHour ?? {}) as Record<string, number>;
    const noOwn = new Set(Array.isArray(p.noOwnServiceByPeriod) ? p.noOwnServiceByPeriod as string[] : []);
    for (const pk of PERIOD_KEYS) {
      if (!noOwn.has(pk) && ownDeparturesInPeriod(byHour, pk) >= MIN_OWN_DEPARTURES) continue;
      for (const field of ORIGIN_ROW_PERIOD_NULLS) {
        const rec = p[field] as Record<string, unknown> | undefined;
        if (rec && typeof rec === 'object') rec[pk] = null;
      }
      for (const field of ORIGIN_ROW_PERIOD_DELETES) {
        const rec = p[field] as Record<string, unknown> | undefined;
        if (rec && typeof rec === 'object') delete rec[pk];
      }
      if (pk === 'overnight') for (const flag of NIGHT_FLAGS) if (flag in p) p[flag] = false;
      cleared++;
    }
  }
  return cleared;
}

/**
 * CIV-3964: an origin row clearOriginRowBorrowedPeriods marked whose own trips do not run Overnight (under MIN_OWN_DEPARTURES of
 * its own departures there): the night verdict, which reads every trip of the direction at the row's stops, does not light it.
 */
export function originRowWithoutNight(p: Record<string, unknown>): boolean {
  return p.originRowStays === true && ownDeparturesInPeriod((p.departuresByHour ?? {}) as Record<string, number>, 'overnight') < MIN_OWN_DEPARTURES;
}

export interface ConvergingOriginOptions {
  /** Directions (convergingOriginKeys) that waive the stop-share floor. */
  waiveStopShare?: ReadonlySet<string>;
  /** The phase-1 shape filter (shapeFilterForPhase1): an origin is labelled only where one of its patterns' shapes is kept, so its row is drawn (CIV-4511). */
  shapeFilter?: ReadonlyMap<string, ReadonlySet<string>>;
  /** CIV-4853 / CIV-4817: hold every origin, main's included, to the per-day in-window floor. Defaults to FROM_ROWS_PER_DAY_IN_WINDOW (on). */
  perDayInWindow?: boolean;
  /**
   * Directions (convergingOriginKeys) whose rows Ryan set by name (convergingOriginRows, originOwnTripRows: RIPTA 20, SFMTA 38):
   * "Rows Ryan set by name are kept" (CIV-4853), so the per-day floor never drops them and they keep the CIV-4511 rule.
   */
  keepNamed?: ReadonlySet<string>;
}

export type Pattern = { key: string; shapeId: string; first: string; last: string; stops: Set<string>; order: string[]; trips: string[]; firstName: string; firstStopName: string; tripsByDay?: Map<DayType, string[]> };

function metersBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const toRad = (d: number) => d * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat); const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** How many stops a pattern runs on its own before its first stop shared with the other. */
function leadingOwnStops(a: Pattern, b: Pattern): number {
  let n = 0;
  for (const stopId of a.order) { if (b.stops.has(stopId)) break; n++; }
  return n;
}

/** How far a pattern runs on its own before its first stop shared with the other, in metres. */
function leadingOwnMeters(a: Pattern, b: Pattern, at: ReadonlyMap<string, { lat: number; lon: number }>): number {
  const merge = a.order.find(stopId => b.stops.has(stopId));
  const from = at.get(a.order[0]); const to = merge ? at.get(merge) : undefined;
  return from && to ? metersBetween(from, to) : 0;
}

function sharedCount(a: Pattern, b: Pattern): number { let n = 0; for (const stop of a.stops) if (b.stops.has(stop)) n++; return n; }

/** The origin a pattern's trips pool into: by first stop, else the one origin whose line it starts on, else the one it shares most stops with (more trips on a tie). */
function homeOfIn(origins: readonly Pattern[], pattern: Pattern): Pattern {
  const byFirst = origins.find(o => o.first === pattern.first);
  if (byFirst) return byFirst;
  const onLine = origins.filter(o => o.stops.has(pattern.first));
  if (onLine.length === 1) return onLine[0];
  return origins.reduce((best, o) => {
    const d = sharedCount(o, pattern) - sharedCount(best, pattern);
    return d > 0 || (d === 0 && o.trips.length > best.trips.length) ? o : best;
  }, origins[0]);
}

export function originVariantLabel(stopName: string): string {
  return `from ${stopName.trim()}`;
}
export type Coord = { lat: number; lon: number };
export type GtfsTrip = NonNullable<GtfsData['trips']>[number];
export type StopSeq = Array<{ seq: number; stopId: string; time: number | null }>;
export type DayPlan = { days: Array<{ day: DayType; active: Set<string> | null }>; dayNames: Record<DayType, readonly DayName[]> };

/** What the whole feed gives every slot: the lookups built once, before any slot is read. */
export interface FeedIndex {
  routeGroupKey: Map<string, string>;
  at: Map<string, Coord>;
  tripById: Map<string, GtfsTrip>;
  /** One pattern per shape within a route, direction and headsign slot. */
  slots: Map<string, Map<string, Pattern>>;
  firstTime: Map<string, number | null>;
  tripsFromStart: Map<string, string[]>;
}

/** What one slot's stages share: its patterns, direction and the tests every stage asks of two patterns. */
export interface SlotContext {
  slot: Map<string, Pattern>;
  sample: GtfsTrip;
  directionKey: string;
  waived: boolean;
  stopShare: number;
  longest: number;
  slotTripsAll: number;
  ownStart: (p: Pattern) => boolean;
  stub: (x: Pattern, y: Pattern) => boolean;
  meets: (a: Pattern, b: Pattern) => boolean;
}

/** What one slot's day stages share: which trips run on which drawn day, and which origins each day admits. */
interface SlotDays {
  tripsByDay: (p: Pattern) => Map<DayType, string[]>;
  strict: boolean;
  runsInWindow: (o: Pattern, day: DayType) => boolean;
  dayAdmits: (o: Pattern, day: DayType) => boolean;
}

/** Stage 1: the stop lookups: name, parent station and position of every stop. */
export function indexStops(gtfs: GtfsData): { stopName: Map<string, string>; station: Map<string, string>; at: Map<string, Coord> } {
  const stopName = new Map<string, string>();
  const station = new Map<string, string>();
  const at = new Map<string, Coord>();
  for (const stop of gtfs.stops ?? []) {
    stopName.set(stop.stop_id, stop.stop_name ?? stop.stop_id);
    station.set(stop.stop_id, stop.parent_station?.trim() || stop.stop_id);
    const lat = Number(stop.stop_lat), lon = Number(stop.stop_lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) { at.set(stop.stop_id, { lat, lon }); at.set(stop.parent_station?.trim() || stop.stop_id, at.get(stop.parent_station?.trim() || stop.stop_id) ?? { lat, lon }); }
  }
  return { stopName, station, at };
}

/** Stage 2: the trips of the feed's routes, and each trip's stop times in feed order. */
export function indexTrips(gtfs: GtfsData): { tripById: Map<string, GtfsTrip>; seqs: Map<string, StopSeq> } {
  // Rail too since CIV-1152: process-core keys a rail line's stop values by headsign and origin
  // (metricHeadsign), so CTA Green's Harlem-bound origins each read their own trips.
  const routeIds = new Set((gtfs.routes ?? []).map(r => r.route_id));
  const tripById = new Map((gtfs.trips ?? []).filter(t => routeIds.has(t.route_id)).map(t => [t.trip_id, t] as const));
  const seqs = new Map<string, StopSeq>();
  for (const st of readStopTimes(gtfs)) {
    if (!tripById.has(st.trip_id)) continue;
    let list = seqs.get(st.trip_id);
    if (!list) { list = []; seqs.set(st.trip_id, list); }
    list.push({ seq: Number(st.stop_sequence), stopId: st.stop_id, time: gtfsTimeToMinutes(st.departure_time || st.arrival_time) });
  }
  return { tripById, seqs };
}

/** Stage 3: groups every trip into its slot's pattern (one per shape), and records each trip's first departure and its start's trips. */
export function buildPatterns(
  gtfs: GtfsData,
  routeGroupKey: ReadonlyMap<string, string>,
  seqs: ReadonlyMap<string, StopSeq>,
  stops: { stopName: ReadonlyMap<string, string>; station: ReadonlyMap<string, string> },
): Pick<FeedIndex, 'slots' | 'firstTime' | 'tripsFromStart'> {
  const { stopName, station } = stops;
  const closedStarts = gtfs.skipClosedLastStops ? closedStopIds(gtfs.stopTimes ?? [], gtfs.stops) : new Set<string>();
  const slots = new Map<string, Map<string, Pattern>>();
  const firstTime = new Map<string, number | null>();
  // CIV-4853 (MTD 130): every trip from each start toward the slot's headsign, across every route_id of the route's group and
  // direction, since one start's trips can sit under several route_ids. Trips to another headsign never join this row, so they
  // never count toward it (SEPTA 63 Saturday drew "from Lankenau Medical Center" on 6 trips of its own).
  const tripsFromStart = new Map<string, string[]>();
  for (const trip of gtfs.trips ?? []) {
    if (trip.route_variant?.trim()) continue;
    const list = seqs.get(trip.trip_id);
    if (!list || list.length < 2) continue;
    list.sort((a, b) => a.seq - b.seq);
    const shapeId = trip.shape_id?.trim() || `trip:${trip.trip_id}`;
    const slotKey = `${trip.route_id}::${trip.direction_id ?? ''}::${(trip.trip_headsign ?? '').trim().toLowerCase()}`;
    let slot = slots.get(slotKey);
    if (!slot) { slot = new Map(); slots.set(slotKey, slot); }
    let pattern = slot.get(shapeId);
    if (!pattern) {
      const first = list[0].stopId;
      // CIV-4022: with the agency setting the row is named from its first stop riders can use, never a yard or closed stop.
      const named = list.find(s => !closedStarts.has(s.stopId))?.stopId ?? first;
      const order = list.map(s => station.get(s.stopId) ?? s.stopId);
      pattern = { key: slotKey, shapeId, first: order[0], last: order[order.length - 1], stops: new Set(order), order, trips: [], firstName: stopName.get(named) ?? named, firstStopName: stopName.get(first) ?? first };
      slot.set(shapeId, pattern);
    }
    pattern.trips.push(trip.trip_id);
    firstTime.set(trip.trip_id, list[0].time);
    const startKey = `${routeGroupKey.get(trip.route_id) ?? trip.route_id}::${trip.direction_id ?? ''}::${(trip.trip_headsign ?? '').trim().toLowerCase()}::${pattern.first}`;
    const starts = tripsFromStart.get(startKey);
    if (starts) starts.push(trip.trip_id); else tripsFromStart.set(startKey, [trip.trip_id]);
  }
  return { slots, firstTime, tripsFromStart };
}

/** Stage 4: the day types the pipeline draws, and the calendar days each one reads. */
export function planDays(activeByDay: Map<DayName, Set<string>> | null): DayPlan {
  // The day types the pipeline draws: Weekday is the union of Monday to Friday, as the
  // pipeline's own grouping reads it, so a Friday-only service of a pattern sits with its
  // Monday-to-Thursday service and never splits a weekday row.
  const unionOf = (names: readonly DayName[]): Set<string> => { const out = new Set<string>(); for (const n of names) for (const id of activeByDay?.get(n) ?? []) out.add(id); return out; };
  const days: Array<{ day: DayType; active: Set<string> | null }> = activeByDay
    ? [{ day: 'Weekday', active: unionOf(WEEKDAYS) }, { day: 'Saturday', active: unionOf(['Saturday']) }, { day: 'Sunday', active: unionOf(['Sunday']) }]
    : [{ day: 'Weekday', active: null }];
  const dayNames: Record<DayType, readonly DayName[]> = { Weekday: WEEKDAYS, Saturday: ['Saturday'], Sunday: ['Sunday'] };
  return { days, dayNames };
}

/** Stage 5: reads one slot; null when fewer than two of its patterns are real services (the slot stays plain). */
export function readSlot(slot: Map<string, Pattern>, feed: FeedIndex, options: ConvergingOriginOptions): { ctx: SlotContext; patterns: Pattern[] } | null {
  const { tripById, routeGroupKey, at } = feed;
  const slotTrips = totalDepartures([...slot.values()].filter(p => p.stops.size >= MIN_COUNTED_PATTERN_STOPS).map(p => p.trips.length));
  const longest = Math.max(...[...slot.values()].map(p => p.stops.size));
  const sample = tripById.get([...slot.values()][0].trips[0])!;
  const directionKey = `${routeGroupKey.get(sample.route_id) ?? sample.route_id}::${sample.direction_id ?? ''}`;
  const waived = options.waiveStopShare?.has(directionKey) ?? false;
  const stopShare = waived ? 0 : MIN_STOP_SHARE;
  // Two lines that meet, not one line and a short start on it (TTC 320 from Finch Station, on the Steeles line): neither
  // starts on the other's line.
  const ownStart = (p: Pattern) => [...slot.values()].some(q => q !== p && q.last === p.last && q.first !== p.first && q.trips.length >= MIN_TRIPS
    && !q.stops.has(p.first) && !p.stops.has(q.first)
    && leadingOwnStops(p, q) >= OWN_START_MIN_STOPS && leadingOwnMeters(p, q, at) >= MIN_STUB_METERS);
  const slotTripsAll = totalDepartures([...slot.values()].map(p => p.trips.length));
  const patterns = [...slot.values()].filter(p => p.trips.length >= MIN_TRIPS && (p.trips.length >= slotTrips * MIN_TRIP_SHARE || ownStart(p)) && p.stops.size >= longest * stopShare);
  if (patterns.length < 2) return null;
  // One side runs a real stub of its own: at least two stops and MIN_STUB_METERS before the
  // lines meet (a single first stop a few hundred metres off the other's line is the same origin).
  const stub = (x: Pattern, y: Pattern) => leadingOwnStops(x, y) >= 2 && leadingOwnMeters(x, y, at) >= MIN_STUB_METERS;
  const meets = (a: Pattern, b: Pattern): boolean => {
    if (a.first === b.first || a.last !== b.last) return false;
    let shared = 0;
    for (const s of a.stops) if (b.stops.has(s)) shared++;
    return shared >= MIN_SHARED_STOPS && (stub(a, b) || stub(b, a));
  };
  return { ctx: { slot, sample, directionKey, waived, stopShare, longest, slotTripsAll, ownStart, stub, meets }, patterns };
}

/** Stage 6: the patterns that meet another on the same trunk from a different start. */
export function pairConverging(ctx: SlotContext, patterns: readonly Pattern[]): Set<Pattern> {
  const converging = new Set<Pattern>();
  for (let i = 0; i < patterns.length; i++) {
    for (let j = i + 1; j < patterns.length; j++) {
      if (ctx.meets(patterns[i], patterns[j])) { converging.add(patterns[i]); converging.add(patterns[j]); }
    }
  }
  return converging;
}

/** Stage 7: the origins main's rule admits. */
function mainRuleOrigins(ctx: SlotContext, patterns: readonly Pattern[]): Set<Pattern> {
  const { slot, slotTripsAll, longest, stopShare, meets, stub } = ctx;
  // CIV-4511: the origins main's rule admits (MIN_TRIPS and MIN_TRIP_SHARE over every trip of every pattern, then the same
  // third-pattern step); only an origin outside this set is held to the day-window floor below.
  const mainSet = new Set<Pattern>();
  {
    const mainPatterns = patterns.filter(p => p.trips.length >= MIN_TRIPS && p.trips.length >= slotTripsAll * MIN_TRIP_SHARE);
    for (let i = 0; i < mainPatterns.length; i++) for (let j = i + 1; j < mainPatterns.length; j++) if (meets(mainPatterns[i], mainPatterns[j])) { mainSet.add(mainPatterns[i]); mainSet.add(mainPatterns[j]); }
    if (mainSet.size >= 2) for (const p of slot.values()) {
      if (mainSet.has(p) || p.trips.length < MIN_TRIPS || p.stops.size < longest * stopShare) continue;
      if ([...mainSet].every(o => o.last === p.last && o.first !== p.first && stub(p, o))) mainSet.add(p);
    }
    if (mainSet.size < 2) mainSet.clear();
  }
  return mainSet;
}

/** Stage 8: adds the patterns with a real stub of their own against every origin. */
function addStubOrigins(ctx: SlotContext, converging: Set<Pattern>): void {
  const { slot, longest, stopShare, stub } = ctx;
  // A third pattern with a real stub of its own against every origin is an origin too, share
  // or not (SFMTA 38 from 48th Ave & Point Lobos, a fifth of the trips beside the V.A. Hospital
  // branch): labelling it "from" another origin it does not start at would be wrong.
  for (const p of slot.values()) {
    if (converging.has(p) || p.trips.length < MIN_TRIPS || p.stops.size < longest * stopShare) continue;
    if ([...converging].every(o => o.last === p.last && o.first !== p.first && stub(p, o))) converging.add(p);
  }
}

/** Stage 9 (named directions only): drops the patterns that run through another origin's first stop. */
function dropThroughRunning(converging: Set<Pattern>): void {
  // CIV-3808 (named directions only): a pattern that starts before another origin's first stop and runs through it (RIPTA 20's
  // New England Tech trips pass the Airport 4 stops in) is that origin's trips from further back, not an origin of its own;
  // it pools into that origin's row below (homeOf, most shared stops).
  for (const p of [...converging]) {
    if ([...converging].some(o => o !== p && o.first !== p.first && p.stops.has(o.first))) converging.delete(p);
  }
}

/** Stage 10: drops the origins whose shapes the phase-1 filter never draws. */
function dropUndrawnOrigins(ctx: SlotContext, converging: Set<Pattern>, shapeFilter: ReadonlyMap<string, ReadonlySet<string>>, tripById: ReadonlyMap<string, GtfsTrip>): void {
  const { slot, slotTripsAll, meets } = ctx;
  // CIV-4511: an origin whose shapes the phase-1 shape filter drops for this headsign is never drawn; labelling it would
  // leave its trips out of every row, so it is not an origin (fewer than two left: the slot stays plain).
  const kept = (p: Pattern): boolean => {
    const trip = tripById.get(p.trips[0])!;
    if (!trip.shape_id?.trim()) return true;
    const base = `${trip.route_id}::${trip.direction_id?.trim() || '0'}`;
    const headsign = trip.trip_headsign?.trim();
    const expected = (headsign && shapeFilter.get(`${base}::${headsign}`)) || shapeFilter.get(base);
    return !expected || expected.has(p.shapeId);
  };
  const homes = (pattern: Pattern): Pattern => homeOfIn([...converging], pattern);
  const drawn = new Set<Pattern>();
  for (const p of slot.values()) if (kept(p)) drawn.add(homes(p));
  // Only an origin that is one because of CIV-4511 can be dropped here: admitted by its own start, or by a share that only holds
  // once short stubs are left out of the slot's trips. One admitted by MIN_TRIPS plus the share of every trip, as on main,
  // keeps its label whether or not its shape is in the filter (CTA G, LA Metro 251, SRTA 203).
  const undrawn = [...converging].filter(o => !drawn.has(o) && o.trips.length < slotTripsAll * MIN_TRIP_SHARE);
  for (const o of undrawn) converging.delete(o);
  // The origins left must still meet each other: GO LW toward Union had Niagara Falls (55 of 977 trips, never drawn) as the only
  // origin Aldershot and West Harbour each met, so without it they were no origins and main's plain row stands.
  if (undrawn.length > 0) for (const o of [...converging]) if (![...converging].some(q => q !== o && meets(o, q))) converging.delete(o);
}

/** Stage 11: which trips of each pattern run on each drawn day, and which origins each day admits (the per-day window floor). */
function readSlotDays(ctx: SlotContext, feed: FeedIndex, plan: DayPlan, activeByDay: Map<DayName, Set<string>> | null, mainSet: ReadonlySet<Pattern>, options: ConvergingOriginOptions): SlotDays {
  const { slot, sample, directionKey } = ctx;
  const { tripById, routeGroupKey, tripsFromStart, firstTime } = feed;
  const { days, dayNames } = plan;
  const runsOn = (tripId: string, active: Set<string> | null): boolean => active == null || active.has(tripById.get(tripId)!.service_id);
  // Same-day gate, per drawn day type: the day types on which at least two origins each run
  // MIN_TRIPS trips and MIN_TRIP_SHARE of the slot's trips.
  const tripsByDay = (p: Pattern): Map<DayType, string[]> => {
    if (p.tripsByDay) return p.tripsByDay;
    const m = new Map<DayType, string[]>();
    for (const { day, active } of days) m.set(day, p.trips.filter(tripId => runsOn(tripId, active)));
    return (p.tripsByDay = m);
  };
  // CIV-4511: an origin main's rule would not admit is labelled on a day type only where it runs MIN_TRIPS departures inside
  // that day's analysis window on one calendar day of the reference week (OC Transpo 111: one service per weekday date, 2 trips
  // a day; CTA 9 from 95th: its trips outside the grading window).
  const strict = (options.perDayInWindow ?? FROM_ROWS_PER_DAY_IN_WINDOW) && !(options.keepNamed?.has(directionKey) ?? false);
  const windowOk = new Map<string, boolean>();
  const runsInWindow = (o: Pattern, day: DayType): boolean => {
    const key = `${day}::${o.shapeId}`;
    let ok = windowOk.get(key);
    if (ok === undefined) {
      const { start, end } = DEFAULT_CRITERIA.dayTypes[day]!.timeWindow;
      // With FROM_ROWS_PER_DAY_IN_WINDOW on, the start's trips are counted across the whole route group and direction (MTD 130:
      // one start's trips split across route_ids, no slot alone reaching MIN_TRIPS); off or named, counted per slot as CIV-4511 shipped.
      const startTrips = strict
        ? tripsFromStart.get(`${routeGroupKey.get(sample.route_id) ?? sample.route_id}::${sample.direction_id ?? ''}::${(sample.trip_headsign ?? '').trim().toLowerCase()}::${o.first}`) ?? []
        : [...slot.values()].filter(p => p.first === o.first).flatMap(p => p.trips);
      const own = startTrips.filter(tripId => { const t = firstTime.get(tripId); return t != null && t >= start && t < end; });
      const calendarDays = activeByDay ? dayNames[day] : [null];
      ok = calendarDays.some(name => own.filter(tripId => name == null || activeByDay!.get(name)?.has(tripById.get(tripId)!.service_id)).length >= MIN_TRIPS);
      windowOk.set(key, ok);
    }
    return ok;
  };
  // CIV-4853 / CIV-4817 (FROM_ROWS_PER_DAY_IN_WINDOW, on; named directions exempt): main's own origins are held to the same floor, so a "from" row
  // shows only on a day type where its start runs MIN_TRIPS departures inside the day's window on one calendar day; otherwise
  // its trips join the nearest origin's row (homeOfIn), and a day left with fewer than two origins stays plain.
  const dayAdmits = (o: Pattern, day: DayType): boolean => (!strict && mainSet.has(o)) || runsInWindow(o, day);
  return { tripsByDay, strict, runsInWindow, dayAdmits };
}

/** Stage 12: the day types on which at least two origins qualify, with the origins that do. */
function qualifyingDayTypes(ctx: SlotContext, plan: DayPlan, slotDays: SlotDays, converging: ReadonlySet<Pattern>, origins: readonly Pattern[], mainSet: ReadonlySet<Pattern>): Map<DayType, Set<Pattern>> {
  const { slot, waived, ownStart } = ctx;
  const { tripsByDay, strict, runsInWindow } = slotDays;
  // Every pattern of the slot joins an origin: by its first stop, else by the one origin
  // whose line it starts on (a thin late-night variant of the Ossington pattern, TTC 94),
  // else by the origin it shares the most stops with (more trips on a tie). A pattern
  // starting on the shared trunk or at a stop of its own is a short turn of the whole
  // direction, and its label overstates where those trips start; but a row of its own would
  // read its few trips as the whole service at stops every origin's bus serves (LA Metro
  // 108's Culver City short turns, 30 trips, drew an irregular row beside two origin rows
  // every 10 in the 16-agency scan), so it joins the nearest origin's row instead.
  const homeOf = (pattern: Pattern): Pattern => homeOfIn(origins, pattern);
  const qualifying = new Map<DayType, Set<Pattern>>();
  for (const { day } of plan.days) {
    let total = 0;
    let totalAll = 0;
    for (const p of slot.values()) {
      const n = tripsByDay(p).get(day)?.length ?? 0;
      totalAll += n;
      if (p.stops.size >= MIN_COUNTED_PATTERN_STOPS) total += n;
    }
    const ok = new Set<Pattern>();
    for (const o of converging) {
      // CIV-3808 (named directions): an origin's count includes the patterns pooled into it (the Airport's 7 weekday trips
      // plus the 17 New England Tech trips that run through it), as its row will read them.
      // CIV-5423 (Atlas-Internal#1622): a start-side short turn on this origin's own line, starting at a stop no other
      // origin's line runs through (TransLink Expo westbound: Braid's 76 weekday trips on the Production Way line), counts with
      // the origin whose row it joins, as it starts there for every rider of that branch. Production Way's 79 alone (20% of
      // 391) fell under MIN_TRIP_SHARE, so weekdays drew no origin rows and the branch read under a 5-trip short turn's row.
      const ownLineStarts = (p: Pattern) => p !== o && !converging.has(p) && o.stops.has(p.first) && ![...converging].some(q => q !== o && q.stops.has(p.first));
      const n = waived
        ? [...slot.values()].filter(p => homeOf(p) === o).reduce((sum, p) => sum + (tripsByDay(p).get(day)?.length ?? 0), 0)
        : (tripsByDay(o).get(day)?.length ?? 0) + [...slot.values()].filter(ownLineStarts).reduce((sum, p) => sum + (tripsByDay(p).get(day)?.length ?? 0), 0);
      const mainDay = !strict && mainSet.has(o) && n >= MIN_TRIPS && n >= totalAll * MIN_TRIP_SHARE;
      if (n >= MIN_TRIPS && (n >= total * MIN_TRIP_SHARE || ownStart(o)) && (mainDay || runsInWindow(o, day))) ok.add(o);
    }
    if (ok.size >= 2) qualifying.set(day, ok);
  }
  return qualifying;
}

/** Stage 13: grows the qualifying day types by any day a labelled trip also runs on, so a day type is labelled whole or not at all. */
function growLabelledDays(slot: ReadonlyMap<string, Pattern>, plan: DayPlan, slotDays: SlotDays, qualifying: ReadonlyMap<DayType, unknown>): Set<DayType> {
  const { tripsByDay } = slotDays;
  // Labelled day types: the qualifying ones, then any day type on which a trip of the slot
  // that is already labelled also runs, until nothing is added, so a day type is labelled
  // whole or not at all and no row of it splits into a labelled and a plain half (a
  // pattern whose trips run only on a non-qualifying day, or a Friday-only service).
  const labelledDays = new Set<DayType>(qualifying.keys());
  let grew = true;
  while (grew) {
    grew = false;
    const chosen = new Set<string>();
    for (const p of slot.values()) for (const day of labelledDays) for (const tripId of tripsByDay(p).get(day) ?? []) chosen.add(tripId);
    for (const { day } of plan.days) {
      if (labelledDays.has(day)) continue;
      for (const p of slot.values()) {
        if ((tripsByDay(p).get(day) ?? []).some(tripId => chosen.has(tripId))) { labelledDays.add(day); grew = true; break; }
      }
    }
  }
  return labelledDays;
}

/** Stage 14: the label of every trip of the slot, per labelled day type, from the origin its pattern pools into. */
function labelSlotTrips(ctx: SlotContext, plan: DayPlan, slotDays: SlotDays, origins: readonly Pattern[], labelledDays: ReadonlySet<DayType>): Map<string, string> {
  const { slot } = ctx;
  const { tripsByDay, dayAdmits } = slotDays;
  // Per day type, the origins that day admits: one outside the window floor is not an origin there, its trips pool into the
  // nearest origin left (homeOf), and a day with fewer than two origins left stays plain.
  const labelOf = new Map<string, string>();
  for (const { day } of plan.days) {
    if (!labelledDays.has(day)) continue;
    const dayOrigins = origins.filter(o => dayAdmits(o, day));
    if (dayOrigins.length < 2) continue;
    for (const pattern of slot.values()) {
      // Rows stay apart (CIV-4022): where two starts' first open stops share a name, both keep their own first stop's name.
      const home = homeOfIn(dayOrigins, pattern);
      const shared = dayOrigins.some(o => o !== home && o.firstName === home.firstName && o.firstStopName !== home.firstStopName);
      const label = originVariantLabel(shared ? home.firstStopName : home.firstName);
      for (const tripId of tripsByDay(pattern).get(day) ?? []) if (!labelOf.has(tripId)) labelOf.set(tripId, label);
    }
  }
  return labelOf;
}

/**
 * Labels the trips of converging-origin patterns; returns the number of trips labelled.
 * `activeByDay` is the pipeline's active service set per calendar day (activeServiceIdsByCalendarDay);
 * a feed with no calendar at all (a test fixture) counts every trip on one day.
 */
export function labelConvergingOrigins(gtfs: GtfsData, activeByDay: Map<DayName, Set<string>> | null = activeServiceIdsByCalendarDay(gtfs), options: ConvergingOriginOptions = {}): number {
  const routeGroupKey = new Map((gtfs.routes ?? []).map(r => [r.route_id, r.route_short_name?.trim() || `id:${r.route_id}`] as const));
  const stopIndex = indexStops(gtfs);
  const { tripById, seqs } = indexTrips(gtfs);
  const feed: FeedIndex = { routeGroupKey, at: stopIndex.at, tripById, ...buildPatterns(gtfs, routeGroupKey, seqs, stopIndex) };
  const plan = planDays(activeByDay);
  let labelled = 0;
  for (const slot of feed.slots.values()) {
    const read = readSlot(slot, feed, options);
    if (!read) continue;
    const { ctx, patterns } = read;
    const converging = pairConverging(ctx, patterns);
    const mainSet = mainRuleOrigins(ctx, patterns);
    if (converging.size < 2) continue;
    addStubOrigins(ctx, converging);
    if (ctx.waived) {
      dropThroughRunning(converging);
      if (converging.size < 2) continue;
    }
    if (options.shapeFilter) {
      dropUndrawnOrigins(ctx, converging, options.shapeFilter, tripById);
      if (converging.size < 2) continue;
    }
    const origins = [...converging];
    const slotDays = readSlotDays(ctx, feed, plan, activeByDay, mainSet, options);
    const qualifying = qualifyingDayTypes(ctx, plan, slotDays, converging, origins, mainSet);
    if (qualifying.size === 0) continue;
    const labelledDays = growLabelledDays(slot, plan, slotDays, qualifying);
    const labelOf = labelSlotTrips(ctx, plan, slotDays, origins, labelledDays);
    for (const [tripId, label] of labelOf) { tripById.get(tripId)!.route_variant = label; labelled++; }
  }
  return labelled;
}
