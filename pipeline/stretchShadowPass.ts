/**
 * The stretch-selector shadow pass of processGtfs (CIV-4122, split out of process-core.ts, CIV-4106): reads each
 * direction's stretches, stamps them on the rows, applies the branch-read and rider-wait steps and the night/frequent
 * flags, then annotates shared stretches. Moved verbatim; the pass takes what it reads from the caller's scope through
 * one context object.
 */
import { dropBareEndTimes, dropMarksBeforeLaterPass, laterPasses } from './bareEndTimes.js';
import type { GtfsData } from '../types/gtfs.js';
import { DEFAULT_CRITERIA } from './defaults.js';
import { TIER_MAXES } from '../shared/rules/frequency.js';
import { type PeriodKey, type HeadwayByPeriod, type HeadwayByPeriodSustained } from '../shared/config.js';
import { type DayType } from '../types/gtfs.js';
import { headwayToTierOn, TIER_RANK } from './headway-utils.js';
import type { GeoJsonFeature } from './geojson-types.js';
import { annotateSharedStretches } from './sharedStretch.js';
import type { SharedStretchPattern } from './sharedStretch.js';
import { OVERSTATED_HEADLINE_MARGIN } from './routeGrading.js';
import { applyBranchReadCorrections, correctionsFor } from './branchReadCorrections.js';
import { endTailKeys } from './endTailRows.js';
import { stretchWithNoRow } from './stretchWithNoRow.js';
import { readsOwnLateStart } from './lateStartStops.js';
import { withQuietTails } from './quietTails.js';
import { mainStretchRuleFor } from './mainStretchByVisits.js';
import { endSectionKeys, endSectionTrips } from './endSectionRows.js';
import { type NightHandover, type NextMorning, type DirectionStretches, type TripVisit } from './tripSets.js';
import { rollupDirection } from './tripSetRollups.js';
import { clearRouteStretchFigures, stampStretchShadow } from './tripSetShadow.js';
import { nightOnlyTrips } from './stretchNight.js';
import { stampNightPart } from './nightPartStops.js';
import { rowOwnStop } from '../shared/measuringStop.js';
import { branchReadingsFromEnv, headlineFromTrunkFromEnv, pieceSpacingTreatment } from './pieces.js';
import { noOwnServicePeriods } from './noOwnService.js';
import { gatedRiderWait, ownEdgesAtStop } from './stretchPeriods.js';
import { annotateEstimatedEdges, type EstimatedDeps } from './estimatedEdges.js';
import { boardingsByStop, stampOffPace, wordedRow } from './stopOwnPace.js';
import { departuresInWindow } from './headway/windows.js';
import { PERIOD_MINUTES } from '../shared/rules/periods.js';
import type { PieceReadings } from '../shared/pieceReadings.js';
import { stopPeriodEdges, substituteMeasuringEdges } from './stopDeparturesToward.js';
import { ownDeparturesInPeriod } from '../shared/ownDepartures.js';
import { directionStretches } from './stretchDirections.js';
import { originRowWithoutNight } from './convergingOrigins.js';
import type { ProcessOptions } from './process-core.js';
import type { StopDepIndex } from './stopDepartureIndex.js';

/** What the pass reads from processGtfs's scope (read-only except headlineBeforeRiderWait, which it fills, and the rows). */
export interface StretchShadowContext {
  gtfs: GtfsData;
  options: ProcessOptions | undefined;
  features: GeoJsonFeature[];
  featureStopHeadwaySlots: Map<GeoJsonFeature, { shortName: string; dirId: string; day: string }>;
  stretchVisitsByGroup: Map<string, Map<string, Array<TripVisit & { seq: number }>>>;
  stopsById: Map<string, { lat: number; lon: number }>;
  stretchTripHeadsign: ReadonlyMap<string, ReadonlyMap<string, string | null>>;
  stopDepsByGroup: Map<string, Map<string, number[]>>;
  stopDepsByHeadsignGroup: Map<string, Map<string, number[]>>;
  stopDepsBySharedMember: Map<string, Map<string, number[]>>;
  /** CIV-6221: the minutes at each stop and group that are times Atlas worked out (estimatedEdges.ts); empty for a feed with none. */
  estimatedDeps: EstimatedDeps;
  directionMidday899: (key: string) => { wait: number | null; hasReading: boolean };
  nightHandoverAt: (day: string, stopId: string, route: string) => NightHandover | undefined;
  nextDaysAt: (route: string, dirId: string | number, day: string, stopId: string) => NextMorning[];
  /** CIV-4514: the morning after a day at a stop, as the rows read it (nightReaders). */
  nextMorningAt: (route: string, dirId: string | number, day: string, stopId: string, own: readonly number[], headsign?: string | null) => readonly number[];
  featureMetricHeadsign: (feature: GeoJsonFeature) => string | null;
  /** The headsign-key trip indexes, built on first use by processGtfs's buildBranchIndex. */
  branchIndex: () => { tripsByHsKey: Map<string, string[]>; weekdayTripsByHsKey: Map<string, Array<[string, string]>> };
  firstDepartureByTripId: Map<string, number>;
  lastDepartureByTripId: Map<string, number>;
  frequencyTemplateTripIds: Set<string>;
  rowOwnLists: Map<GeoJsonFeature, string>;
  withheldOvernightFeatures: Set<GeoJsonFeature>;
  partialWeekdayFeatures: Set<GeoJsonFeature>;
  rowNightStops: Map<GeoJsonFeature, string[]>;
  rowRunsAtNight: Map<GeoJsonFeature, boolean>;
  rowShapeStops: Map<GeoJsonFeature, ReadonlyArray<{ stopId: string; t: number }>>;
  /** CIV-7356: the mornings nextDaysAt reads, as group keys, and Monday's own night trips. */
  nextDayGroups: (route: string, dirId: string | number, day: string) => Array<{ key: string; monday: boolean } | null>;
  mondayNightVisitsByGroup: ReadonlyMap<string, Map<string, Array<{ stopId: string; minutes: number }>>>;
  headlineBeforeRiderWait: Map<GeoJsonFeature, number>;
  sharedPatternKey: (routeId: string, headsign: string | null, shapeId: string | null | undefined) => string | null;
  featureShapeId: Map<GeoJsonFeature, string>;
  sharedPatternsOf: (poolKey: string) => SharedStretchPattern[];
  childToParent: Map<string, string>;
  stopTimesByTripId: StopDepIndex['stopTimesByTripId'];
  /** CIV-3943: a row's own stops before its absorbed patterns' stops joined its stop values; the stretch stamp reads these. */
  ownCoverageStopsOf: Map<GeoJsonFeature, string[]>;
}

/** CIV-4428: refStopOverrides whose route and direction no longer appear in the feed, or whose stop is gone. */
export function staleRefStopOverrides<O extends { routeShortName: string; directionId: number; stopId: string }>(
  overrides: readonly O[] | undefined, groupKeys: Iterable<string>, stopsById: ReadonlyMap<string, unknown>,
): O[] {
  if (!overrides?.length) return [];
  const routeDirs = new Set([...groupKeys].map(k => k.split('::').slice(0, 2).join('::')));
  return overrides.filter(o => !routeDirs.has(`${o.routeShortName}::${o.directionId}`) || !stopsById.has(o.stopId));
}

export function runStretchShadowPass(ctx: StretchShadowContext): void {
  const {
    gtfs, options, features, featureStopHeadwaySlots, stretchVisitsByGroup, stretchTripHeadsign, stopsById, stopDepsByGroup, stopDepsByHeadsignGroup,
    stopDepsBySharedMember, directionMidday899, nightHandoverAt, nextDaysAt, nextMorningAt, featureMetricHeadsign, branchIndex,
    firstDepartureByTripId, lastDepartureByTripId, frequencyTemplateTripIds, rowOwnLists, withheldOvernightFeatures,
    partialWeekdayFeatures, rowNightStops, rowRunsAtNight, rowShapeStops, nextDayGroups, mondayNightVisitsByGroup, headlineBeforeRiderWait, sharedPatternKey, featureShapeId,
    sharedPatternsOf, childToParent, stopTimesByTripId, ownCoverageStopsOf, estimatedDeps,
  } = ctx;
  // Frequency focus step 3, shadow only: the stretch selector's values beside today's, for the
  // report. Nothing reads them, and tiles leave them out. Routes with no direction_id in the feed
  // get no stretch data, as the midday cap does, unless their directions were read from stop order
  // (CIV-1500: those are not marked synthesized).
  {
    const synthesizedGroups = new Set<string>();
    for (const [feature, { shortName }] of featureStopHeadwaySlots) {
      if (gtfs.synthesizedDirectionRouteIds?.has(feature.properties.routeId as string)) synthesizedGroups.add(shortName);
    }
    const stretchesByKey = new Map<string, DirectionStretches>();
    // CIV-1959 B1: ATLAS_HEADLINE_FROM_TRUNK=1, off by default (pipeline/pieces.ts).
    const headlineFromTrunk = headlineFromTrunkFromEnv();
    const branchReadRollups = new Map<string, ReturnType<typeof rollupDirection>>();
    // CIV-4428: an override keyed by a route id ("id:2976") silently stops matching when a feed renumbers its routes.
    const staleOverrides = staleRefStopOverrides(options?.refStopOverrides, stretchVisitsByGroup.keys(), stopsById);
    if (staleOverrides.length) console.warn(`Reference stop overrides (${options?.slug}): ${staleOverrides.length} no longer match the feed, left unused: ${staleOverrides.map(o => `${o.routeShortName} dir ${o.directionId} at ${o.stopId}`).join(', ')}`);
    for (const [gKey, trips] of stretchVisitsByGroup) {
      const day = gKey.slice(gKey.lastIndexOf('::') + 2);
      const groupRoute = gKey.slice(0, gKey.indexOf('::'));
      const groupDir = gKey.split('::')[1];
      if (synthesizedGroups.has(gKey.slice(0, gKey.indexOf('::')))) continue;
      const directionTrips = [...trips].map(([tripId, visits]) => ({
        tripId,
        visits: [...visits].sort((a, b) => a.seq - b.seq).map(({ stopId, minutes, overnightOnly, counted, final }) => ({ stopId, minutes, overnightOnly, counted, final })),
      }));
      const coord = (stopId: string): [number, number] | undefined => {
        const stop = stopsById.get(stopId);
        return stop ? [stop.lat, stop.lon] : undefined;
      };
      // #1292: a configured reference stop (NYC J: the AM skip-stop pattern runs past Chauncey St).
      const [ovRoute, ovDir] = gKey.split('::');
      const mainRefStop = options?.refStopOverrides?.find(o => o.routeShortName === ovRoute && String(o.directionId) === ovDir)?.stopId;
      // CIV-3812: a named route-direction's main stretch is its regular pattern with the most stop visits.
      const mainBy = mainStretchRuleFor(options?.mainStretchByVisits, ovRoute, ovDir);
      let stretches = directionStretches(gKey, directionTrips, coord, directionTrips, mainBy, mainRefStop);
      // The night version (Ryan, 2026-10-15): the same direction from its 2-5am trips only.
      const nightTrips = nightOnlyTrips(directionTrips);
      if (nightTrips.length > 0) stretches.night = directionStretches(gKey, nightTrips, coord, directionTrips, 'mostVisits');
      stretches = withQuietTails(stretches, groupRoute, options?.quietTails);
      stretches.midday899 = directionMidday899(gKey);
      if (headlineFromTrunk) stretches.headlineFromTrunk = true;
      // CIV-1332: whether other service picks riders up soon after a night-only route's last bus, at each stretch's stop.
      stretches.handoverAt = stopId => nightHandoverAt(day, stopId, groupRoute);
      stretches.nextDaysAt = stopId => nextDaysAt(groupRoute, groupDir, day, stopId);
      for (const st of [stretches.main, ...stretches.tails, stretches.night?.main, ...(stretches.night?.tails ?? [])]) {
        if (st) {
          (st as { handover?: NightHandover }).handover = nightHandoverAt(day, st.refStop, groupRoute);
          (st as { nextDays?: NextMorning[] }).nextDays = nextDaysAt(groupRoute, groupDir, day, st.refStop);
        }
      }
      stretchesByKey.set(gKey, stretches);
      // #1514: for a named route-direction-day only, the same direction read with branch pooling; only the named
      // periods' filter values are taken from it, after the stamp below.
      if (correctionsFor(options?.branchReadCorrections, gKey).length > 0) {
        const pooled = directionStretches(gKey, directionTrips, coord, directionTrips, 'shared', mainRefStop, true);
        pooled.midday899 = stretches.midday899;
        pooled.headlineFromTrunk = stretches.headlineFromTrunk;
        pooled.handoverAt = stretches.handoverAt;
        pooled.nextDaysAt = stretches.nextDaysAt;
        branchReadRollups.set(gKey, rollupDirection(pooled));
      }
    }
    options?.onStretches?.({ stretches: stretchesByKey, stopDepsByGroup });
    const onlySomePaths = stampStretchShadow(features, stretchesByKey, feature => {
      const slot = featureStopHeadwaySlots.get(feature as GeoJsonFeature);
      return slot ? { group: slot.shortName, dirId: slot.dirId, day: slot.day } : null;
    }, feature => ownCoverageStopsOf.get(feature as GeoJsonFeature) ?? Object.keys((feature.properties.stopPeriodCoverageHeadways as Record<string, unknown> | undefined) ?? {}), feature => {
      // CIV-995 (b): the row's own trips, its headsign group's trip ids (the key the pool lift reads, tripsByHsKey).
      const slot = featureStopHeadwaySlots.get(feature as GeoJsonFeature);
      const headsign = featureMetricHeadsign(feature as GeoJsonFeature);
      if (!slot || !headsign) return null;
      const { tripsByHsKey, weekdayTripsByHsKey } = branchIndex();
      const key = `${slot.shortName}::${slot.dirId}::${slot.day}::${headsign}`;
      // A weekday row's trips are its headsign's trips on every weekday, not only the representative one, so a trip that runs
      // on another weekday and misses the stop still keeps the row on its own trips.
      const own = tripsByHsKey.get(key);
      const ids = own && slot.day === 'Weekday' ? [...new Set([...own, ...(weekdayTripsByHsKey.get(key) ?? []).map(([tid]) => tid)])] : own;
      const span = (id: string): [number, number] | undefined => {
        const a = firstDepartureByTripId.get(id), b = lastDepartureByTripId.get(id);
        return a == null || b == null ? undefined : [a, b];
      };
      return ids ? { ids, span, frequencyTrip: id => frequencyTemplateTripIds.has(id) } : null;
    }, stopId => (gtfs.stops ?? []).find(s => s.stop_id === stopId)?.stop_name, process.env.ATLAS_PIECE_NAMING_LOG === '1'
      ? info => console.log('PIECENAME\t' + JSON.stringify({ agency: options?.slug, ...info }))
      : undefined, endTailKeys(options?.endTailRows), endSectionKeys(options?.endSectionRows), endSectionTrips(options?.endSectionRows), nextMorningAt, stretchWithNoRow(options?.slug));
    // CIV-3745 (#2078): a main or tail row's own late start or early end read at its measuring stop (shared/measuringStop.ts),
    // by the same rule as rowPeriodEdge (which reads the row's last stop), for the stop card and the MCP's stop_frequency. KCM 7
    // toward Downtown, weekday PM peak: 9 of its 32 buses end before the last stop, which read "every 11 min until 5:51 PM, then
    // every 19 min" while every 8 pass the measuring stop. An empty object means read, no edge (older data has no field).
    if (branchReadingsFromEnv()) {
      for (const feature of features) {
        const p = feature.properties as Record<string, unknown>;
        delete p.rowMeasuringStopEdge;
        delete p.rowSubstituteEdge;
        delete p.stopPeriodEdges;
        if (p.stretchRole !== 'main' && p.stretchRole !== 'tail') continue;
        const refStop = rowOwnStop(p as Parameters<typeof rowOwnStop>[0]);
        const slot = featureStopHeadwaySlots.get(feature as GeoJsonFeature);
        const headsign = featureMetricHeadsign(feature as GeoJsonFeature);
        if (!refStop || !slot || !headsign) continue;
        const ownByStop = stopDepsByHeadsignGroup.get(`${slot.shortName}::${slot.dirId}::${slot.day}::${headsign}`);
        const own = ownByStop?.get(refStop);
        if (!ownByStop || !own || own.length === 0) continue;
        const measuringEdges = ownEdgesAtStop(own);
        p.rowMeasuringStopEdge = measuringEdges;
        // CIV-4437 (#2272): the same own departures at the row's other stops, where the stop card's words there would differ.
        const rowTripsIn = (pk: PeriodKey) => ownDeparturesInPeriod((p.departuresByHour as Record<string, number> | undefined) ?? {}, pk);
        const edges = stopPeriodEdges(ownByStop, refStop, measuringEdges, Object.keys((p.stopHeadways as Record<string, unknown> | undefined) ?? {}), p.splitPathStop != null, stopId => onlySomePaths.get(feature)?.(stopId) === true || readsOwnLateStart(options?.slug, slot.shortName, slot.dirId, slot.day, stopId), p.stretchRole === 'tail' ? rowTripsIn : undefined);
        if (edges && Object.values(edges).some(e => e.same)) {
          const trips = branchIndex().tripsByHsKey.get(`${slot.shortName}::${slot.dirId}::${slot.day}::${headsign}`) ?? [];
          dropMarksBeforeLaterPass(edges, measuringEdges, laterPasses(trips.map(id => stopTimesByTripId.get(id)), childToParent));
        }
        const kept = edges && dropBareEndTimes(edges, options?.bareEndTimes, String(p.routeShortName || p.routeId), slot.day);
        if (kept) p.stopPeriodEdges = kept;
        // CIV-5405: periods with no trips at the measuring stop read their from / until at the stop with most of the row's trips (words only).
        const substitute = substituteMeasuringEdges(ownByStop, refStop, (p.stopOrder as string[] | undefined) ?? [], rowTripsIn);
        if (Object.keys(substitute).length > 0) p.rowSubstituteEdge = substitute;
      }
      // CIV-7588: the stops where a change of pace those words name is not what the line's own buses do.
      const platforms = new Map<string, string[]>();
      for (const [child, parent] of childToParent) (platforms.get(parent) ?? platforms.set(parent, [parent]).get(parent)!).push(child);
      const platformsOf = (stopId: string) => platforms.get(childToParent.get(stopId) ?? stopId) ?? [stopId];
      const groupOf = (feature: GeoJsonFeature) => {
        const slot = featureStopHeadwaySlots.get(feature);
        return slot && feature.properties.stopId == null ? `${slot.shortName}::${slot.dirId}::${slot.day}` : null;
      };
      const piecesByGroup = new Map<string, Array<PieceReadings | undefined>>();
      const asWorded = new Map<GeoJsonFeature, Record<string, unknown>>();
      for (const feature of features) {
        const group = groupOf(feature);
        if (!group) continue;
        const row = wordedRow(feature.properties);
        asWorded.set(feature, row);
        (piecesByGroup.get(group) ?? piecesByGroup.set(group, []).get(group)!).push(row.pieceReadings as PieceReadings | undefined);
      }
      const boardings = new Map<string, ReturnType<typeof boardingsByStop>>();
      const lineSigns = new Map<string, Set<string>>();
      for (const feature of features) {
        const group = groupOf(feature), key = `${group}|${featureMetricHeadsign(feature)}`;
        if (group) (lineSigns.get(key) ?? lineSigns.set(key, new Set()).get(key)!).add((feature.properties.headsign as string | null) ?? '');
      }
      for (const feature of features) {
        const group = groupOf(feature), headsign = featureMetricHeadsign(feature);
        if (!group || !headsign) continue;
        const buses = boardings.get(group) ?? boardings.set(group, boardingsByStop(stretchVisitsByGroup.get(group), stretchTripHeadsign.get(group), id => childToParent.get(id) ?? id)).get(group)!;
        const row = asWorded.get(feature)!;
        stampOffPace(row, piecesByGroup.get(group) ?? [], buses.own.get(headsign), buses.all, platformsOf, (refStop, pk, value) => {
          const { start, end } = PERIOD_MINUTES[pk];
          const pooled = departuresInWindow(stopDepsByGroup.get(group)?.get(refStop) ?? [], start, end, false);
          return pooled.length > 0 ? pieceSpacingTreatment(pooled, start, end, value) : null;
        }, { own: buses.own, linesOf: sign => [...(lineSigns.get(`${group}|${sign}`) ?? [sign])] });
        if (row.stopPeriodEdges) feature.properties.stopPeriodEdges = row.stopPeriodEdges;
      }
    }
    // CIV-6221: which clock times in those edges and in the stop edges are ones Atlas worked out (a feed that times only some stops).
    annotateEstimatedEdges(features, estimatedDeps, feature => {
      const slot = featureStopHeadwaySlots.get(feature as GeoJsonFeature);
      if (!slot) return null;
      const group = `${slot.shortName}::${slot.dirId}::${slot.day}`;
      const headsign = featureMetricHeadsign(feature as GeoJsonFeature);
      return { group, headsignGroup: headsign ? `${group}::${headsign}` : null };
    });
    // #1514: the named route-periods take the branch-read value, only ever longer (applyBranchReadCorrections' guard).
    for (const change of applyBranchReadCorrections(features, options?.branchReadCorrections, feature => {
      const slot = featureStopHeadwaySlots.get(feature as GeoJsonFeature);
      return slot ? { group: slot.shortName, dirId: slot.dirId, day: slot.day } : null;
    }, (key, period) => branchReadRollups.get(key)?.period[period]?.filterValue)) {
      console.log('BRANCHREAD\t' + JSON.stringify({ agency: options?.slug, ...change }));
    }
    // CIV-1161 step 1 with the CIV-1204 gate (Ryan, 2026-10-31): a headline that riders wait 10+ minutes longer than, at
    // the main stretch's reference stop (#1255), reads their wait instead (riderWait, never faster), and its tier can only
    // get worse, where the direction runs through the window that wait reads there (gatedRiderWait). Where it does not, the
    // headline and tier stay, and the row says the headline window has no regular cadence (headlineNoRegular), the
    // route card's verdict, so no fallback prints the headline as "every N". The filter values are untouched.
    {
      const rollups = new Map<string, ReturnType<typeof rollupDirection>>();
      for (const feature of features) {
        const slot = featureStopHeadwaySlots.get(feature as GeoJsonFeature);
        const p = feature.properties;
        const headline = p.headway as number | null | undefined;
        if (!slot || p.stopId != null || headline == null || p.tier === 'span') continue;
        const key = `${slot.shortName}::${slot.dirId}::${slot.day}`;
        const stretches = stretchesByKey.get(key);
        if (!stretches?.main || !stretches.timesAtStop) continue;
        if (!rollups.has(key)) rollups.set(key, rollupDirection(stretches));
        const rollup = rollups.get(key);
        if (!rollup) continue;
        const dropOff = new Set((p.dropOffOnlyStops as string[] | undefined) ?? []);
        // #1255 (Ryan's one-calculation rule): the wait is read at the main stretch's reference stop, the stop and
        // departures the filter and the card read (main.refStop, main.times), not as a median over every stop of the
        // main stretch: where the one regular pattern is a minor one (Pace 542: 6 of 28 trips; MATA 30 Saturday: 3 of 6),
        // most of those stops see only its few trips and read the all-day fallback (337, 240).
        const main = stretches.main;
        const board = gatedRiderWait([main.refStop], () => main.times, dropOff,
          { middayRuns: rollup.midday.runs, limited: rollup.limitedOnly, gradingWindow: (DEFAULT_CRITERIA.dayTypes[slot.day as DayType] ?? DEFAULT_CRITERIA.dayTypes.Weekday!).timeWindow });
        if (!board || board.wait < headline + OVERSTATED_HEADLINE_MARGIN) continue;
        const tierBefore = p.tier as string | undefined;
        if (board.passes) {
          const byWait = headwayToTierOn(board.wait, TIER_MAXES);
          headlineBeforeRiderWait.set(feature as GeoJsonFeature, headline);
          p.headway = board.wait;
          if ((TIER_RANK[byWait] ?? -1) > (TIER_RANK[tierBefore ?? ''] ?? -1)) p.tier = byWait;
        } else {
          p.headlineNoRegular = true;
        }
        console.log('CIV1204\t' + JSON.stringify({
          agency: options?.slug, route: slot.shortName, dir: slot.dirId, day: slot.day, headsign: p.headsign ?? null,
          routeType: p.routeType ?? null, headline, tier: tierBefore ?? null, wait: board.wait, boardStops: board.stops,
          allDayStops: board.allDayStops, passes: board.passes, headlineAfter: p.headway, tierAfter: p.tier ?? null,
        }));
      }
    }
    // #961: a row whose own overnight value #897 withheld carries no direction overnight value
    // either, so the card's fallback cannot print the window's wait as "every N". The stretch
    // check in tripSets reads the reference stop, where the window can look different from the
    // row's own (MBTA 23 Sunday to Ashmont: 86 trips through stop 412, own value withheld, the
    // direction value 196).
    // #2103 (CIV-3800 B): two directions of one route-day that read the very same list are reading the stop's list, not each their own
    // (Yakima 2: both directions carry the same 12 midday arrivals); neither has arrivals of its own, so neither keeps the field.
    const rowsBySignature = new Map<string, GeoJsonFeature[]>();
    for (const [feature, signature] of rowOwnLists) (rowsBySignature.get(signature) ?? rowsBySignature.set(signature, []).get(signature)!).push(feature);
    for (const sharing of rowsBySignature.values()) {
      if (new Set(sharing.map(f => f.properties.directionId)).size > 1) for (const feature of sharing) delete feature.properties.rowOwnArrivalsByPeriod;
    }
    for (const feature of withheldOvernightFeatures) {
      const byDirection = feature.properties.directionFilterHeadwayByPeriod as Partial<Record<PeriodKey, number | null>> | undefined;
      if (byDirection && byDirection.overnight != null) byDirection.overnight = null;
    }
    // CIV-1074: every period a row does not run itself (under three own departures), whatever supplies
    // its number (a borrowed stop list, a sparse window, the stretch a variant row reads). Display only.
    for (const feature of features) {
      const p = feature.properties as Parameters<typeof noOwnServicePeriods>[0] & { stopId?: unknown };
      if (p.stopId != null || !(feature.properties as { routeId?: unknown }).routeId) continue;
      const periods = noOwnServicePeriods(p);
      if (periods.length > 0) (feature.properties as Record<string, unknown>).noOwnServiceByPeriod = periods;
      else delete (feature.properties as Record<string, unknown>).noOwnServiceByPeriod;
    }
    // A partial-weekday route-day (#710) keeps today's filter: its stretch reads one weekday, while
    // its service runs on others and continues on the next day's service after midnight.
    const partialRouteDays = new Set([...partialWeekdayFeatures].map(f => {
      const slot = featureStopHeadwaySlots.get(f);
      return slot ? `${slot.shortName}::${slot.day}` : null;
    }).filter((k): k is string => k != null));
    for (const feature of features) {
      const slot = featureStopHeadwaySlots.get(feature);
      if (!slot || !partialRouteDays.has(`${slot.shortName}::${slot.day}`)) continue;
      // CIV-3748 (shadow, no reader): this route-day has no stretch figure because it runs on some weekdays only.
      feature.properties.routeNoFigureReason = 'partialWeekday';
      clearRouteStretchFigures(feature.properties);
      delete feature.properties.routeChartWindowHeadway;
      delete feature.properties.routeChartWindowTrunkHeadway;
      delete feature.properties.routeChartWindowEdgeWaitFail;
    }
    // D8: a period the route only covers part of (the feature's own first departure after the period's
    // midpoint, or its last before it) is not steady, so the card stops reading an "every N" there.
    // Only for route-days whose filter reads the stretch rollups (they apply the same midpoint test
    // and ignore this flag); a partial-weekday route-day keeps today's flag, which its filter reads.
    for (const feature of features) {
      const p = feature.properties;
      if (p.routeFilterHeadwayByPeriod === undefined) continue;
      const steady = p.headwayByPeriodSustained as HeadwayByPeriodSustained | undefined;
      const mid = p.headwayByPeriodSustainedMid as HeadwayByPeriodSustained | undefined;
      if (!steady || !mid) continue;
      for (const pk of Object.keys(steady) as PeriodKey[]) {
        if (steady[pk] === true && mid[pk] === false) steady[pk] = false;
      }
    }
    // Step 6: "limited service" (the hide-limited toggle, routeHasLimitedDirection) reads the
    // stretches, as the all-day value does: a route has a limited direction only when a direction's
    // main stretch does not run at midday. Phase 2's per-pattern class marked TTC 134 limited (a
    // part-day variant), which hid it at midday while it runs every 15.
    for (const feature of features) {
      const p = feature.properties;
      if (p.routeFilterHeadwayByPeriod === undefined) continue;
      if (p.stretchRouteLimited === true) p.routeHasLimitedDirection = true;
      else delete p.routeHasLimitedDirection;
    }
    // Step 6: Frequent Service reads the stretches: the route qualifies when every direction's main
    // stretch and each tail running 7-19 do; its rows with midday service are lit.
    for (const feature of features) {
      const p = feature.properties;
      if (p.routeFilterHeadwayByPeriod === undefined) continue;
      const runsMidday = (p.periodCoverageHeadway as HeadwayByPeriod | undefined)?.midday != null;
      p.frequentService = p.day === 'Weekday' && p.stretchFrequentService === true && runsMidday;
      const research = p.stretchResearchFrequentService as { daytime15: boolean; daytime30: boolean; extended15: boolean; extended30: boolean } | undefined;
      if (research) p.researchFrequentService = runsMidday ? research : { daytime15: false, daytime30: false, extended15: false, extended30: false };
    }
    // Step 4: Night reads the stretches. A route qualifies when every direction it runs by day
    // passes at the middle of its main stretch (and each tail that runs at night passes), 2-5am;
    // its rows that run at night are lit. A route with no stretch verdict does not qualify.
    for (const feature of features) {
      if (!featureStopHeadwaySlots.has(feature)) continue;
      const p = feature.properties;
      // A route that qualifies only on its night version (part of the route, or a night path)
      // lights every row its night service runs on.
      const nightStops = rowNightStops.get(feature) ?? [];
      // CIV-1329: the loosest grade the route passes decides whether it runs on part of the route.
      const partial = p.stretchNight60 === true ? p.stretchNightPartial60 === true : p.stretchNightPartial90 === true;
      // CIV-3964: an origin row of a direction named in originOwnTripRows is lit only where its own trips run at night.
      const runs = originRowWithoutNight(p) ? false : partial ? nightStops.length >= 2 : rowRunsAtNight.get(feature) === true;
      p.nightService30 = p.stretchNight30 === true && runs;
      p.nightService60 = p.stretchNight60 === true && runs;
      p.nightService90 = p.stretchNight90 === true && runs;
      p.nightService = p.nightService60;
    }
    // CIV-7356: the part of the route the night buses run on, for the card's words and the lines the map draws.
    stampNightPart(features, {
      slotOf: feature => featureStopHeadwaySlots.get(feature) ?? null,
      shapeStopsOf: feature => rowShapeStops.get(feature) ?? [],
      stretchesOf: key => stretchesByKey.get(key),
      morningsOf: ({ shortName, dirId, day }) => nextDayGroups(shortName, dirId, day).map(next => (next == null ? undefined : (next.monday ? mondayNightVisitsByGroup : stretchVisitsByGroup).get(next.key))),
    });
  }

  annotateSharedStretches(features, {
    memberOf: feature => {
      const slot = featureStopHeadwaySlots.get(feature);
      if (!slot) return null;
      const member = sharedPatternKey(
        feature.properties.routeId as string,
        featureMetricHeadsign(feature),
        featureShapeId.get(feature),
      );
      return member ? { poolKey: `${slot.shortName}::${slot.dirId}::${slot.day}`, memberKey: member } : null;
    },
    patterns: sharedPatternsOf,
    departures: stopDepsBySharedMember,
    stopsById,
    parentOf: childToParent,
    excluded: partialWeekdayFeatures,
  });
}
