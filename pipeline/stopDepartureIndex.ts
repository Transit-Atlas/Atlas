/**
 * The stop departure index, the stop_times pass and the frequencies.txt expansion, moved out of process-core (CIV-4149).
 *
 * createStopDepIndex builds each trip's stop groups (route group, headsign and shape, on each map's representative
 * weekday, #710), stop_times by trip, and creates every stop departure list empty: the group, headsign and shape
 * lists, their departure twins (departuresOf, one WeakMap every reader shares, CIV-1071), the night and Monday-morning
 * lists, the stretch visits and the shared, rush and read-only pool lists. process-core binds each to the same name
 * and passes the same objects on; nothing here copies one. runStopTimesPass fills them from stop_times after the
 * feature dedupe has filled the eligible-headsign sets, then runFrequencyExpansion adds each frequencies.txt template's
 * generated departures, in that order.
 */
import type { GtfsData, DayName, DayType } from '../types/gtfs.js';
import { DAY_TYPES, WEEKDAYS } from '../types/gtfs.js';
import type { ProcessOptions } from './process-core.js';
import { pickRepresentativeWeekday, ROUTE_FULL_WEEK_MIN_WEEKDAYS } from './representativeWeekday.js';
import { findBlockOnlyTripIds } from './transit-phase1.js';
import { convergingOriginShapeKeys } from './convergingOrigins.js';
import { createMetricHeadsign } from './originRows.js';
import { resolveDisplayHeadsign } from '../shared/headsignDisplay.js';
import { MINUTES_PER_DAY, SPARKLINE_START_HOUR } from '../shared/config.js';
import { tallyDepartures } from '../shared/combinedService.js';
import { parseFrequencyWindow, t2m, type FrequencyWindow } from './transit-utils.js';
import { isRailRoute } from './routeMode.js';
import { boardsAt } from './stopEligibility.js';
import { addEnding, createEndings, makeLeavesEarlier, makeRidesOn, recordGenerated } from './endingArrivals.js';
import { stationCallsBySign } from './stationCallBySign.js';
import { isSingleTripWindow, isStretchedBlockTrip, frequencyDepartureCounts, expandTripFrequencyOffsets, dropCoincidentTemplateDepartures, windowsRepeatedByTimetable, findChainedTripEnds, firstVisitStopTimes } from './frequencyTemplates.js';
import type { TripVisit } from './tripSets.js';
import { NIGHT_MORNING_END_MIN } from './nightPartStops.js';
import { routeGroupName } from './terminalReadings.js';
import type { TripStartEntry } from './fullRouteBoardings.js';
import { stopTimesOf, TripStopTimes } from './stopTimesView.js';

export type StopTripGroup = {
  routeId: string; shortName: string; dirId: string; dayType: DayType; headsign: string | null;
  /** The trip's display headsign: `headsign` without a rail origin (metricHeadsign, CIV-1152). */
  displayHeadsign: string | null;
  shapeId: string | null; serviceId: string; routeVariant: string | null;
  // Whether this trip's departures go into the group, headsign and shape maps. Always
  // true outside Weekday; for Weekday, true only when the trip runs on that map's day.
  inGroup: boolean; inHeadsign: boolean; inShape: boolean;
};

const MONDAY_MORNING_END_MIN = 12 * 60;

// CIV-1812: the service-day cutoff, 06:00: a trip before it can belong to the previous day's night (its own
// minute AND its service_id's max, serviceIdMaxMinute, must be below it -- see that map's comment). Not the
// Night Service window, which is 2-5 AM (FREQUENCY_RULES.md rule 10).
const SERVICE_DAY_CUTOFF_MIN = 6 * 60;

export type StopDepIndexContext = {
  gtfs: GtfsData;
  options: ProcessOptions | undefined;
  routeById: ReadonlyMap<string, NonNullable<GtfsData['routes']>[number]>;
  lastStopByTrip: ReadonlyMap<string, string>;
  stopNameById: ReadonlyMap<string, string | undefined>;
  activeServiceIdsByDay: ReadonlyMap<DayType, ReadonlySet<string>>;
  activeServiceIdsByCalendarDay: ReadonlyMap<DayName, ReadonlySet<string>>;
  weekdayServiceDays: ReadonlyMap<string, number>;
};

export function createStopDepIndex(ctx: StopDepIndexContext) {
  const { gtfs, options, routeById, lastStopByTrip, stopNameById, activeServiceIdsByDay, activeServiceIdsByCalendarDay, weekdayServiceDays } = ctx;
  // Per-stop headway computation (AI-96): map serviceId → dayTypes, then tripId → groups,
  // so each service block contributes to every applicable weekday/weekend bucket.
  const serviceIdToDayTypes = new Map<string, Set<DayType>>();
  for (const dayType of DAY_TYPES) {
    for (const id of activeServiceIdsByDay.get(dayType) ?? []) {
      const types = serviceIdToDayTypes.get(id) ?? new Set<DayType>();
      types.add(dayType);
      serviceIdToDayTypes.set(id, types);
    }
  }
  // The Weekday stop maps (route/direction group, headsign and shape) each describe ONE
  // representative weekday, picked per map by the same median-count rule phase 2 uses for
  // each route-level Weekday rollup subgroup (#710). Pooling every service that runs on any
  // of Mon-Fri interleaved timetables that never run on the same day (cata-state-college
  // White Loop: Mon-Thu and Friday every 5-6 min shown as every 3) and let a service from
  // only some weekdays set the weekday value. Only days with service are candidates, so a
  // feed with no Monday service (Tue-Fri) still has weekday stop data, and a Monday holiday
  // is already swapped for a typical week by getActiveServiceIds (#658).
  // TRAIN DESTINATION READING (CIV-2025, #1712; Ryan, 2026-11-22: "1", keeping this one train-only rule): a train line's
  // stop data is read by destination, every trip going to its headsign whatever its drawn shape, so short trips and
  // stopping patterns on shapes of their own count (NYC 1 from 238 St, MARC, SEPTA's Girard trolley). CIV-1152: the
  // origins of a rail direction that converge under one headsign (CTA Green's Harlem-bound trips from Ashland/63rd and
  // from Cottage Grove) each key their stop data by headsign and origin. Every other route reads its shape first.
  const railRouteIds = new Set((gtfs.routes ?? []).filter(route => isRailRoute(route, options?.slug)).map(route => route.route_id));
  // CIV-3808: a bus direction the agency names in convergingOriginRows reads each origin's own trips, as a rail line does.
  // CIV-3964: so does a direction named in originOwnTripRows, with no other part of the CIV-3808 setting.
  const originOwnTripDirections = convergingOriginShapeKeys(gtfs.routes, [...(options?.convergingOriginRows ?? []), ...(options?.originOwnTripRows ?? [])]);
  const { metricHeadsign, featureMetricHeadsign } = createMetricHeadsign({ railRouteIds, originOwnTripDirections });
  const stopTripMeta = new Map<string, { shortName: string; dirId: string; headsign: string | null; displayHeadsign: string | null; shapeId: string | null }>();
  for (const trip of gtfs.trips ?? []) {
    if (!serviceIdToDayTypes.has(trip.service_id)) continue;
    // Use shortName as the group key so agencies with multiple route_ids per line (e.g. GO Transit
    // date-prefixed IDs like 04260626-LW / 06260926-LW) merge into one combined stop frequency group.
    const route = routeById.get(trip.route_id);
    const shortName = route?.route_short_name ?? trip.route_id;
    // An empty short name must not become one agency-wide stop group (#717).
    const groupName = routeGroupName(route, trip.route_id);
    const longName = route?.route_long_name?.trim() ?? null;
    let rawHeadsign = trip.trip_headsign?.trim() || null;
    if (!rawHeadsign) {
      const lastStopId = lastStopByTrip.get(trip.trip_id);
      if (lastStopId) rawHeadsign = stopNameById.get(lastStopId) ?? null;
    }
    const displayHeadsign = resolveDisplayHeadsign(rawHeadsign, shortName, longName);
    const headsign = metricHeadsign(trip.route_id, displayHeadsign, trip.route_variant, trip.direction_id);
    stopTripMeta.set(trip.trip_id, { shortName: groupName, dirId: String(trip.direction_id ?? '0'), headsign, displayHeadsign, shapeId: trip.shape_id || null });
  }
  const frequencyDepartureCount = frequencyDepartureCounts(gtfs.frequencies, gtfs.stopTimes);
  // Stop maps are keyed by short name + direction (plus headsign and shape), while phase 2
  // groups by route_id + direction + headsign + shape. That difference is deliberate: stop
  // maps merge route_ids that share a short name (GO date-prefixed ids), and each map picks
  // its own day so a feature whose display shape runs on fewer days keeps its own shape
  // data instead of falling back to another pattern's (cata-state-college VE Campus).
  const weekdayMapKeys = (meta: { shortName: string; dirId: string; headsign: string | null; shapeId: string | null }) => ({
    group: `${meta.shortName}::${meta.dirId}`,
    headsign: meta.headsign ? `${meta.shortName}::${meta.dirId}::${meta.headsign}` : null,
    shape: meta.shapeId,
  });
  // Departures per weekday for every Weekday map key, frequencies.txt windows expanded.
  const weekdayCounts = { group: new Map<string, number[]>(), headsign: new Map<string, number[]>(), shape: new Map<string, number[]>() };
  // Map keys fed by at least one route direction that runs on 3+ weekdays (not partial).
  const servesFullWeek = { group: new Set<string>(), headsign: new Set<string>(), shape: new Set<string>() };
  for (const trip of gtfs.trips ?? []) {
    const meta = stopTripMeta.get(trip.trip_id);
    if (!meta || !serviceIdToDayTypes.get(trip.service_id)!.has('Weekday')) continue;
    const departures = frequencyDepartureCount.get(trip.trip_id) ?? 1;
    const keys = weekdayMapKeys(meta);
    const fullWeek = (weekdayServiceDays.get(`${trip.route_id}::${trip.direction_id?.trim() || '0'}`) ?? 0) >= ROUTE_FULL_WEEK_MIN_WEEKDAYS;
    for (const kind of ['group', 'headsign', 'shape'] as const) {
      const key = keys[kind];
      if (key == null) continue;
      if (fullWeek) servesFullWeek[kind].add(key);
      const counts = weekdayCounts[kind].get(key) ?? WEEKDAYS.map(() => 0);
      WEEKDAYS.forEach((day, index) => {
        if (activeServiceIdsByCalendarDay.get(day)!.has(trip.service_id)) tallyDepartures(counts, index, departures);
      });
      weekdayCounts[kind].set(key, counts);
    }
  }
  const representativeWeekday = { group: new Map<string, DayName>(), headsign: new Map<string, DayName>(), shape: new Map<string, DayName>() };
  for (const kind of ['group', 'headsign', 'shape'] as const) {
    for (const [key, counts] of weekdayCounts[kind]) {
      // Shared with the running time (CIV-84); see pickRepresentativeWeekday for the rule.
      const index = pickRepresentativeWeekday(counts, servesFullWeek[kind].has(key));
      if (index === null) continue;
      representativeWeekday[kind].set(key, WEEKDAYS[index]);
    }
  }
  const tripGroupByTripId = new Map<string, StopTripGroup[]>();
  // Clemson (#1040, opt-in): block trips whose pattern has no timed trip add no stop departures.
  const blockOnlyTripIds = options?.skipBlockTripHeadways ? findBlockOnlyTripIds(gtfs) : null;
  for (const trip of gtfs.trips ?? []) {
    const meta = stopTripMeta.get(trip.trip_id);
    if (!meta) continue;
    if (blockOnlyTripIds?.has(trip.trip_id)) continue;
    const keys = weekdayMapKeys(meta);
    const runsOnRepresentativeDay = (kind: 'group' | 'headsign' | 'shape'): boolean => {
      const key = keys[kind];
      const day = key == null ? undefined : representativeWeekday[kind].get(key);
      return day != null && activeServiceIdsByCalendarDay.get(day)!.has(trip.service_id);
    };
    tripGroupByTripId.set(trip.trip_id, [...serviceIdToDayTypes.get(trip.service_id)!].map(dayType => ({
        routeId: trip.route_id,
        ...meta,
        dayType,
        serviceId: trip.service_id,
        routeVariant: trip.route_variant?.trim() || null,
        inGroup: dayType !== 'Weekday' || runsOnRepresentativeDay('group'),
        inHeadsign: dayType !== 'Weekday' || runsOnRepresentativeDay('headsign'),
        inShape: dayType !== 'Weekday' || runsOnRepresentativeDay('shape'),
    })));
  }
  // Max raw stop_time minute seen anywhere for each service_id. Needed below: a service_id
  // qualifies as a genuine overnight-only block (#297; e.g. CTA Red Line's 00:10-02:45 under
  // its own dedicated service_id, day-type-pooled at the wrong end of the array, invisible to
  // the overnight window [1560,1800]) only if its OWN entire trip set sits below
  // the early-morning cutoff -- NOT merely "has no extended trips". A service_id whose early
  // trip is just that day's own normal start (e.g. CTA's daytime service_id, first trip 03:00,
  // last trip 23:52 -- no extended notation either, but clearly not overnight-only) must NOT
  // qualify, or its early trip gets nonsensically duplicated as a "next night" departure.
  // Verified against MiWay and NYCT Subway too: both have exactly one Monday-active service_id
  // covering the whole day, so neither qualifies -- their apparent tail-end gap (last trip to
  // 6am) has no other Monday service_id to borrow from, meaning the gap is genuinely absent
  // from the feed, not stranded elsewhere. Shifting would fabricate departures, not recover them.
  const serviceIdMaxMinute = new Map<string, number>();
  for (const st of gtfs.stopTimes ?? []) {
    const tripGroups = tripGroupByTripId.get(st.trip_id);
    if (!tripGroups || tripGroups.length === 0) continue;
    const timeStr = st.departure_time || st.arrival_time;
    if (!timeStr) continue;
    const mins = t2m(timeStr);
    if (mins === null) continue;
    const serviceId = tripGroups[0].serviceId;
    const prev = serviceIdMaxMinute.get(serviceId);
    if (prev === undefined || mins > prev) serviceIdMaxMinute.set(serviceId, mins);
  }
  // stopDepsByGroup["routeId::dirId::dayType"] → stopId → sorted departure minutes
  const stopDepsByGroup = new Map<string, Map<string, number[]>>();
  // CIV-226: the service patterns (shape ids) of each row's trips at each stop, by group and headsign key.
  const stopPatternsByKey = new Map<string, Map<string, Set<string>>>();
  // Headsign-scoped deps for display trunk headways (RGRTA 21/22: combined trunk deps
  // from competing branches produced misleading "every 13–30 min" ranges).
  const stopDepsByHeadsignGroup = new Map<string, Map<string, number[]>>();
  // Shape-scoped deps: some feeds (NRT 301/401) reuse one generic headsign across trips
  // on genuinely different shapes (e.g. a short direct pattern and the return leg of a
  // different, unrelated corridor that happens to also end near the same hub stop), so
  // headsign alone doesn't separate them. Keying by the feature's own display shape_id
  // catches this — two trips only pool together here if they trace the same physical path.
  const stopDepsByShapeGroup = new Map<string, Map<string, number[]>>();
  // CIV-3943: the same, for one route only (`${shapeId}::${dayType}::${shortName}`) and split by headsign
  // (`...::${shortName}::${headsign}`), so a row reads only its own route's trips for its own destination on a shape
  // another route's or row's trips also run (Miami-Dade 272 and 288, one headsign each way).
  const stopDepsByShapeRoute = new Map<string, Map<string, number[]>>();
  // CIV-1071: each stop list above has a departure twin: the same visits, less the stop times a rider
  // cannot board at (boardsAt). The lists above say which stops a pattern serves and feed drawing, stop
  // order and every route value; the twins feed only the stop values a feature publishes (stopHeadways,
  // stopPeriodHeadways, stopPeriodCoverageHeadways), so a drop-off-only terminal stays drawn but shows
  // no departures. departuresOf links a list to its twin.
  const departuresOf = new WeakMap<Map<string, number[]>, Map<string, number[]>>();
  const departureTwin = (maps: Map<string, Map<string, number[]>>, key: string): Map<string, number[]> => {
    let served = maps.get(key);
    if (!served) { served = new Map(); maps.set(key, served); }
    let twin = departuresOf.get(served);
    if (!twin) { twin = new Map(); departuresOf.set(served, twin); }
    return twin;
  };
  // #2271 (CIV-4429): for each twin (and each pool member's list), the stops where at least one of its visits leaves: every
  // visit but a trip's arrival at its own last stop (endsTripAt). The twins themselves keep those arrivals, so every reader
  // of them (the platform remap, pooling, the rush overlays) and every route figure stays as it was; only the published
  // stop values (arrivalOnlyStopsOf, rowStopValues.ts) leave out a stop where the row's trips only arrive.
  const leavesFromOf = new WeakMap<Map<string, number[]>, Set<string>>();
  const markLeaves = (twin: Map<string, number[]>, stopId: string) => {
    let set = leavesFromOf.get(twin);
    if (!set) { set = new Set(); leavesFromOf.set(twin, set); }
    set.add(stopId);
  };
  // CIV-7591: the arrivals of trips that end at a stop, beside each departure twin.
  const { endingsOf, endingsFor } = createEndings();
  // The stops of each shape and day where a rider can board: at least one stop time whose
  // pickup_type is not 1. A stop the shape only drops off at (a layover it starts from, a
  // terminal it ends at: LA Metro 28's Division 13 layover and Century City, RFTA L's last stop)
  // has no departure a rider can take, so it gets no stop grade and never settles the tier
  // (#879). Keyed like stopDepsByShapeGroup.
  const boardableStopsByShape = new Map<string, Set<string>>();
  const markBoardable = (shKey: string, stopId: string) => {
    let set = boardableStopsByShape.get(shKey);
    if (!set) { set = new Set(); boardableStopsByShape.set(shKey, set); }
    set.add(stopId);
  };
  // Night-service-only mirrors of stopDepsByGroup/stopDepsByHeadsignGroup (#297): an early
  // (pre-6am) departure on a genuinely overnight-only service_id (see serviceIdMaxMinute above)
  // is shifted +1440 and pushed here instead, so it lands inside the overnight
  // [1560,1800] window without altering the times every other consumer (headway, tier,
  // sparkline, ...) reads from stopDepsByGroup/stopDepsByHeadsignGroup. Deliberately no
  // shape-scoped mirror -- the Step 5 terminalRawTimes fallback bottoms out at stopDepsByGroup
  // regardless, so this still covers every route that reaches the night-service check.
  const stopDepsByGroupNight = new Map<string, Map<string, number[]>>();
  // CIV-1384: Sunday's night runs into Monday's morning, and the Weekday maps hold one representative weekday, whose
  // early trips can be a service that never runs on a Monday (CTA's weekday owls: Tuesday to Saturday). So the Weekday
  // group's departures before noon on services that run on the rider week's Monday, every weekday service counted,
  // as Monday's morning after Sunday's evening (nextDaysAt).
  const mondayMorningByGroup = new Map<string, Map<string, number[]>>();
  const mondayServiceIds = activeServiceIdsByCalendarDay.get('Monday') ?? new Set<string>();
  // CIV-7356: the trips behind mondayMorningByGroup's night departures, so a Sunday night's part of the route reads Monday's own trips.
  const mondayNightVisitsByGroup = new Map<string, Map<string, Array<{ stopId: string; minutes: number }>>>();
  const addMondayNightVisit = (grp: StopTripGroup, tripKey: string, stopId: string, minutes: number) => {
    if (grp.dayType !== 'Weekday' || minutes >= NIGHT_MORNING_END_MIN || !mondayServiceIds.has(grp.serviceId)) return;
    const key = `${grp.shortName}::${grp.dirId}::Weekday`;
    let trips = mondayNightVisitsByGroup.get(key);
    if (!trips) { trips = new Map(); mondayNightVisitsByGroup.set(key, trips); }
    const visits = trips.get(tripKey);
    if (visits) visits.push({ stopId, minutes }); else trips.set(tripKey, [{ stopId, minutes }]);
  };
  // Frequency focus step 3 (shadow): every trip of each route direction day that feeds
  // stopDepsByGroup, with its first visit of each stop, for the stretch selector (tripSets.ts).
  // The same membership as stopDepsByGroup (inGroup, chained ends, frequency expansion); parent
  // stations left out, as patterns are read on the stops the trips list.
  const stretchVisitsByGroup = new Map<string, Map<string, Array<TripVisit & { seq: number }>>>();
  // #2109 (CIV-3852): each trip's headsign, beside its visits, for stopDeparturesToward.
  const stretchTripHeadsign = new Map<string, Map<string, string | null>>();
  const addStretchVisit = (gKey: string, tripKey: string, visit: TripVisit & { seq: number }, headsign?: string | null) => {
    if (headsign !== undefined) {
      let heads = stretchTripHeadsign.get(gKey);
      if (!heads) { heads = new Map(); stretchTripHeadsign.set(gKey, heads); }
      if (!heads.has(tripKey)) heads.set(tripKey, headsign);
    }
    let trips = stretchVisitsByGroup.get(gKey);
    if (!trips) { trips = new Map(); stretchVisitsByGroup.set(gKey, trips); }
    let visits = trips.get(tripKey);
    if (!visits) { visits = []; trips.set(tripKey, visits); }
    visits.push(visit);
  };
  const stopDepsByHeadsignGroupNight = new Map<string, Map<string, number[]>>();
  // CIV-6221: for the departures stopDepsByGroup / stopDepsByHeadsignGroup hold, whether the time at that stop is one Atlas worked
  // out (interpolate-untimed-stops): group key -> stop -> minute -> true where every departure at that minute was, false where one
  // was timed. Filled only for a feed that has any, so every other feed pays nothing and publishes nothing new.
  const trackEstimated = (gtfs.stopTimes ?? []).some(st => st.atlasEstimated === true);
  const estimatedDeps = new Map<string, Map<string, Map<number, boolean>>>();
  const noteEstimated = (key: string, stopId: string, mins: number, estimated: boolean) => {
    if (!trackEstimated) return;
    let stops = estimatedDeps.get(key);
    if (!stops) { stops = new Map(); estimatedDeps.set(key, stops); }
    let minutes = stops.get(stopId);
    if (!minutes) { minutes = new Map(); stops.set(stopId, minutes); }
    minutes.set(mins, estimated && (minutes.get(mins) ?? true));
  };
  // Shared-stretch pooling (CIV-82): each pattern's departures inside its route group,
  // direction and day, all on the GROUP's representative weekday (inGroup), so patterns
  // pooled at a shared stop never mix two different weekdays. Keyed by shape for buses and
  // by headsign for rail, the same scope as each feature's own stop metrics. Read only by
  // annotateSharedStretches; no existing value uses it.
  const stopDepsBySharedMember = new Map<string, Map<string, number[]>>();
  // CIV-850: the same lists for rush-hour-only bus patterns (rushEligibleHeadsigns), which never
  // join stopDepsBySharedMember. Read only by rushPeriodOverlay, for the pattern's own stop values.
  const stopDepsByRushMember = new Map<string, Map<string, number[]>>();
  // CIV-3928: the same lists for irregular and span patterns whose headsign is in no shared pool (readOnlyEligibleHeadsigns).
  // Read only by those patterns' own stop values (readOnlySharersFor); never by another pattern.
  const stopDepsByReadOnlyMember = new Map<string, Map<string, number[]>>();

  // A frequency-based trip has one representative stop-time sequence, while
  // frequencies.txt describes the repeated departures. Add those generated
  // departures to stop-level metrics after the ordinary stop_times pass below.
  const firstDepartureByTripId = new Map<string, number>();
  const lastDepartureByTripId = new Map<string, number>();
  // CIV-6514: each trip's rows come from the stop_times view (stopTimesView.ts), not a map of row lists kept here.
  const stopTimesView = stopTimesOf(gtfs);
  const stopTimesByTripId = new TripStopTimes(stopTimesView);
  for (let i = 0; i < stopTimesView.length; i++) {
    const mins = t2m(stopTimesView.departureTime(i) || stopTimesView.arrivalTime(i));
    if (mins !== null) {
      const tripId = stopTimesView.tripId(i);
      const previous = firstDepartureByTripId.get(tripId);
      if (previous === undefined || mins < previous) firstDepartureByTripId.set(tripId, mins);
      const previousLast = lastDepartureByTripId.get(tripId);
      if (previousLast === undefined || mins > previousLast) lastDepartureByTripId.set(tripId, mins);
    }
  }
  // A bus that ends one trip at a stop and leaves it again on the next trip of the same block,
  // route and direction is one vehicle passing, not two: TTC splits each 47 Lansdowne run at
  // Lansdowne Station (arrive 10:52, depart 10:54 on the next trip), so that stop counted every
  // bus twice and read every 2 min against the route's 7 (#341). The ending trip's arrival there
  // is left out of the pooled stop departures (route group, headsign when the next trip keeps
  // it, shared stretch), where the continuing trip's departure is also counted. The shape's own
  // map keeps it, so the ending trip's terminal stays in its stop list.
  const chainedTripEnds = findChainedTripEnds(gtfs.trips ?? [], stopTimesByTripId, firstDepartureByTripId);
  // #1425: each trip's last stop_sequence, so a shared stretch does not read the arrival of a trip that
  // only reaches the stretch at its last stop as a departure where other trips leave from that stop
  // (Niagara 45B ends at NOTL Campus, 4361, and goes on as route 40, which the same-route chained-end
  // guard above does not see). A loop's
  // closing visit repeats its first stop, which keeps only its first visit, so the loop's start still
  // counts. A one-stop trip is not marked.
  const lastStopSequenceByTripId = new Map<string, number>();
  const firstStopIdByTripId = new Map<string, string>();
  for (const [tripId, tripStops] of stopTimesByTripId) {
    if (tripStops.length < 2) continue;
    lastStopSequenceByTripId.set(tripId, Math.max(...tripStops.map(st => Number(st.stop_sequence))));
    let first = tripStops[0];
    for (const st of tripStops) if (Number(st.stop_sequence) < Number(first.stop_sequence)) first = st;
    firstStopIdByTripId.set(tripId, first.stop_id);
  }
  const isTripFinalStop = (tripId: string, stopSequence: string | number) => lastStopSequenceByTripId.get(tripId) === Number(stopSequence);
  // #2271 (CIV-4429): a visit a rider cannot leave on because the trip ends there: its last stop, unless the trip also
  // starts at that stop or station (a true loop, whose first visit there is a departure). Only leavesFromOf reads this, so
  // the stop values a feature publishes leave out a stop where the row's trips only arrive (CapMetro 550 toward Lakeline
  // Station at Lakeline Station); the served lists, the twins and every route figure they feed still count the visit.
  const endsTripAt = (tripId: string, stopSequence: string | number, stopId: string, parentOf: ReadonlyMap<string, string>) => {
    if (!isTripFinalStop(tripId, stopSequence)) return false;
    const first = firstStopIdByTripId.get(tripId);
    return first !== stopId && parentOf.get(first ?? '') !== stopId;
  };
  return {
    serviceIdToDayTypes, railRouteIds, metricHeadsign, featureMetricHeadsign, weekdayCounts, representativeWeekday, tripGroupByTripId,
    serviceIdMaxMinute, stopDepsByGroup, stopPatternsByKey, stopDepsByHeadsignGroup, stopDepsByShapeGroup, stopDepsByShapeRoute, departuresOf, departureTwin, leavesFromOf, markLeaves, endingsOf, endingsFor,
    boardableStopsByShape, markBoardable, stopDepsByGroupNight, mondayMorningByGroup, mondayServiceIds, addMondayNightVisit, mondayNightVisitsByGroup, stretchVisitsByGroup, stretchTripHeadsign, addStretchVisit,
    stopDepsByHeadsignGroupNight, stopDepsBySharedMember, stopDepsByRushMember, stopDepsByReadOnlyMember,
    firstDepartureByTripId, lastDepartureByTripId, stopTimesByTripId, chainedTripEnds, isTripFinalStop, endsTripAt,
    estimatedDeps, noteEstimated,
  };
}

export type StopDepIndex = ReturnType<typeof createStopDepIndex>;

/** A pool member key for a trip's stop group (sharedPools.ts), or null when the group is in no such pool. */
type MemberKey = (grp: StopTripGroup) => string | null;

export type StopTimesPassContext = StopDepIndex & {
  gtfs: GtfsData;
  tripById: ReadonlyMap<string, NonNullable<GtfsData['trips']>[number]>;
  routesByStop: Map<string, Set<string>>;
  childToParent: ReadonlyMap<string, string>;
  sharedMemberKey: MemberKey;
  rushMemberKey: MemberKey;
  readOnlyMemberKey: MemberKey;
};

export function runStopTimesPass(ctx: StopTimesPassContext) {
  const {
    gtfs, tripById, routesByStop, childToParent, sharedMemberKey, rushMemberKey, readOnlyMemberKey,
    tripGroupByTripId, serviceIdMaxMinute, stopDepsByGroup, stopPatternsByKey, stopDepsByHeadsignGroup, stopDepsByShapeGroup, stopDepsByShapeRoute, departureTwin, markLeaves, endingsFor,
    markBoardable, stopDepsByGroupNight, mondayMorningByGroup, mondayServiceIds, addMondayNightVisit, addStretchVisit, stopDepsByHeadsignGroupNight,
    stopDepsBySharedMember, stopDepsByRushMember, stopDepsByReadOnlyMember, firstDepartureByTripId, chainedTripEnds, isTripFinalStop, endsTripAt, noteEstimated, stopTimesByTripId,
  } = ctx;
  const ridesOn = makeRidesOn(stopTimesByTripId, childToParent), leavesEarlier = makeLeavesEarlier(stopTimesByTripId, childToParent, ridesOn);
  // Track first visit per (trip_id, stop_id) to avoid double-counting loop routes
  // where the terminus appears at both the start and end of the same trip.
  const stopFirstVisit = new Map<string, Set<string>>();
  const callsBySign = new Map<string, ReadonlyMap<string, string>>();

  // A trip with usable frequencies.txt rows is a template: GTFS reads its
  // stop_times only as offsets from each generated start, and the expansion
  // below adds every departure it really makes. Its literal times are not a
  // departure of their own (uga writes templates at 00:00, which showed as
  // fake late-night service, #721). Decided from the rows before any dedupe,
  // so a template whose windows all repeat the timetable adds nothing.
  const frequencyTemplateTripIds = new Set<string>();
  for (const frequency of gtfs.frequencies ?? []) {
    // Same row validity as the expansion (parseFrequencyWindow, shared with
    // route level, #706): a trip whose rows are all unusable keeps its literal
    // stop_times instead of losing every departure.
    const window = parseFrequencyWindow(frequency);
    if (window && window.end > window.start) frequencyTemplateTripIds.add(frequency.trip_id);
  }

  for (const st of gtfs.stopTimes ?? []) {
    const trip = tripById.get(st.trip_id);
    if (!trip) continue;
    if (!routesByStop.has(st.stop_id)) routesByStop.set(st.stop_id, new Set());
    routesByStop.get(st.stop_id)!.add(trip.route_id);

    // Propagate route up to parent station
    const parentId = childToParent.get(st.stop_id);
    if (parentId) {
      if (!routesByStop.has(parentId)) routesByStop.set(parentId, new Set());
      routesByStop.get(parentId)!.add(trip.route_id);
    }

    // Per-stop departure collection
    const chainedEnd = chainedTripEnds.get(`${st.trip_id}|${st.stop_id}|${st.stop_sequence}`);
    const tripGroups = frequencyTemplateTripIds.has(st.trip_id) ? [] : (tripGroupByTripId.get(st.trip_id) ?? []);
    for (const grp of tripGroups) {
      const timeStr = st.departure_time || st.arrival_time;
      if (timeStr) {
        const mins = t2m(timeStr);
        if (mins !== null) {
          const gKey = `${grp.shortName}::${grp.dirId}::${grp.dayType}`;
          const hsKey = grp.headsign ? `${grp.shortName}::${grp.dirId}::${grp.dayType}::${grp.headsign}` : null;
          const shKey = grp.shapeId ? `${grp.shapeId}::${grp.dayType}` : null;
          const shRtKey = shKey ? `${shKey}::${grp.shortName}` : null;
          const shHsKey = shRtKey && grp.headsign ? `${shRtKey}::${grp.headsign}` : null;
          const smKey = sharedMemberKey(grp);
          const rushKey = rushMemberKey(grp);
          const roKey = readOnlyMemberKey(grp);
          const recordPattern = (key: string | null) => {
            if (!key) return;
            let byStop = stopPatternsByKey.get(key);
            if (!byStop) { byStop = new Map(); stopPatternsByKey.set(key, byStop); }
            let set = byStop.get(st.stop_id);
            if (!set) { set = new Set(); byStop.set(st.stop_id, set); }
            set.add(trip.shape_id ?? '');
          };
          if (grp.inGroup) recordPattern(gKey);
          if (grp.inHeadsign) recordPattern(hsKey);
          const pushTwin = (twin: Map<string, number[]>, stopId: string, mins: number) => {
            let arr = twin.get(stopId);
            if (!arr) { arr = []; twin.set(stopId, arr); }
            arr.push(mins);
          };
          const pushDep = (maps: Map<string, Map<string, number[]>>, key: string, stopId: string, mins: number) => {
            let map = maps.get(key);
            if (!map) { map = new Map(); maps.set(key, map); }
            let arr = map.get(stopId);
            if (!arr) { arr = []; map.set(stopId, arr); }
            arr.push(mins);
          };
          const night = mins < SERVICE_DAY_CUTOFF_MIN && (serviceIdMaxMinute.get(grp.serviceId) ?? Infinity) < SERVICE_DAY_CUTOFF_MIN;
          const pushAll = (stopId: string) => {
            const pooledOk = chainedEnd === undefined;
            const headsignOk = chainedEnd !== true;
            if (grp.inGroup && pooledOk) { pushDep(stopDepsByGroup, gKey, stopId, mins); noteEstimated(gKey, stopId, mins, st.atlasEstimated === true); }
            if (grp.dayType === 'Weekday' && pooledOk && mins < MONDAY_MORNING_END_MIN && mondayServiceIds.has(grp.serviceId)) pushDep(mondayMorningByGroup, gKey, stopId, mins);
            if (hsKey && grp.inHeadsign && headsignOk) { pushDep(stopDepsByHeadsignGroup, hsKey, stopId, mins); noteEstimated(hsKey, stopId, mins, st.atlasEstimated === true); }
            if (shKey && grp.inShape) pushDep(stopDepsByShapeGroup, shKey, stopId, mins);
            if (shRtKey && grp.inShape) pushDep(stopDepsByShapeRoute, shRtKey, stopId, mins);
            if (shHsKey && grp.inShape) pushDep(stopDepsByShapeRoute, shHsKey, stopId, mins);
            // Drop-off-only stop times (pickup_type 1) are not departures a rider can take. #2271: a visit that is not the
            // trip's arrival at its own last stop also marks the member's list as leaving from the stop (leavesFromOf).
            const leaves = !endsTripAt(st.trip_id, st.stop_sequence, stopId, childToParent);
            const pushMember = (memberMaps: Map<string, Map<string, number[]>>, key: string) => {
              pushDep(memberMaps, key, stopId, mins);
              if (leaves) markLeaves(memberMaps.get(key)!, stopId);
            };
            if (smKey && grp.inGroup && pooledOk && boardsAt(st)) pushMember(stopDepsBySharedMember, smKey);
            if (rushKey && grp.inGroup && pooledOk && boardsAt(st)) pushMember(stopDepsByRushMember, rushKey);
            if (roKey && grp.inGroup && pooledOk && boardsAt(st)) pushMember(stopDepsByReadOnlyMember, roKey);
            // Night-service-only shift (#297) -- see stopDepsByGroupNight declaration above.
            if (night) {
              if (grp.inGroup && pooledOk) pushDep(stopDepsByGroupNight, gKey, stopId, mins + MINUTES_PER_DAY);
              if (hsKey && grp.inHeadsign && headsignOk) pushDep(stopDepsByHeadsignGroupNight, hsKey, stopId, mins + MINUTES_PER_DAY);
            }
          };
          // CIV-1071: the departure twins take each (trip, stop)'s first BOARDING visit only (boardsAt), under
          // the same list rules; a loop whose first visit only drops off still departs on the other.
          // #2271: a visit that is not the trip's arrival at its own last stop (endsTripAt) also marks the stop one the
          // twin leaves from (leavesFromOf); a true loop's first visit still leaves.
          const pushTwins = (stopId: string) => {
            const leaves = !endsTripAt(st.trip_id, st.stop_sequence, stopId, childToParent);
            const pooledOk = chainedEnd === undefined;
            const headsignOk = chainedEnd !== true;
            const ends = !(leaves && ridesOn(st.trip_id, st.stop_sequence, stopId)) && !leavesEarlier(st.trip_id, st.stop_sequence, stopId);
            const push = (twin: Map<string, number[]>) => {
              pushTwin(twin, stopId, mins);
              if (leaves) markLeaves(twin, stopId);
              if (ends) addEnding(endingsFor(twin), stopId, mins);
            };
            if (grp.inGroup && pooledOk) push(departureTwin(stopDepsByGroup, gKey));
            if (hsKey && grp.inHeadsign && headsignOk) push(departureTwin(stopDepsByHeadsignGroup, hsKey));
            if (shKey && grp.inShape) push(departureTwin(stopDepsByShapeGroup, shKey));
            if (shRtKey && grp.inShape) push(departureTwin(stopDepsByShapeRoute, shRtKey));
            if (shHsKey && grp.inShape) push(departureTwin(stopDepsByShapeRoute, shHsKey));
          };
          // Every visit marks the stop boardable, not only the first counted one: a loop
          // terminal whose first-listed visit is drop-off only still boards on the other.
          if (shKey && grp.inShape && boardsAt(st)) {
            markBoardable(shKey, st.stop_id);
            if (parentId) markBoardable(shKey, parentId);
          }
          // Only count first visit per (trip, stop) — loop routes visit the terminus
          // at both the start and end of each trip, which would otherwise interleave
          // outbound and inbound times to produce a falsely short headway (AI-121).
          let visitSet = stopFirstVisit.get(st.trip_id);
          if (!visitSet) {
            visitSet = new Set();
            stopFirstVisit.set(st.trip_id, visitSet);
            callsBySign.set(st.trip_id, stationCallsBySign(stopTimesByTripId.get(st.trip_id) ?? [], childToParent));
          }
          // CIV-7670: a station called at twice under two signs counts the call under the sign the trip ends with.
          const signedCall = parentId === undefined ? undefined : callsBySign.get(st.trip_id)!.get(parentId);
          const countsAtStation = signedCall === undefined || signedCall === String(st.stop_sequence);
          const visitKey = `${grp.dayType}:${st.stop_id}`;
          if (!visitSet.has(visitKey)) {
            visitSet.add(visitKey);
            pushAll(st.stop_id);
            // Every visit shapes the pattern; a chained trip's end is not a departure the
            // direction map counts (TTC 63 runs as two trips joined at Ossington, so dropping
            // that stop from the pattern left the two halves sharing no stop).
            if (chainedEnd === undefined) addMondayNightVisit(grp, st.trip_id, st.stop_id, mins);
            if (grp.inGroup) {
              addStretchVisit(gKey, st.trip_id, { stopId: st.stop_id, minutes: mins, seq: Number(st.stop_sequence), overnightOnly: night || undefined, counted: chainedEnd === undefined ? undefined : false, final: isTripFinalStop(st.trip_id, st.stop_sequence) || undefined, noPickup: !boardsAt(st) || undefined }, grp.headsign);
            }
          }
          // Propagate to parent station so it also gets headways (only count one visit to parent per trip). Outside the stop's own check: the
          // station's call (CIV-7670) can be the trip's second at that platform.
          const parentVisitKey = parentId ? `${grp.dayType}:${parentId}` : null;
          if (parentId && parentVisitKey && countsAtStation && !visitSet.has(parentVisitKey)) {
            visitSet.add(parentVisitKey);
            pushAll(parentId);
          }
          const boardKey = `board:${visitKey}`;
          if (boardsAt(st) && !visitSet.has(boardKey)) {
            visitSet.add(boardKey);
            pushTwins(st.stop_id);
          }
          const parentBoardKey = parentId ? `board:${grp.dayType}:${parentId}` : null;
          if (parentId && parentBoardKey && boardsAt(st) && countsAtStation && !visitSet.has(parentBoardKey)) {
            visitSet.add(parentBoardKey);
            pushTwins(parentId);
          }
        }
      }
    }
  }

  // CIV-2229 (#1772, Ryan "1"): when each trip of a route direction's day leaves its first stop, over the same trips the
  // reference stops' lists count (inGroup: the direction's representative weekday; a headsign's or shape's own day can be
  // another weekday), so the route's first time is its first boarding. Times are read as the day lists read them.
  // Frequency templates add their generated starts below.
  const tripStartsByGroup = new Map<string, number[]>();
  // #1791: the same starts for the last boarding, with a night-only service's trip before the day window read as the
  // night it ends (CIV-1812's service-day rule, as the night lists read it: CTA writes its after-midnight trips 0:xx under
  // night services, so 0:45 is that day's 12:45 AM, not the morning's).
  const lastStartsByGroup = new Map<string, number[]>();
  // CIV-4165: the same starts with their trip (a frequency template's own id), so a row keeps only the trips running its whole line.
  const tripStartEntriesByGroup = new Map<string, TripStartEntry[]>();
  const addTripStart = (grp: StopTripGroup, mins: number, tripId?: string) => {
    if (!grp.inGroup) return;
    const gKey = `${grp.shortName}::${grp.dirId}::${grp.dayType}`;
    const list = tripStartsByGroup.get(gKey);
    if (list) list.push(mins); else tripStartsByGroup.set(gKey, [mins]);
    const night = mins < SPARKLINE_START_HOUR * 60 && mins < SERVICE_DAY_CUTOFF_MIN && (serviceIdMaxMinute.get(grp.serviceId) ?? Infinity) < SERVICE_DAY_CUTOFF_MIN;
    const late = night ? mins + MINUTES_PER_DAY : mins;
    const lastList = lastStartsByGroup.get(gKey);
    if (lastList) lastList.push(late); else lastStartsByGroup.set(gKey, [late]);
    if (tripId === undefined) return;
    const entries = tripStartEntriesByGroup.get(gKey);
    if (entries) entries.push({ tripId, mins, late }); else tripStartEntriesByGroup.set(gKey, [{ tripId, mins, late }]);
  };
  for (const [tripId, groups] of tripGroupByTripId) {
    const first = frequencyTemplateTripIds.has(tripId) ? undefined : firstDepartureByTripId.get(tripId);
    if (first === undefined) continue;
    for (const grp of groups) addTripStart(grp, first, tripId);
  }
  return { frequencyTemplateTripIds, tripStartsByGroup, lastStartsByGroup, tripStartEntriesByGroup, addTripStart };
}

export type FrequencyExpansionContext = StopDepIndex & {
  gtfs: GtfsData;
  tripById: ReadonlyMap<string, NonNullable<GtfsData['trips']>[number]>;
  childToParent: ReadonlyMap<string, string>;
  sharedMemberKey: MemberKey;
  rushMemberKey: MemberKey;
  readOnlyMemberKey: MemberKey;
  /** runStopTimesPass's addTripStart: a generated start joins the same trip-start lists. */
  addTripStart: (grp: StopTripGroup, mins: number, tripId?: string) => void;
};

export function runFrequencyExpansion(ctx: FrequencyExpansionContext) {
  const {
    gtfs, tripById, childToParent, sharedMemberKey, rushMemberKey, readOnlyMemberKey, addTripStart,
    tripGroupByTripId, serviceIdMaxMinute, stopDepsByGroup, stopDepsByHeadsignGroup, stopDepsByShapeGroup, stopDepsByShapeRoute, departureTwin, markLeaves, endingsFor, markBoardable,
    stopDepsByGroupNight, mondayMorningByGroup, mondayServiceIds, addMondayNightVisit, addStretchVisit, stopDepsByHeadsignGroupNight,
    stopDepsBySharedMember, stopDepsByRushMember, stopDepsByReadOnlyMember,
    firstDepartureByTripId, lastDepartureByTripId, stopTimesByTripId, isTripFinalStop, endsTripAt,
  } = ctx;
  const ridesOn = makeRidesOn(stopTimesByTripId, childToParent);
  const pushUnique = (map: Map<string, Map<string, number[]>>, key: string, stopId: string, mins: number) => {
    let stopMap = map.get(key);
    if (!stopMap) { stopMap = new Map(); map.set(key, stopMap); }
    const arr = stopMap.get(stopId) ?? [];
    if (!arr.includes(mins)) arr.push(mins);
    stopMap.set(stopId, arr);
  };
  const pushUniqueTwin = (twin: Map<string, number[]>, stopId: string, mins: number, leaves: boolean, rides: boolean) => {
    recordGenerated(endingsFor, twin, stopId, mins, leaves && rides);
    const arr = twin.get(stopId) ?? [];
    if (!arr.includes(mins)) arr.push(mins);
    twin.set(stopId, arr);
    if (leaves) markLeaves(twin, stopId);
  };
  const addFrequencyDeparture = (grp: StopTripGroup, stopId: string, mins: number, pickupAllowed = true, leaves = pickupAllowed, rides = true) => {
    const groupKey = `${grp.shortName}::${grp.dirId}::${grp.dayType}`;
    if (grp.inGroup) pushUnique(stopDepsByGroup, groupKey, stopId, mins);
    if (grp.dayType === 'Weekday' && mins < MONDAY_MORNING_END_MIN && mondayServiceIds.has(grp.serviceId)) pushUnique(mondayMorningByGroup, groupKey, stopId, mins);
    if (grp.headsign && grp.inHeadsign) pushUnique(stopDepsByHeadsignGroup, `${grp.shortName}::${grp.dirId}::${grp.dayType}::${grp.headsign}`, stopId, mins);
    if (grp.shapeId && grp.inShape) pushUnique(stopDepsByShapeGroup, `${grp.shapeId}::${grp.dayType}`, stopId, mins);
    if (grp.shapeId && grp.inShape) pushUnique(stopDepsByShapeRoute, `${grp.shapeId}::${grp.dayType}::${grp.shortName}`, stopId, mins);
    if (grp.shapeId && grp.headsign && grp.inShape) pushUnique(stopDepsByShapeRoute, `${grp.shapeId}::${grp.dayType}::${grp.shortName}::${grp.headsign}`, stopId, mins);
    // CIV-1071: a drop-off-only frequency visit is no departure in the twins; #2271: the trip's arrival at its last stop is
    // one, but does not mark the stop one the twin leaves from.
    if (grp.inGroup && pickupAllowed) pushUniqueTwin(departureTwin(stopDepsByGroup, groupKey), stopId, mins, leaves, rides);
    if (grp.headsign && grp.inHeadsign && pickupAllowed) pushUniqueTwin(departureTwin(stopDepsByHeadsignGroup, `${grp.shortName}::${grp.dirId}::${grp.dayType}::${grp.headsign}`), stopId, mins, leaves, rides);
    if (grp.shapeId && grp.inShape && pickupAllowed) pushUniqueTwin(departureTwin(stopDepsByShapeGroup, `${grp.shapeId}::${grp.dayType}`), stopId, mins, leaves, rides);
    if (grp.shapeId && grp.inShape && pickupAllowed) pushUniqueTwin(departureTwin(stopDepsByShapeRoute, `${grp.shapeId}::${grp.dayType}::${grp.shortName}`), stopId, mins, leaves, rides);
    if (grp.shapeId && grp.headsign && grp.inShape && pickupAllowed) pushUniqueTwin(departureTwin(stopDepsByShapeRoute, `${grp.shapeId}::${grp.dayType}::${grp.shortName}::${grp.headsign}`), stopId, mins, leaves, rides);
    if (grp.shapeId && grp.inShape && pickupAllowed) markBoardable(`${grp.shapeId}::${grp.dayType}`, stopId);
    const pushMember = (memberMaps: Map<string, Map<string, number[]>>, key: string) => {
      pushUnique(memberMaps, key, stopId, mins);
      if (leaves) markLeaves(memberMaps.get(key)!, stopId);
    };
    const smKey = sharedMemberKey(grp);
    if (smKey && grp.inGroup && pickupAllowed) pushMember(stopDepsBySharedMember, smKey);
    const rushKey = rushMemberKey(grp);
    if (rushKey && grp.inGroup && pickupAllowed) pushMember(stopDepsByRushMember, rushKey);
    const roKey = readOnlyMemberKey(grp);
    if (roKey && grp.inGroup && pickupAllowed) pushMember(stopDepsByReadOnlyMember, roKey);
    if (mins < SERVICE_DAY_CUTOFF_MIN && (serviceIdMaxMinute.get(grp.serviceId) ?? Infinity) < SERVICE_DAY_CUTOFF_MIN) {
      const shifted = mins + MINUTES_PER_DAY;
      if (grp.inGroup) pushUnique(stopDepsByGroupNight, groupKey, stopId, shifted);
      if (grp.headsign && grp.inHeadsign) pushUnique(stopDepsByHeadsignGroupNight, `${grp.shortName}::${grp.dirId}::${grp.dayType}::${grp.headsign}`, stopId, shifted);
    }
  };
  // Group rows by trip (file order) so overlapping windows on one trip can be
  // deduplicated, then group templates by route/service/direction/stop pattern
  // so windows that repeat the feed's own timetable are skipped (#711).
  const frequencyRowsByTripId = new Map<string, FrequencyWindow[]>();
  for (const frequency of gtfs.frequencies ?? []) {
    // Same row validity as route level (transit-phase1), so both agree on
    // each trip's row count for the single-row rule (#706).
    const window = parseFrequencyWindow(frequency);
    if (!window) continue;
    const rows = frequencyRowsByTripId.get(frequency.trip_id) ?? [];
    rows.push(window);
    frequencyRowsByTripId.set(frequency.trip_id, rows);
  }
  // Templates and timetable trips are matched on route, service, direction and
  // the exact stop pattern, so short turns and other variants never vouch for
  // a template they do not repeat.
  const stopPatternByTripId = (tripId: string) =>
    (stopTimesByTripId.get(tripId) ?? [])
      .slice()
      .sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence))
      .map(st => st.stop_id)
      .join('>');
  const scheduleKey = (trip: { trip_id: string; route_id: string; service_id: string; direction_id?: string | number | null }) =>
    `${trip.route_id}::${trip.service_id}::${String(trip.direction_id ?? '')}::${stopPatternByTripId(trip.trip_id)}`;
  type FrequencyTemplate = { tripId: string; first: number; tripSpan: number | undefined; windows: FrequencyWindow[]; offsets: number[]; departures: number };
  const templatesByKey = new Map<string, FrequencyTemplate[]>();
  for (const [tripId, windows] of frequencyRowsByTripId) {
    const first = firstDepartureByTripId.get(tripId);
    const trip = tripById.get(tripId);
    if (first === undefined || !trip) continue;
    const last = lastDepartureByTripId.get(tripId);
    const tripSpan = last === undefined ? undefined : last - first;
    const offsets = expandTripFrequencyOffsets(first, windows, tripSpan);
    const key = scheduleKey(trip);
    const list = templatesByKey.get(key) ?? [];
    list.push({ tripId, first, tripSpan, windows, offsets, departures: offsets.length });
    templatesByKey.set(key, list);
  }
  const scheduledStartsByKey = new Map<string, number[]>();
  if (templatesByKey.size > 0) {
    const templateRoutes = new Set([...frequencyRowsByTripId.keys()].map(tripId => tripById.get(tripId)?.route_id));
    for (const trip of gtfs.trips ?? []) {
      if (frequencyRowsByTripId.has(trip.trip_id) || !templateRoutes.has(trip.route_id)) continue;
      const key = scheduleKey(trip);
      if (!templatesByKey.has(key)) continue;
      const first = firstDepartureByTripId.get(trip.trip_id);
      if (first === undefined) continue;
      const starts = scheduledStartsByKey.get(key) ?? [];
      starts.push(first);
      scheduledStartsByKey.set(key, starts);
    }
  }
  for (const [key, templates] of templatesByKey) {
    // A single-trip row (#702) is a trip, not a template, so it never repeats
    // the timetable: cue-bus TL-2's 05:50-06:21 row holds the 06:00 timetable
    // start but is its own 05:50 departure. Its literal stop_times no longer
    // stand in for it (#721), so dropping it would lose a real trip.
    const repeated = windowsRepeatedByTimetable(
      templates.map(template => ({ ...template, windows: template.windows.filter(window => !isSingleTripWindow(window, template.tripSpan, template.windows.length)) })),
      scheduledStartsByKey.get(key) ?? [],
    );
    const distinctOffsets = dropCoincidentTemplateDepartures(templates);
    for (const [index, { tripId, first, windows }] of templates.entries()) {
      const allOffsets = distinctOffsets[index];
      const tripStops = stopTimesByTripId.get(tripId);
      const groups = tripGroupByTripId.get(tripId);
      const droppedWindows = windows.filter(window => repeated.has(window));
      // Departures inside a window the timetable already lists are counted by
      // the stop_times pass; every other window keeps its generated service.
      const offsets = droppedWindows.length === 0
        ? allOffsets
        : allOffsets.filter(offset => !droppedWindows.some(window => first + offset >= window.start && first + offset < window.end));
      if (!tripStops || !groups || offsets.length === 0) continue;
      // Every visit marks the stop boardable, not only the first counted one, as the stop_times pass does
      // (CIV-224): a loop terminal whose first-listed visit is drop-off only still boards on the other.
      for (const st of tripStops) {
        if (!boardsAt(st)) continue;
        const parentId = childToParent.get(st.stop_id);
        for (const grp of groups) {
          if (!grp.shapeId || !grp.inShape) continue;
          markBoardable(`${grp.shapeId}::${grp.dayType}`, st.stop_id);
          if (parentId) markBoardable(`${grp.shapeId}::${grp.dayType}`, parentId);
        }
      }
      const visits = firstVisitStopTimes(tripStops);
      const stretched = isStretchedBlockTrip(tripStops, windows);
      for (const offset of offsets) {
        // Count each station once per trip as well: a trip that serves two
        // platforms of one parent station adds one departure to the station.
        const seenParents = new Set<string>();
        for (const st of visits) {
          const literal = t2m(st.departure_time || st.arrival_time);
          if (literal === null) continue;
          // A stretched block's literal times are not run-time offsets: every
          // timed stop gets the generated start itself (run time unknown).
          const base = stretched ? first : literal;
          const mins = base + offset;
          const parentId = childToParent.get(st.stop_id);
          const countParent = parentId !== undefined && !seenParents.has(parentId);
          if (parentId) seenParents.add(parentId);
          for (const grp of groups) {
            const pickupAllowed = boardsAt(st);
            addFrequencyDeparture(grp, st.stop_id, mins, pickupAllowed, pickupAllowed && !endsTripAt(tripId, st.stop_sequence, st.stop_id, childToParent), ridesOn(tripId, st.stop_sequence, st.stop_id));
            if (st === visits[0]) addTripStart(grp, mins, tripId);
            addMondayNightVisit(grp, `${tripId}@${offset}`, st.stop_id, mins);
            if (grp.inGroup) {
              const night = mins < SERVICE_DAY_CUTOFF_MIN && (serviceIdMaxMinute.get(grp.serviceId) ?? Infinity) < SERVICE_DAY_CUTOFF_MIN;
              addStretchVisit(`${grp.shortName}::${grp.dirId}::${grp.dayType}`, `${tripId}@${offset}`, { stopId: st.stop_id, minutes: mins, seq: Number(st.stop_sequence), overnightOnly: night || undefined, final: isTripFinalStop(tripId, st.stop_sequence) || undefined, noPickup: !pickupAllowed || undefined }, grp.headsign);
            }
            if (countParent) addFrequencyDeparture(grp, parentId!, mins, pickupAllowed, pickupAllowed && !endsTripAt(tripId, st.stop_sequence, parentId!, childToParent), ridesOn(tripId, st.stop_sequence, parentId!));
            else if (parentId && pickupAllowed && grp.shapeId && grp.inShape) markBoardable(`${grp.shapeId}::${grp.dayType}`, parentId);
          }
        }
      }
    }
  }
  return { frequencyRowsByTripId };
}
