import {
    GtfsData,
    GtfsFrequency,
    RawRouteDepartures,
    ALL_DAYS,
    DAY_TO_TYPE,
} from '../types/gtfs';
import { t2m, getModeName, expandTripFrequencyWindows, parseFrequencyWindow, type FrequencyWindow } from './transit-utils';
import { getActiveServiceIds } from './activeServiceIds';
import { readWeekOf } from './readWeek';
import { isRailRoute } from './routeMode';
import { lastStopsByTrip } from './lastOpenStop';
import { TIME_PERIODS } from '../shared/config.js';
import { FOLD_SAME_STOP_LONE_TRIPS } from '../shared/rules/flags.js';
import { DEFAULT_CRITERIA } from './defaults';
import { readStopTimes } from './stopTimesView.js';
import { directionDayKey, type RowTrips } from './tripsLeavingPeriods.js';

/** CIV-1722: departures a day-pick pattern needs in a period to count as that period's service (MIN_SCHEDULE_DEPARTURES). */
const MIN_DAY_PICK_PERIOD_DEPARTURES = 3;

/**
 * Expand frequency-based trips into individual departure times.
 * Rejects headways < 60 seconds (invalid for scheduled transit analysis).
 * Uses the same rules as stop-level expansion in process-core
 * (expandTripFrequencyWindows): a row that is one scheduled trip adds only that
 * trip (#702, #706), and a later row's departures inside an earlier row's
 * window on the same trip are not counted twice (#711).
 */
function expandFrequencies(
    frequencies: GtfsFrequency[] | undefined,
    stopTimes: GtfsData['stopTimes'],
): Map<string, number[]> {
    const expanded = new Map<string, number[]>();
    if (!frequencies || frequencies.length === 0) return expanded;

    const byTrip = new Map<string, FrequencyWindow[]>();
    for (const freq of frequencies) {
        const window = parseFrequencyWindow(freq);
        if (!window) continue;
        if (!byTrip.has(freq.trip_id)) byTrip.set(freq.trip_id, []);
        byTrip.get(freq.trip_id)!.push(window);
    }

    // First-to-last stop_times span per frequency trip, measured the same way as
    // process-core (earliest and latest departure_time or arrival_time).
    const spanBounds = new Map<string, [number, number]>();
    for (const st of readStopTimes({ stopTimes })) {
        if (!byTrip.has(st.trip_id)) continue;
        const mins = t2m(st.departure_time || st.arrival_time);
        if (mins === null) continue;
        const bounds = spanBounds.get(st.trip_id);
        if (!bounds) spanBounds.set(st.trip_id, [mins, mins]);
        else {
            if (mins < bounds[0]) bounds[0] = mins;
            if (mins > bounds[1]) bounds[1] = mins;
        }
    }

    for (const [tripId, windows] of byTrip) {
        const bounds = spanBounds.get(tripId);
        const departures = expandTripFrequencyWindows(windows, bounds ? bounds[1] - bounds[0] : undefined);
        if (departures.length > 0) expanded.set(tripId, departures);
    }

    return expanded;
}

type TripDepartureData = { depTime: number; routeId: string; dirId: string; serviceId: string; missingDir: boolean; shapeId: string | null; headsign: string | null; routeVariant: string | null; blockTrip: boolean };

/**
 * Block trips (Clemson Area Transit, #1040): a trip with three or more stops whose only timed
 * stops are its first and its last, every stop in between blank. The feed writes one such trip
 * per vehicle shift, so the first stop's time is when the shift starts (often 00:00 or 07:00),
 * not a departure a rider can catch. Read only for agencies that opt in (`skipBlockTripHeadways`).
 * A trip with any timed stop in between, or one given departures by frequencies.txt, is not one.
 */
function findBlockTrips(stopTimes: GtfsData['stopTimes']): Set<string> {
    const stats = new Map<string, { stops: number; timed: number; firstSeq: number; lastSeq: number; firstTimed: boolean; lastTimed: boolean }>();
    for (const st of readStopTimes({ stopTimes })) {
        const seq = parseInt(st.stop_sequence);
        if (Number.isNaN(seq)) continue;
        const timed = !!(st.departure_time || st.arrival_time);
        let s = stats.get(st.trip_id);
        if (!s) {
            s = { stops: 0, timed: 0, firstSeq: seq, lastSeq: seq, firstTimed: timed, lastTimed: timed };
            stats.set(st.trip_id, s);
        }
        s.stops++;
        if (timed) s.timed++;
        if (seq < s.firstSeq) { s.firstSeq = seq; s.firstTimed = timed; }
        if (seq > s.lastSeq) { s.lastSeq = seq; s.lastTimed = timed; }
    }
    const blockTrips = new Set<string>();
    for (const [tripId, s] of stats) {
        if (s.stops >= 3 && s.timed === 2 && s.firstTimed && s.lastTimed) blockTrips.add(tripId);
    }
    return blockTrips;
}

/**
 * CIV-4022: a trip renamed after its last open stop (its own last stop is a closed layover) joins the pattern that already
 * carries that name in its route and direction, by taking that pattern's busiest shape, so its trips add to it instead of
 * forming a separate same-named pattern that competes for the slot (LA Metro 92 Saturday: trips to the closed "Terminal 28 -
 * West Lot" renamed "Main / Olympic" won the slot over the 6 trips that end there and those 6 dropped). Only renamed trips
 * move, and only where trips not renamed already carry the name; returns trip id → joined shape.
 */
function joinedLayoverShapes(
    trips: GtfsData['trips'],
    headsignOf: (trip: GtfsData['trips'][number]) => string | null,
    lastOpenStop: ReadonlyMap<string, string>,
    lastAnyStop: ReadonlyMap<string, string>,
): Map<string, string> {
    const out = new Map<string, string>();
    // Renamed in preprocessing (synthesizeTripHeadsigns), or here when a blank headsign reaches phase 1.
    const renamed = trips.filter(t => t.headsign_past_layover
        || (!t.trip_headsign?.trim() && lastOpenStop.get(t.trip_id) !== lastAnyStop.get(t.trip_id)));
    if (renamed.length === 0) return out;
    const renamedIds = new Set(renamed.map(t => t.trip_id));
    const keyOf = (t: GtfsData['trips'][number], headsign: string) =>
        `${t.route_id}::${t.direction_id?.trim() || '0'}::${headsign}::${t.route_variant?.trim() || ''}`;
    const shapeCounts = new Map<string, Map<string, number>>();
    for (const t of trips) {
        const headsign = headsignOf(t);
        if (renamedIds.has(t.trip_id) || !headsign || !t.shape_id) continue;
        const key = keyOf(t, headsign);
        const counts = shapeCounts.get(key) ?? new Map<string, number>();
        counts.set(t.shape_id, (counts.get(t.shape_id) ?? 0) + 1);
        shapeCounts.set(key, counts);
    }
    for (const t of renamed) {
        const headsign = headsignOf(t);
        const counts = headsign ? shapeCounts.get(keyOf(t, headsign)) : undefined;
        if (!counts) continue;
        const busiest = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
        out.set(t.trip_id, busiest);
    }
    return out;
}

/**
 * Builds a map of trip_id → origin departure time (minutes from midnight).
 * Origin = the stop with the lowest stop_sequence for that trip.
 * Frequency-based trips are expanded into synthetic per-departure entries.
 */
function buildTripDepartures(
    gtfs: GtfsData,
    detectBlockTrips = false,
): Map<string, TripDepartureData> {
    const { trips, stopTimes } = gtfs;

    const tripFirstDep = new Map<string, number>();
    const tripFirstSeq = new Map<string, number>();

    // The last stop riders can use names a trip with a blank headsign (CIV-4022). Origins read every stop, closed ones too.
    const { open: lastStopByTrip, last: lastAnyStopByTrip } = lastStopsByTrip(stopTimes, gtfs.skipClosedLastStops, gtfs.stops);
    for (const st of readStopTimes({ stopTimes })) {
        const seq = parseInt(st.stop_sequence);
        if (Number.isNaN(seq)) continue;
        const existing = tripFirstSeq.get(st.trip_id);
        if (existing === undefined || seq < existing) {
            const dep = t2m(st.departure_time) ?? t2m(st.arrival_time);
            if (dep !== null) {
                tripFirstDep.set(st.trip_id, dep);
                tripFirstSeq.set(st.trip_id, seq);
            }
        }
    }

    // Map stopId to stop_name
    const stopNameById = new Map((gtfs.stops ?? []).map(s => [s.stop_id, s.stop_name]));

    const freqExpanded = expandFrequencies(gtfs.frequencies, stopTimes);

    const blockTrips = detectBlockTrips ? findBlockTrips(stopTimes) : null;

    const headsignOf = (trip: (typeof trips)[number]): string | null => {
        const own = trip.trip_headsign?.trim() || null;
        if (own) return own;
        const lastStopId = lastStopByTrip.get(trip.trip_id);
        return lastStopId ? stopNameById.get(lastStopId) ?? null : null;
    };
    const joinedShape = joinedLayoverShapes(trips, headsignOf, lastStopByTrip, lastAnyStopByTrip);

    const result = new Map<string, TripDepartureData>();
    for (const trip of trips) {
        const headsign = headsignOf(trip);

        const tripMeta = {
            routeId: trip.route_id,
            dirId: trip.direction_id?.trim() || '0',
            serviceId: trip.service_id,
            missingDir: !trip.direction_id?.trim(),
            shapeId: joinedShape.get(trip.trip_id) ?? trip.shape_id ?? null,
            headsign: headsign,
            routeVariant: trip.route_variant?.trim() || null,
        };

        const freqDeps = freqExpanded.get(trip.trip_id);
        if (freqDeps) {
            // Frequency-based trip: use synthetic departures; stop_times baseDep not required.
            for (let i = 0; i < freqDeps.length; i++) {
                result.set(`${trip.trip_id}__freq_${i}`, { depTime: freqDeps[i], ...tripMeta, blockTrip: false });
            }
        } else {
            const baseDep = tripFirstDep.get(trip.trip_id);
            if (baseDep === undefined) continue;
            result.set(trip.trip_id, { depTime: baseDep, ...tripMeta, blockTrip: blockTrips?.has(trip.trip_id) ?? false });
        }
    }

    if (blockTrips) {
        // A block trip counts as one only when its whole pattern (route, direction, headsign, shape,
        // variant: the grouping computeRawDepartures reads) is block trips. Central's Sunday 16:00
        // trip is a block trip, but it is the last of an hourly pattern whose other trips are
        // timed, so it stays a departure.
        const patternKey = (d: TripDepartureData) => `${d.routeId}::${d.dirId}::${d.headsign ?? ''}::${d.shapeId ?? ''}::${d.routeVariant ?? ''}`;
        const patternHasTimedTrip = new Set<string>();
        for (const d of result.values()) if (!d.blockTrip) patternHasTimedTrip.add(patternKey(d));
        for (const d of result.values()) if (d.blockTrip && patternHasTimedTrip.has(patternKey(d))) d.blockTrip = false;
    }

    return result;
}

/**
 * Trip ids of the block trips (see findBlockTrips) whose whole pattern is block trips, for an
 * agency that opts in with `skipBlockTripHeadways`. Stop-level headways leave them out, as the
 * route-level count does in computeRawDepartures.
 */
export function findBlockOnlyTripIds(gtfs: GtfsData): Set<string> {
    const ids = new Set<string>();
    if (!gtfs.trips || !gtfs.stopTimes) return ids;
    for (const [tripId, data] of buildTripDepartures(gtfs, true)) if (data.blockTrip) ids.add(tripId);
    return ids;
}

/**
 * Deduplicates exact duplicate departure times (same minute) from overlapping
 * service_ids. Preserves legitimately close departures on high-frequency routes.
 */
function deduplicateDepartures(times: number[]): number[] {
    if (times.length === 0) return [];
    const sorted = [...times].sort((a, b) => a - b);
    const result = [sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] !== result[result.length - 1]) result.push(sorted[i]);
    }
    return result;
}

/**
 * Phase 1: Extract raw departure data from GTFS.
 *
 * Produces one RawRouteDepartures per route/direction/day (Mon–Sun).
 * No time window filtering, no tier classification — all gaps preserved.
 */
export function computeRawDepartures(
    gtfs: GtfsData,
    referenceDate?: string,
    shapeFilter?: Map<string, Set<string>>,
    agencySlug?: string,
    options?: {
        skipBlockTripHeadways?: boolean;
        /** CIV-1720: per headsign key, shapes the filter holds only from a day's own pick. */
        dayPickShapes?: Map<string, Set<string>>;
        /** CIV-4537: receives the lone groups #720 keeps out of the result, flagged lone, for the stop display only. */
        loneGroups?: RawRouteDepartures[];
        /** CIV-6822: receives the trips behind the rows (markLeavingPeriods). */
        onRowTrips?: (trips: RowTrips) => void;
        /** CIV-4537 same-stops fold; defaults to FOLD_SAME_STOP_LONE_TRIPS (off). */
        foldSameStopLoneTrips?: boolean;
    },
): RawRouteDepartures[] {
    const { routes } = gtfs;
    if (!routes || !gtfs.trips || !gtfs.stops || !gtfs.stopTimes) return [];

    const routeById = new Map(routes.map(r => [r.route_id, r]));
    const skipBlockTripHeadways = options?.skipBlockTripHeadways === true;
    const tripData = buildTripDepartures(gtfs, skipBlockTripHeadways);
    // CIV-1101: with no date passed in, read the one service-day model's week (readWeekOf).
    const { calendar, calendarDates, referenceDate: refDate } = referenceDate
        ? { calendar: gtfs.calendar, calendarDates: gtfs.calendarDates, referenceDate }
        : readWeekOf(gtfs);
    const results: RawRouteDepartures[] = [];
    const tripIdsOf = new Map<RawRouteDepartures, string[]>();
    const directionTrips = new Map<string, string[]>();

    for (const day of ALL_DAYS) {
        const activeServiceIds = getActiveServiceIds(calendar, calendarDates, day, refDate);
        if (activeServiceIds.size === 0) continue;

        const grouped = new Map<string, {
            routeId: string; dirId: string; headsign?: string; shapeId?: string; routeVariant?: string;
            times: number[]; tripIds: string[]; serviceIds: Set<string>; missingDir: boolean; allBlockTrips: boolean;
            dayPick: boolean;
        }>();

        for (const [tripId, data] of tripData) {
            if (!activeServiceIds.has(data.serviceId)) continue;
            const directionDay = directionDayKey(data.routeId, data.dirId, day);
            const inDirection = directionTrips.get(directionDay);
            if (inDirection) inDirection.push(tripId); else if (DAY_TO_TYPE[day] === 'Weekday') directionTrips.set(directionDay, [tripId]);
            // Split by headsign and physical shape so two branches with the same displayed
            // destination cannot be interleaved into a falsely short frequency.
            const key = (data.headsign)
                ? `${data.routeId}::${data.dirId}::${data.headsign}::${data.shapeId ?? ''}::${data.routeVariant ?? ''}`
                : `${data.routeId}::${data.dirId}::${data.shapeId ?? ''}::${data.routeVariant ?? ''}`;
            const baseKey = `${data.routeId}::${data.dirId}`;
            if (shapeFilter) {
                // Prefer headsign-specific filter when available (handles genuine headsign
                // branches like DRT 905 "A - Windfields Farm" vs "C - Uxbridge"). Falls
                // back to the base routeId::dirId filter for undifferentiated short-turns.
                const headsignKey = data.headsign ? `${baseKey}::${data.headsign}` : null;
                const expected = (headsignKey && shapeFilter.has(headsignKey))
                    ? shapeFilter.get(headsignKey)!
                    : shapeFilter.get(baseKey);
                if (expected && !expected.has(data.shapeId as string)) continue;
            }
            const dayPick = !!data.headsign && !!options?.dayPickShapes?.get(`${baseKey}::${data.headsign}`)?.has(data.shapeId as string);
            if (!grouped.has(key)) grouped.set(key, {
                routeId: data.routeId,
                dirId: data.dirId,
                headsign: data.headsign || undefined,
                shapeId: data.shapeId || undefined,
                routeVariant: data.routeVariant || undefined,
                times: [],
                tripIds: [],
                serviceIds: new Set(),
                missingDir: false,
                allBlockTrips: true,
                dayPick,
            });
            const group = grouped.get(key)!;
            if (!data.blockTrip) group.allBlockTrips = false;
            group.times.push(data.depTime);
            group.tripIds.push(tripId);
            group.serviceIds.add(data.serviceId);
            if (data.missingDir) group.missingDir = true;
        }

        const dayStart = results.length;
        const fromDayPick = new Set<RawRouteDepartures>();
        for (const [, group] of grouped) {
            const { routeId, dirId, headsign, shapeId, routeVariant } = group;
            let departureTimes = deduplicateDepartures(group.times);
            // #1040 (opt-in): a pattern whose every departure is a block trip's shift start has no
            // timetable, so it keeps one departure and reads as one-off with no headway.
            if (skipBlockTripHeadways && group.allBlockTrips && departureTimes.length > 1) departureTimes = [departureTimes[0]];
            // #720: one departure is kept; phase 2 draws it as one-off (TARC 99).
            if (departureTimes.length === 0) continue;

            const gaps: number[] = [];
            for (let i = 1; i < departureTimes.length; i++) {
                gaps.push(departureTimes[i] - departureTimes[i - 1]);
            }

            const warnings: string[] = [];
            if (group.missingDir) {
                warnings.push(`direction_id missing from feed — all trips merged into one direction; headways may be understated`);
            }

            const route = routeById.get(routeId);
            const routeType = route?.route_type || '3';

            results.push({
                route: routeId,
                dir: dirId,
                headsign,
                routeVariant,
                day,
                routeType,
                modeName: getModeName(routeType),
                railLike: isRailRoute(route ?? { route_type: String(routeType) }, agencySlug),
                shapeId,
                departureTimes,
                gaps,
                serviceSpan: {
                    start: departureTimes[0],
                    end: departureTimes[departureTimes.length - 1],
                },
                tripCount: departureTimes.length,
                serviceIds: Array.from(group.serviceIds),
                warnings,
            });
            tripIdsOf.set(results[results.length - 1], group.tripIds);
            if (group.dayPick) fromDayPick.add(results[results.length - 1]);
        }
        // CIV-1720: a pattern kept only by a day's own shape pick is dropped on a day when another
        // pattern of its direction has a timetable (two or more departures, as #720 reads it below).
        // CIV-1722: unless it has MIN_SCHEDULE_DEPARTURES in a period where none of those patterns
        // runs: it is then that period's service, not a second line beside it. OC Transpo 24 on
        // Sundays runs a short "St-Laurent" pattern 9:23-17:53 and "Blair" only from 21:13; 35's
        // weekday "Avalon" runs its long pattern in the peaks and its short one between them.
        if (fromDayPick.size > 0) {
            const drawnTimes = new Map<string, number[]>();
            for (const r of results.slice(dayStart)) {
                if (fromDayPick.has(r) || r.departureTimes.length < 2) continue;
                const k = `${r.route}::${r.dir}`;
                drawnTimes.set(k, [...(drawnTimes.get(k) ?? []), ...r.departureTimes]);
            }
            const inPeriod = (times: readonly number[], start: number, end: number) => times.filter(t => t >= start && t < end).length;
            const fillsAPeriod = (r: RawRouteDepartures, drawn: readonly number[]) => TIME_PERIODS.some(({ startHour, endHour }) =>
                inPeriod(r.departureTimes, startHour * 60, endHour * 60) >= MIN_DAY_PICK_PERIOD_DEPARTURES && inPeriod(drawn, startHour * 60, endHour * 60) === 0);
            const kept = results.slice(dayStart).filter(r => {
                if (!fromDayPick.has(r)) return true;
                const drawn = drawnTimes.get(`${r.route}::${r.dir}`);
                return !drawn || fillsAPeriod(r, drawn);
            });
            results.splice(dayStart, results.length - dayStart, ...kept);
        }
    }

    // #720: a group with one departure is kept only when its route direction has no group with
    // two or more on any day, so a route whose every pattern runs once a day (TARC 99, coast-rta's
    // TL-1xx trippers) is drawn as one-off, while a stray single trip of a route with a timetable
    // (a short-turn train, a Monday-only template trip) stays out of that route's numbers.
    // CIV-4762 (Ryan: "Show them as their own rows"): per day type, so a route, direction and day type whose only trips run alone
    // (Ontario Northland 501's one Sunday trip toward Sudbury) keeps its own row: it has no row its lone trips could show on.
    const slotOfDay = (r: RawRouteDepartures) => `${r.route}::${r.dir}::${DAY_TO_TYPE[r.day]}`;
    const timetabled = new Set(results.filter(r => r.departureTimes.length >= 2).map(slotOfDay));
    // CIV-4537 (Ryan: "A trip that runs alone on its pattern that day never sets a route's frequency; it still shows as the first
    // or last trip and at its stops"): that stray single trip stays out of the result, so no route figure reads it, and goes
    // flagged to options.loneGroups for the stop display only (loneTripStops.ts).
    const isLone = (r: RawRouteDepartures) => r.departureTimes.length < 2 && timetabled.has(slotOfDay(r));
    if (options?.foldSameStopLoneTrips ?? FOLD_SAME_STOP_LONE_TRIPS) foldSameStopLoneTrips(results, isLone, tripIdsOf, gtfs.stopTimes);
    for (const r of results) if (isLone(r)) options?.loneGroups?.push({ ...r, lone: true, loneTripIds: tripIdsOf.get(r) ?? [] });
    const kept = results.filter(r => !isLone(r));
    options?.onRowTrips?.({ tripIdsOf, directionTrips, departureOf: id => tripData.get(id)?.depTime });
    return kept;
}

/**
 * CIV-4537 same-stops fold (behind FOLD_SAME_STOP_LONE_TRIPS, off): a lone group whose trip serves exactly the stops of a
 * timetabled group of its route, direction and day, in the same order, picking up and dropping off where that group's trip
 * does, joins that group (the busiest such group) as one more departure, so it counts toward the route's figures. A lone trip
 * that covers only part of the line (Kingston 2's 4:42 AM, 63% of the stops) stays lone.
 */
function foldSameStopLoneTrips(
    results: RawRouteDepartures[],
    isLone: (r: RawRouteDepartures) => boolean,
    tripIdsOf: Map<RawRouteDepartures, readonly string[]>,
    stopTimes: GtfsData['stopTimes'],
): void {
    const lone = results.filter(isLone);
    if (lone.length === 0) return;
    const wanted = new Set<string>();
    for (const r of lone) for (const id of tripIdsOf.get(r) ?? []) wanted.add(id);
    const slotOf = (r: RawRouteDepartures) => `${r.route}::${r.dir}::${r.day}`;
    const lonelySlots = new Set(lone.map(slotOf));
    const targets = results.filter(r => !isLone(r) && r.departureTimes.length >= 2 && lonelySlots.has(slotOf(r)));
    for (const t of targets) { const first = tripIdsOf.get(t)?.[0]; if (first) wanted.add(first); }
    // Each wanted trip's stop pattern: stop, and whether riders can board and alight there, in stop order.
    const rows = new Map<string, Array<{ seq: number; key: string }>>();
    for (const st of readStopTimes({ stopTimes })) {
        if (!wanted.has(st.trip_id)) continue;
        const key = `${st.stop_id}|${st.pickup_type === '1' ? 0 : 1}${st.drop_off_type === '1' ? 0 : 1}`;
        (rows.get(st.trip_id) ?? rows.set(st.trip_id, []).get(st.trip_id)!).push({ seq: Number(st.stop_sequence), key });
    }
    const patternOf = (tripId: string | undefined) => tripId == null ? null
        : (rows.get(tripId) ?? []).sort((a, b) => a.seq - b.seq).map(x => x.key).join('>') || null;
    const targetPattern = new Map(targets.map(t => [t, patternOf(tripIdsOf.get(t)?.[0])]));
    // A fold only adds the trip to the row it joins, never changes which departures a row draws. So it joins only a group that
    // is the one group of its headsign and variant that day (Metro Transit 71: a fold gave a 2-trip group a headway, and the
    // row's shape pick (featureDedupe) swapped from the 7-trip group to it, 10 -> 3 trips), and only where the day's analysis
    // window keeps reading the same departures (Metro Transit 64: a second in-window trip ended phase 2's all-times
    // fallback for a group with one, dropping its two early trips; transit-phase2.ts).
    const siblingsOf = (t: RawRouteDepartures) => results.filter(o => o !== t && !isLone(o) && slotOf(o) === slotOf(t)
        && (o.headsign ?? '') === (t.headsign ?? '') && (o.routeVariant ?? '') === (t.routeVariant ?? ''));
    const inWindow = (t: RawRouteDepartures, times: readonly number[]) => {
        const window = DEFAULT_CRITERIA.dayTypes[DAY_TO_TYPE[t.day]]?.timeWindow;
        return window ? times.filter(m => m >= window.start && m <= window.end).length : times.length;
    };
    // And the trip must sit within the group's own rhythm: folding it never makes the group's longest gap longer. A trip at the
    // far end of the service day (NYC A toward Euclid Av: a night pattern every 20 from 12:39 to 5:04 AM, and a lone 24:20 over
    // the same stops) would open a 19-hour gap no rider waits through; it stays lone and still counts at its stops.
    const longestGap = (times: readonly number[]) => {
        const sorted = [...times].sort((a, b) => a - b);
        return Math.max(0, ...sorted.slice(1).map((m, i) => m - sorted[i]));
    };
    const keepsRow = (t: RawRouteDepartures, added: readonly number[]) =>
        siblingsOf(t).length === 0 && (inWindow(t, t.departureTimes) >= 2 || inWindow(t, [...t.departureTimes, ...added]) < 2)
        && longestGap([...t.departureTimes, ...added]) <= longestGap(t.departureTimes);
    const folded = new Set<RawRouteDepartures>();
    for (const r of lone) {
        const own = patternOf(tripIdsOf.get(r)?.[0]);
        if (!own) continue;
        const into = targets.filter(t => slotOf(t) === slotOf(r) && targetPattern.get(t) === own)
            .sort((a, b) => b.departureTimes.length - a.departureTimes.length)[0];
        if (!into || !keepsRow(into, r.departureTimes)) continue;
        const times = [...new Set([...into.departureTimes, ...r.departureTimes])].sort((a, b) => a - b);
        into.departureTimes = times;
        into.gaps = times.slice(1).map((t, i) => t - times[i]);
        into.serviceSpan = { start: times[0], end: times[times.length - 1] };
        into.tripCount = times.length;
        into.serviceIds = [...new Set([...into.serviceIds, ...r.serviceIds])];
        tripIdsOf.set(into, [...(tripIdsOf.get(into) ?? []), ...(tripIdsOf.get(r) ?? [])]);
        folded.add(r);
    }
    if (folded.size > 0) results.splice(0, results.length, ...results.filter(r => !folded.has(r)));
}
