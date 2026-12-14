/**
 * Shared, rush and read-only stop pools (CIV-82, CIV-850, CIV-3928, #690), moved out of process-core (CIV-4150).
 *
 * A pattern's member key, which route-direction siblings have midday service or draw a line, which features read
 * which pool, and which patterns pool with a feature's own pattern at each station. Every Set and Map in the
 * context is process-core's own live object, filled in place there; nothing here copies one. featureStopHeadwaySlots
 * and childToParent are created after this is called, so they come as getters. Every index is built on first use,
 * after the stop_times pass.
 */
import type { GtfsData } from '../types/gtfs.js';
import type { GeoJsonFeature } from './geojson-types.js';
import { isPoolablePattern, type SharedStretchPattern } from './sharedStretch.js';
import { contiguousSharedRuns } from './sharedRuns.js';
import { firstVisitStopTimes } from './frequencyTemplates.js';
import type { StopSharers } from './stopPools.js';
import { patternPools } from './pieces.js';
import { hasMiddayReading } from './terminalReadings.js';

/** The fields of a trip's stop group that the pools read (process-core's StopTripGroup). */
type PoolTripGroup = {
  routeId: string; shortName: string; dirId: string; dayType: string; headsign: string | null;
  displayHeadsign: string | null; shapeId: string | null; inGroup: boolean;
};

export type SharedPoolsContext = {
  gtfs: GtfsData;
  railRouteIds: ReadonlySet<string>;
  featureMetricHeadsign: (feature: GeoJsonFeature) => string | null;
  stopsById: ReadonlyMap<string, { lat: number; lon: number }>;
  stopTimesByTripId: ReadonlyMap<string, GtfsData['stopTimes']>;
  tripGroupByTripId: ReadonlyMap<string, readonly PoolTripGroup[]>;
  stopDepsBySharedMember: ReadonlyMap<string, Map<string, number[]>>;
  stopDepsByReadOnlyMember: ReadonlyMap<string, Map<string, number[]>>;
  sharedEligibleHeadsigns: ReadonlySet<string>;
  rushEligibleHeadsigns: ReadonlySet<string>;
  readOnlyEligibleHeadsigns: ReadonlySet<string>;
  partialWeekdayFeatures: ReadonlySet<GeoJsonFeature>;
  rushHourOnlyFeatures: ReadonlySet<GeoJsonFeature>;
  featureShapeId: ReadonlyMap<GeoJsonFeature, string>;
  featureStopHeadwaySlots: () => ReadonlyMap<GeoJsonFeature, { shortName: string; dirId: string; day: string }>;
  childToParent: () => ReadonlyMap<string, string>;
};

export function createSharedPools(ctx: SharedPoolsContext) {
  const {
    gtfs, railRouteIds, featureMetricHeadsign, stopsById, stopTimesByTripId, tripGroupByTripId,
    stopDepsBySharedMember, stopDepsByReadOnlyMember, sharedEligibleHeadsigns, rushEligibleHeadsigns, readOnlyEligibleHeadsigns,
    partialWeekdayFeatures, rushHourOnlyFeatures, featureShapeId,
  } = ctx;
  // A pattern: route_id + shape (every trip on the feature's own shape, as in its shape-scoped stop metrics); a train line,
  // route_id + headsign (the train destination reading, CIV-2025 #1712).
  const sharedPatternKey = (routeId: string, headsign: string | null, shapeId: string | null | undefined): string | null => {
    if (railRouteIds.has(routeId)) return `${routeId}|hs|${headsign ?? ''}`;
    return shapeId ? `${routeId}|sh|${shapeId}` : null;
  };
  const sharedMemberKey = (grp: { routeId: string; shortName: string; dirId: string; dayType: string; headsign: string | null; shapeId: string | null }): string | null => {
    if (!sharedEligibleHeadsigns.has(`${grp.shortName}::${grp.dirId}::${grp.dayType}::${grp.routeId}::${grp.headsign ?? ''}`)) return null;
    const member = sharedPatternKey(grp.routeId, grp.headsign, grp.shapeId);
    return member ? `${grp.shortName}::${grp.dirId}::${grp.dayType}::${member}` : null;
  };
  const rushMemberKey = (grp: { routeId: string; shortName: string; dirId: string; dayType: string; headsign: string | null; shapeId: string | null }): string | null => {
    if (!rushEligibleHeadsigns.has(`${grp.shortName}::${grp.dirId}::${grp.dayType}::${grp.routeId}::${grp.headsign ?? ''}`)) return null;
    const member = sharedPatternKey(grp.routeId, grp.headsign, grp.shapeId);
    return member ? `${grp.shortName}::${grp.dirId}::${grp.dayType}::${member}` : null;
  };
  const readOnlyMemberKey = (grp: { routeId: string; shortName: string; dirId: string; dayType: string; headsign: string | null; shapeId: string | null }): string | null => {
    if (!readOnlyEligibleHeadsigns.has(`${grp.shortName}::${grp.dirId}::${grp.dayType}::${grp.routeId}::${grp.headsign ?? ''}`)) return null;
    const member = sharedPatternKey(grp.routeId, grp.headsign, grp.shapeId);
    return member ? `${grp.shortName}::${grp.dirId}::${grp.dayType}::${member}` : null;
  };
  // The patterns of each route direction and day with a midday reading at some stop, built
  // once from stopDepsBySharedMember after the stop_times pass. A pattern whose own terminal
  // has no midday reading while a sibling here has one is a variant (short turn, peak branch)
  // of a line with midday service, and is limited (CIV-150).
  let middayMembersByPool: Map<string, Set<string>> | null = null;
  const middayMembers = (poolKey: string): ReadonlySet<string> => {
    if (!middayMembersByPool) {
      middayMembersByPool = new Map();
      for (const [key, stopMap] of stopDepsBySharedMember) {
        const at = key.indexOf('::', key.indexOf('::', key.indexOf('::') + 2) + 2);
        if (at < 0) continue;
        if (![...stopMap.values()].some(times => hasMiddayReading(times))) continue;
        const pool = key.slice(0, at);
        let members = middayMembersByPool.get(pool);
        if (!members) { members = new Set(); middayMembersByPool.set(pool, members); }
        members.add(key.slice(at + 2));
      }
    }
    return middayMembersByPool.get(poolKey) ?? new Set();
  };
  // The patterns of each route direction and day that draw a feature. A midday sibling counts
  // only when it draws: communitytransit 130 Saturday to Edmonds runs hourly all day on two
  // shapes with different last stops, the drawn shape has no midday trips and the midday shape
  // lost dedupe to it, so the whole direction went dark as a "variant" of a line nobody drew.
  const keepsHeadline = (feature: GeoJsonFeature): boolean => feature.properties.tier !== 'span' && feature.properties.serviceClass !== 'irregular'
    && !rushHourOnlyFeatures.has(feature);
  let drawnMembersByPool: Map<string, Set<string>> | null = null;
  const drawnMembers = (poolKey: string): ReadonlySet<string> => {
    if (!drawnMembersByPool) {
      drawnMembersByPool = new Map();
      for (const [feature, { shortName, dirId, day }] of ctx.featureStopHeadwaySlots()) {
        // A sibling keeps a headline only when phase 2 gave it a tier and a regular class: a
        // span or irregular pattern never does (capmetro 550 NB: the midday short turns to
        // Lakeline are span, so the Leander line is not their variant).
        if (feature.geometry.type !== 'LineString' || partialWeekdayFeatures.has(feature) || !keepsHeadline(feature)) continue;
        const member = sharedPatternKey(feature.properties.routeId as string, featureMetricHeadsign(feature), featureShapeId.get(feature));
        if (!member) continue;
        const pool = `${shortName}::${dirId}::${day}`;
        let members = drawnMembersByPool.get(pool);
        if (!members) { members = new Set(); drawnMembersByPool.set(pool, members); }
        members.add(member);
      }
    }
    return drawnMembersByPool.get(poolKey) ?? new Set();
  };
  const readsSharedPool = (feature: GeoJsonFeature): boolean => feature.geometry.type === 'LineString' && !partialWeekdayFeatures.has(feature) && isPoolablePattern(feature);
  // CIV-850: a rush-hour-only pattern that would pool but for being rush-hour only (any mode, CIV-2025). Its own
  // trips are kept in their own map (stopDepsByRushMember), apart from the shared pool.
  const readsRushPool = (feature: GeoJsonFeature): boolean => readsSharedPool(feature) && rushHourOnlyFeatures.has(feature);
  // CIV-82: pooled values at stops a route direction's patterns really share. Adds new keys
  // only; every value above is unchanged. Each pattern's stop sequence comes from its
  // longest trip that runs on the group's day (first visit per stop).
  let sharedPatternsByPoolMemo: Map<string, Array<{ memberKey: string; routeId: string; headsigns: string[]; tripId: string }>> | null = null;
  const sharedPatternsIndex = (): Map<string, Array<{ memberKey: string; routeId: string; headsigns: string[]; tripId: string }>> => {
    if (sharedPatternsByPoolMemo) return sharedPatternsByPoolMemo;
    const sharedPatternTrip = new Map<string, { poolKey: string; routeId: string; headsigns: Set<string>; tripId: string; stops: number }>();
    for (const trip of gtfs.trips ?? []) {
      const stops = stopTimesByTripId.get(trip.trip_id)?.length ?? 0;
      if (stops < 2) continue;
      for (const grp of tripGroupByTripId.get(trip.trip_id) ?? []) {
        // Same trips as the pooled departures: eligible headsigns on the group's day.
        if (!grp.inGroup || !sharedMemberKey(grp)) continue;
        const member = sharedPatternKey(grp.routeId, grp.headsign, grp.shapeId);
        if (!member) continue;
        const poolKey = `${grp.shortName}::${grp.dirId}::${grp.dayType}`;
        const key = `${poolKey}::${member}`;
        const prev = sharedPatternTrip.get(key);
        // The display headsign: a rail origin's member is told apart by its route variant, as on a bus (CIV-1152).
        if (!prev) sharedPatternTrip.set(key, { poolKey, routeId: grp.routeId, headsigns: new Set([grp.displayHeadsign ?? '']), tripId: trip.trip_id, stops });
        else {
          prev.headsigns.add(grp.displayHeadsign ?? '');
          if (stops > prev.stops) { prev.tripId = trip.trip_id; prev.stops = stops; }
        }
      }
    }
    const sharedPatternsByPool = new Map<string, Array<{ memberKey: string; routeId: string; headsigns: string[]; tripId: string }>>();
    for (const [key, entry] of sharedPatternTrip) {
      const list = sharedPatternsByPool.get(entry.poolKey) ?? [];
      list.push({ memberKey: key.slice(entry.poolKey.length + 2), routeId: entry.routeId, headsigns: [...entry.headsigns].sort(), tripId: entry.tripId });
      sharedPatternsByPool.set(entry.poolKey, list);
    }
    return (sharedPatternsByPoolMemo = sharedPatternsByPool);
  };

  // Patterns of each route group, direction and day, with each pattern's stop sequence: read by
  // the per-stop pools below (#690) and by annotateSharedStretches after the loop.
  const sharedPatternsOf = (poolKey: string): SharedStretchPattern[] => (sharedPatternsIndex().get(poolKey) ?? []).map(pattern => ({
    memberKey: pattern.memberKey,
    routeId: pattern.routeId,
    headsigns: pattern.headsigns,
    stopOrder: firstVisitStopTimes(stopTimesByTripId.get(pattern.tripId) ?? []).map(st => st.stop_id),
  }));
  // #690: which patterns pool with a feature's own pattern at each station, per route group.
  const stopSharersByPool = new Map<string, ReadonlyMap<string, StopSharers>>();
  const stopSharersFor = (poolKey: string): ReadonlyMap<string, StopSharers> => {
    let hit = stopSharersByPool.get(poolKey);
    if (!hit) { hit = patternPools(sharedPatternsOf(poolKey), stopsById, ctx.childToParent()); stopSharersByPool.set(poolKey, hit); }
    return hit;
  };
  // CIV-850: each rush-hour-only bus pattern's stop sequence (its longest trip on the day, as
  // sharedPatternTrip), and the pool members it reads at each station: only inside a run that
  // serves every stop of the member between its ends (contiguousSharedRuns), so a skip-stop
  // express never reads its local. The shared pool and its sharers are not changed.
  let rushPatternTripMemo: Map<string, { tripId: string; stops: number }> | null = null;
  const rushPatternIndex = (): Map<string, { tripId: string; stops: number }> => {
    if (rushPatternTripMemo) return rushPatternTripMemo;
    const rushPatternTrip = new Map<string, { tripId: string; stops: number }>();
    for (const trip of gtfs.trips ?? []) {
      const stops = stopTimesByTripId.get(trip.trip_id)?.length ?? 0;
      if (stops < 2) continue;
      for (const grp of tripGroupByTripId.get(trip.trip_id) ?? []) {
        if (!grp.inGroup) continue;
        const key = rushMemberKey(grp);
        if (!key) continue;
        const prev = rushPatternTrip.get(key);
        if (!prev || stops > prev.stops) rushPatternTrip.set(key, { tripId: trip.trip_id, stops });
      }
    }
    return (rushPatternTripMemo = rushPatternTrip);
  };
  const rushPatternKeys = () => rushPatternIndex().keys();
  const rushSharersFor = (poolKey: string, rushMember: string): StopSharers | undefined => {
    const own = rushPatternIndex().get(`${poolKey}::${rushMember}`);
    if (!own) return undefined;
    const station = (stopId: string) => ctx.childToParent().get(stopId) ?? stopId;
    const ownStops = firstVisitStopTimes(stopTimesByTripId.get(own.tripId) ?? []).map(st => st.stop_id);
    const ownStations = ownStops.map(station);
    const out = new Map<string, Set<string>>();
    for (const pattern of sharedPatternsOf(poolKey)) {
      const otherStations = pattern.stopOrder.map(station);
      for (const [from, to] of contiguousSharedRuns(ownStations, otherStations, stopsById, ownStops)) {
        for (let i = from; i <= to; i++) {
          const set = out.get(ownStations[i]) ?? new Set<string>();
          set.add(pattern.memberKey);
          out.set(ownStations[i], set);
        }
      }
    }
    return out.size > 0 ? out : undefined;
  };
  // CIV-3928: each read-only pattern's stop sequence (its longest trip on the day, as sharedPatternTrip), and who pools
  // into it at each station: the shared pool's patterns and the other read-only patterns of the route direction, by the
  // same rule (computeStopSharers). Read-only members are prefixed so they never collide with a shared member's key, and
  // only the read-only owner's own entry is read: no shared pattern ever reads a read-only one.
  const READ_ONLY = 'ro|';
  let readOnlyPatternTripMemo: Map<string, { poolKey: string; routeId: string; headsigns: Set<string>; tripId: string; stops: number }> | null = null;
  const readOnlyPatternIndex = (): Map<string, { poolKey: string; routeId: string; headsigns: Set<string>; tripId: string; stops: number }> => {
    if (readOnlyPatternTripMemo) return readOnlyPatternTripMemo;
    const readOnlyPatternTrip = new Map<string, { poolKey: string; routeId: string; headsigns: Set<string>; tripId: string; stops: number }>();
    for (const trip of gtfs.trips ?? []) {
      const stops = stopTimesByTripId.get(trip.trip_id)?.length ?? 0;
      if (stops < 2) continue;
      for (const grp of tripGroupByTripId.get(trip.trip_id) ?? []) {
        if (!grp.inGroup || !readOnlyMemberKey(grp)) continue;
        const member = sharedPatternKey(grp.routeId, grp.headsign, grp.shapeId);
        if (!member) continue;
        const poolKey = `${grp.shortName}::${grp.dirId}::${grp.dayType}`;
        const key = `${poolKey}::${member}`;
        const prev = readOnlyPatternTrip.get(key);
        if (!prev) readOnlyPatternTrip.set(key, { poolKey, routeId: grp.routeId, headsigns: new Set([grp.displayHeadsign ?? '']), tripId: trip.trip_id, stops });
        else {
          prev.headsigns.add(grp.displayHeadsign ?? '');
          if (stops > prev.stops) { prev.tripId = trip.trip_id; prev.stops = stops; }
        }
      }
    }
    return (readOnlyPatternTripMemo = readOnlyPatternTrip);
  };
  const readOnlySharersByPool = new Map<string, ReadonlyMap<string, StopSharers>>();
  const readOnlySharersFor = (poolKey: string, member: string): StopSharers | undefined => {
    let hit = readOnlySharersByPool.get(poolKey);
    if (!hit) {
      const readOnlyPatterns: SharedStretchPattern[] = [];
      for (const [key, entry] of readOnlyPatternIndex()) {
        if (entry.poolKey !== poolKey) continue;
        readOnlyPatterns.push({
          memberKey: READ_ONLY + key.slice(poolKey.length + 2), routeId: entry.routeId, headsigns: [...entry.headsigns].sort(),
          stopOrder: firstVisitStopTimes(stopTimesByTripId.get(entry.tripId) ?? []).map(st => st.stop_id),
        });
      }
      const patterns = [...sharedPatternsOf(poolKey), ...readOnlyPatterns];
      const pools = readOnlyPatterns.length > 0 ? patternPools(patterns, stopsById, ctx.childToParent()) : new Map<string, StopSharers>();
      // CIV-918's rule for a destination row: it reads only its own destination's buses. A read-only row keeps, at each
      // stop, only the sharers that run under one of its own destinations (NJT 1 to Jersey City Journal Square read every
      // 22 at Eastbound Market St Under Bridge from the route's buses to Penn Station and Kearny; its own are every 40).
      const headsignsOf = new Map(patterns.map(pattern => [pattern.memberKey, new Set(pattern.headsigns)]));
      hit = new Map([...pools].filter(([key]) => key.startsWith(READ_ONLY)).map(([key, sharers]) => {
        const own = headsignsOf.get(key) ?? new Set<string>();
        const kept = new Map<string, ReadonlySet<string>>();
        for (const [stopId, others] of sharers) {
          const same = new Set([...others].filter(other => [...(headsignsOf.get(other) ?? [])].some(h => own.has(h))));
          if (same.size > 0) kept.set(stopId, same);
        }
        return [key, kept as StopSharers];
      }));
      readOnlySharersByPool.set(poolKey, hit);
    }
    return hit.get(READ_ONLY + member);
  };
  const readOnlyDepsOf = (poolKey: string) => (key: string) => key.startsWith(READ_ONLY)
    ? stopDepsByReadOnlyMember.get(`${poolKey}::${key.slice(READ_ONLY.length)}`)
    : stopDepsBySharedMember.get(`${poolKey}::${key}`);

  return {
    sharedPatternKey, sharedMemberKey, rushMemberKey, readOnlyMemberKey, middayMembers, keepsHeadline, drawnMembers,
    readsSharedPool, readsRushPool, sharedPatternsOf, stopSharersFor, rushPatternKeys, rushSharersFor, readOnlySharersFor, readOnlyDepsOf,
  };
}
