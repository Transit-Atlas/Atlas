import type { GtfsData, DayName, DayType } from '../types/gtfs.js';
import { WEEKDAYS } from '../types/gtfs.js';
import { t2m } from './transit-utils.js';
import type { GeoJsonFeature } from './geojson-types.js';
import { servesMostOfLine, offEndTripsPerRow, offEndTimesPerRow, loneRowTripCount } from './frequencyTemplates.js';
import { rowEndStopTimes } from './rowPeriodValues.js';
import { hourReadingWithNextMorning } from './headway/periods.js';

/** The fields of a trip's route/direction/day group that the branch pools read. */
export interface BranchTripGroup {
  shortName: string; dirId: string; dayType: DayType; headsign: string | null;
  displayHeadsign: string | null; serviceId: string;
  inGroup: boolean; inHeadsign: boolean;
}

export interface BranchPoolsInput {
  gtfs: GtfsData;
  frequencyTemplateTripIds: ReadonlySet<string>;
  tripGroupByTripId: ReadonlyMap<string, readonly BranchTripGroup[]>;
  childToParent: ReadonlyMap<string, string>;
  activeServiceIdsByCalendarDay: ReadonlyMap<DayName, ReadonlySet<string>>;
  featureStopHeadwaySlots: ReadonlyMap<GeoJsonFeature, { shortName: string; dirId: string; day: string }>;
}

/**
 * Branch pools (destination pools of a headsign's trips) and the off-end trip counts, moved out of
 * process-core as they were (CIV-4152). One lazy index serves them all and, through branchIndex(),
 * the stretch shadow pass.
 */
export function createBranchPools({ gtfs, frequencyTemplateTripIds, tripGroupByTripId, childToParent, activeServiceIdsByCalendarDay, featureStopHeadwaySlots }: BranchPoolsInput) {
  // A thin-shape feature's scoped headline (scopedTerminalHeadline) reads only its own branch:
  // the headsign's trips that serve at least two thirds of the drawn shape's stops, at the
  // shape's last stop. Every trip of a headsign at a shared last stop over-claims a branch that
  // converges there: ttc 94 to Castle Frank runs from Ossington (26 stops) and from Wellesley
  // Station (11 of them), every 19-20 each and every 10 together. A share rather than the first
  // stop, so an early shape that starts at a carhouse still reads its main trips. Built lazily:
  // it fires on few features.
  const branchPoolCache = new Map<string, Map<string, Map<string, number>>>();
  // Built once on first use (#728 reads the pool for every line): stop_times by trip and the
  // trips of each headsign group, so a pool read touches only its own trips.
  let stopTimeIdxByTrip: Map<string, number[]> | null = null;
  let tripsByHsKey: Map<string, string[]> | null = null;
  // Weekday headsign groups over every weekday's trips (not only the representative weekday's),
  // with each trip's service_id, so a pool can be graded on the other weekdays too.
  let weekdayTripsByHsKey: Map<string, Array<[string, string]>> | null = null;
  const buildBranchIndex = () => {
    stopTimeIdxByTrip = new Map();
    const sts = gtfs.stopTimes ?? [];
    for (let i = 0; i < sts.length; i++) {
      const tid = sts[i].trip_id;
      if (frequencyTemplateTripIds.has(tid)) continue;
      let arr = stopTimeIdxByTrip.get(tid);
      if (!arr) { arr = []; stopTimeIdxByTrip.set(tid, arr); }
      arr.push(i);
    }
    const sets = new Map<string, Set<string>>();
    weekdayTripsByHsKey = new Map();
    for (const [tid, grps] of tripGroupByTripId) {
      for (const g of grps) {
        if (!g.headsign) continue;
        const k = `${g.shortName}::${g.dirId}::${g.dayType}::${g.headsign}`;
        if (g.dayType === 'Weekday' && !frequencyTemplateTripIds.has(tid)) {
          let list = weekdayTripsByHsKey.get(k);
          if (!list) { list = []; weekdayTripsByHsKey.set(k, list); }
          list.push([tid, g.serviceId]);
        }
        if (!g.inHeadsign) continue;
        let set = sets.get(k);
        if (!set) { set = new Set(); sets.set(k, set); }
        set.add(tid);
      }
    }
    tripsByHsKey = new Map([...sets].map(([k, set]) => [k, [...set]]));
  };
  /**
   * The other weekdays a Weekday pool must also be graded on (#728): each weekday whose active
   * trips under this headsign differ from the representative weekday's, once per distinct trip
   * set. Phase 1 reads one weekday (the busiest, the earliest on a tie), so a service that runs
   * Tuesday to Friday only is invisible to it (septa T2 and T3: Monday ties Tuesday-Friday at
   * 125 trips, and the Tuesday-Friday service adds a 21-minute gap at 21:38).
   */
  const otherWeekdayPools = (hsKey: string): Array<{ name: DayName; tripIds: Set<string> }> => {
    if (!stopTimeIdxByTrip || !tripsByHsKey) buildBranchIndex();
    const representative = new Set(tripsByHsKey!.get(hsKey) ?? []);
    const all = weekdayTripsByHsKey!.get(hsKey) ?? [];
    const out: Array<{ name: DayName; tripIds: Set<string> }> = [];
    const seen: Set<string>[] = [representative];
    const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every(id => b.has(id));
    for (const name of WEEKDAYS) {
      const active = activeServiceIdsByCalendarDay.get(name);
      if (!active) continue;
      const tripIds = new Set(all.filter(([, serviceId]) => active.has(serviceId)).map(([tid]) => tid));
      if (tripIds.size === 0 || seen.some(set => same(set, tripIds))) continue;
      seen.push(tripIds);
      out.push({ name, tripIds });
    }
    return out;
  };
  // The destination pool's trips for a drawn line: the headsign's trips serving at least two
  // thirds of the drawn stops, each with its first-visit time at every drawn stop it serves.
  // With fullOuterThird (#728) a trip must also serve every stop of the drawn line's last third,
  // so a variant that reaches the terminal by another road never lifts the tier for riders on
  // the outer stops it skips (camtran 13: 4 of 11 pooled trips skipped outer stops, outer third
  // 180 minutes between buses).
  // #771: with skippable, a trip may also miss one stop of the last third when that stop is in
  // the set (Pace 530 to Galena/Constitution: 8 of 15 weekday trips skip only Constitution
  // House). The caller passes only stops the skipped-stop floor reads, so the skipped stop's
  // own service still bounds the line.
  const branchPoolTrips = (hsKey: string, shapeStopIds: readonly string[], fullOuterThird = false, weekday?: { name: DayName; tripIds: Set<string> }, skippable?: ReadonlySet<string>): Map<string, Map<string, number>> => {
    const cacheKey = `${hsKey}|${weekday ? `${weekday.name}|` : ''}${fullOuterThird ? 'outer|' : ''}${skippable?.size ? `skip:${[...skippable].sort().join(',')}|` : ''}${shapeStopIds.join(',')}`;
    const hit = branchPoolCache.get(cacheKey);
    if (hit) return hit;
    if (!stopTimeIdxByTrip || !tripsByHsKey) buildBranchIndex();
    const shapeStops = new Set(shapeStopIds);
    const served = new Map<string, Map<string, { seq: number; mins: number }>>();
    const sts = gtfs.stopTimes ?? [];
    for (const tid of weekday?.tripIds ?? tripsByHsKey!.get(hsKey) ?? []) {
      for (const i of stopTimeIdxByTrip!.get(tid) ?? []) {
        const st = sts[i];
        const parentId = childToParent.get(st.stop_id);
        const timeStr = st.departure_time || st.arrival_time;
        const mins = timeStr ? t2m(timeStr) : null;
        if (mins == null) continue;
        const seq = Number(st.stop_sequence);
        for (const id of [st.stop_id, parentId]) {
          if (id == null || !shapeStops.has(id)) continue;
          let byStop = served.get(tid);
          if (!byStop) { byStop = new Map(); served.set(tid, byStop); }
          const prev = byStop.get(id);
          if (!prev || seq < prev.seq) byStop.set(id, { seq, mins });
        }
      }
    }
    const outerThird = shapeStopIds.slice(Math.floor(shapeStopIds.length * 2 / 3));
    const trips = new Map<string, Map<string, number>>();
    for (const [tid, byStop] of served) {
      if (!servesMostOfLine(byStop.size, shapeStops.size)) continue;
      if (fullOuterThird) {
        const missed = outerThird.filter(id => !byStop.has(id));
        if (missed.length > 1 || (missed.length === 1 && !skippable?.has(missed[0]))) continue;
      }
      trips.set(tid, new Map([...byStop].map(([id, v]) => [id, v.mins])));
    }
    branchPoolCache.set(cacheKey, trips);
    return trips;
  };
  /** The pool's departure times at one drawn stop (one per trip that serves it). */
  const branchPoolTimesAt = (hsKey: string, shapeStopIds: readonly string[], stopId: string, fullOuterThird = false, weekday?: { name: DayName; tripIds: Set<string> }, skippable?: ReadonlySet<string>): number[] => {
    const times: number[] = [];
    for (const byStop of branchPoolTrips(hsKey, shapeStopIds, fullOuterThird, weekday, skippable).values()) {
      const mins = byStop.get(stopId);
      if (mins != null) times.push(mins);
    }
    return times;
  };
  const branchTerminalTimes = (hsKey: string, shapeStopIds: readonly string[], terminalId: string, fullOuterThird = false, skippable?: ReadonlySet<string>): number[] =>
    branchPoolTimesAt(hsKey, shapeStopIds, terminalId, fullOuterThird, undefined, skippable);

  /**
   * CIV-2233 (#1776): each row's whole-day trip count (departuresInDay, the count the MCP gives as a branch's trips) also
   * counts its trips that end without reaching its end stop (offEndTripsPerRow). Only the count: the hour counts, span
   * and every frequency value keep reading the end stop. A route-direction-day with a counted row that has no stop list
   * is skipped, since its trips can't be told apart.
   */
  const addOffEndTripsToDayCounts = () => {
    const rowsByGroup = new Map<string, GeoJsonFeature[]>();
    for (const [feature, { shortName, dirId, day }] of featureStopHeadwaySlots) {
      if (typeof feature.properties.departuresInDay !== 'number') continue;
      const k = `${shortName}::${dirId}::${day}`;
      const list = rowsByGroup.get(k) ?? rowsByGroup.set(k, []).get(k)!;
      list.push(feature);
    }
    const tripsByGroup = new Map<string, Set<string>>();
    // CIV-3154: each grouped trip's headsign, when its departures go into the headsign maps (the lone-row count below).
    const headsignByGroupTrip = new Map<string, string | null>();
    for (const [tid, grps] of tripGroupByTripId) {
      for (const g of grps) {
        if (!g.inGroup) continue;
        const k = `${g.shortName}::${g.dirId}::${g.dayType}`;
        if (!rowsByGroup.has(k)) continue;
        (tripsByGroup.get(k) ?? tripsByGroup.set(k, new Set()).get(k)!).add(tid);
        if (g.inHeadsign) headsignByGroupTrip.set(`${k}::${tid}`, g.displayHeadsign ?? g.headsign);
      }
    }
    if (tripsByGroup.size === 0) return;
    if (!stopTimeIdxByTrip) buildBranchIndex();
    const sts = gtfs.stopTimes ?? [];
    for (const [k, rows] of rowsByGroup) {
      const rowStops = rows.map(f => (f.properties.stopOrder as string[] | undefined) ?? []);
      if (rowStops.some(order => order.length === 0)) continue;
      const tripStops = [...(tripsByGroup.get(k) ?? [])].map(tid => {
        const headsign = headsignByGroupTrip.has(`${k}::${tid}`) ? headsignByGroupTrip.get(`${k}::${tid}`) : undefined;
        const served = new Set<string>();
        const at = new Map<string, number>();
        let start = Infinity;
        for (const i of stopTimeIdxByTrip!.get(tid) ?? []) {
          const id = sts[i].stop_id;
          served.add(id);
          const parent = childToParent.get(id);
          if (parent) served.add(parent);
          const timeStr = sts[i].departure_time || sts[i].arrival_time;
          const mins = timeStr ? t2m(timeStr) : null;
          if (mins != null && mins < start) start = mins;
          if (mins != null) { at.set(id, mins); if (parent) at.set(parent, mins); }
        }
        return { served, start, headsign, at };
      }).filter(t => t.served.size > 0);
      offEndTripsPerRow(rowStops, tripStops.map(t => t.served)).forEach((n, i) => {
        if (n > 0) rows[i].properties.departuresInDay = (rows[i].properties.departuresInDay as number) + n;
      });
      // CIV-5487 (#1701): the same trips count in the row's hours and span, read at the last row stop each serves.
      offEndTimesPerRow(rowStops, tripStops.map(t => t.at)).forEach((times, i) => {
        const base = rowEndStopTimes.get(rows[i]);
        const extra = base ? times.filter(t => !base.includes(t)) : [];
        if (!base || extra.length === 0) return;
        const reading = hourReadingWithNextMorning([...base, ...extra]);
        rows[i].properties.departuresByHour = reading.byHour;
        rows[i].properties.departureSpan = reading.span;
      });
      // CIV-3154: a lone row counts every trip of its group with its own headsign that runs most of its line.
      if (rows.length === 1) {
        const rowHeadsign = (rows[0].properties.headsign as string | null | undefined) ?? null;
        const own = tripStops.filter(t => Number.isFinite(t.start) && t.headsign !== undefined && t.headsign === rowHeadsign);
        const lone = loneRowTripCount(rowStops[0], own);
        if (lone > (rows[0].properties.departuresInDay as number)) rows[0].properties.departuresInDay = lone;
      }
    }
  };

  /** The one lazy index (built on first call), for readers outside this module. */
  const branchIndex = () => {
    if (!stopTimeIdxByTrip || !tripsByHsKey) buildBranchIndex();
    return { stopTimeIdxByTrip: stopTimeIdxByTrip!, tripsByHsKey: tripsByHsKey!, weekdayTripsByHsKey: weekdayTripsByHsKey! };
  };
  return { branchIndex, otherWeekdayPools, branchPoolTrips, branchPoolTimesAt, branchTerminalTimes, addOffEndTripsToDayCounts };
}
