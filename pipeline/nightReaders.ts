/**
 * CIV-4154: the night and direction readers, moved out of process-core.ts unchanged. createNightReaders runs once per
 * feed, so its caches live for the whole feed, as they did inline (never reset between rows).
 */
import type { GtfsData } from '../types/gtfs.js';
import { MINUTES_PER_DAY } from '../shared/config.js';
import { t2m } from './transit-utils.js';
import { haversineDistance } from './utils.js';
import { computePeriodCoverageHeadways, computePeriodHeadways, runsBeforeNightMidpoint } from './headway-utils.js';
import { CHAINED_TRIP_MAX_LAYOVER_MIN } from './frequencyTemplates.js';
import { NIGHT_HANDOVER_MAX_WAIT_MIN, NIGHT_HANDOVER_RADIUS_M, type NightHandover, type NextMorning } from './tripSets.js';
import { NIGHT_ONLY_MAX_DAY_DEPARTURES, NIGHT_ONLY_DAY_START_MIN, NIGHT_ONLY_DAY_END_MIN } from './stretchNight.js';

/** The fields of process-core's per-trip stop group the readers use. */
type NightReaderTripGroup = { shortName: string; dirId: string; dayType: string; headsign: string | null; inHeadsign: boolean };

export function createNightReaders(ctx: {
  chainedTripEnds: ReadonlyMap<string, boolean>;
  tripById: ReadonlyMap<string, { route_id: string }>;
  stopTimesByTripId: ReadonlyMap<string, GtfsData['stopTimes']>;
  tripGroupByTripId: ReadonlyMap<string, readonly NightReaderTripGroup[]>;
  firstDepartureByTripId: ReadonlyMap<string, number>;
  frequencyTemplateTripIds: ReadonlySet<string>;
  stopDepsByGroup: ReadonlyMap<string, Map<string, number[]>>;
  stopDepsByHeadsignGroup: ReadonlyMap<string, Map<string, number[]>>;
  mondayMorningByGroup: ReadonlyMap<string, Map<string, number[]>>;
  stopsById: ReadonlyMap<string, { lat: number; lon: number }>;
}) {
  const {
    chainedTripEnds, tripById, stopTimesByTripId, tripGroupByTripId, firstDepartureByTripId, frequencyTemplateTripIds,
    stopDepsByGroup, stopDepsByHeadsignGroup, mondayMorningByGroup, stopsById,
  } = ctx;
  // #896: each trip's first departure, per route direction, day and headsign (frequency templates
  // excluded), built once when a night route needs it.
  let headsignTripStartsByKey: Map<string, number[]> | null = null;
  const headsignTripStarts = (key: string): number[] | undefined => {
    if (!headsignTripStartsByKey) {
      headsignTripStartsByKey = new Map();
      const seen = new Set<string>();
      // A chained continuation (#341) starts where the same bus just ended a trip under the same
      // headsign: one bus, not a second departure. Its start is left out.
      const chainedEndsAt = new Map<string, number[]>();
      for (const [key, sameHeadsign] of chainedTripEnds) {
        if (!sameHeadsign) continue;
        const [endingTrip, stopId] = key.split('|');
        const route = tripById.get(endingTrip)?.route_id;
        const end = stopTimesByTripId.get(endingTrip)?.find(st => st.stop_id === stopId);
        const arrive = end ? t2m(end.arrival_time || end.departure_time || '') : null;
        if (route == null || arrive == null) continue;
        const k = `${route}|${stopId}`;
        chainedEndsAt.set(k, [...(chainedEndsAt.get(k) ?? []), arrive]);
      }
      const isContinuation = (tripId: string, start: number): boolean => {
        const trip = tripById.get(tripId);
        const first = [...(stopTimesByTripId.get(tripId) ?? [])].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence))[0];
        if (!trip || !first) return false;
        return (chainedEndsAt.get(`${trip.route_id}|${first.stop_id}`) ?? [])
          .some(arrive => start >= arrive && start - arrive <= CHAINED_TRIP_MAX_LAYOVER_MIN);
      };
      for (const [tripId, groups] of tripGroupByTripId) {
        const start = firstDepartureByTripId.get(tripId);
        if (start === undefined || frequencyTemplateTripIds.has(tripId) || isContinuation(tripId, start)) continue;
        for (const grp of groups) {
          if (!grp.headsign || !grp.inHeadsign) continue;
          const k = `${grp.shortName}::${grp.dirId}::${grp.dayType}::${grp.headsign}`;
          // A trip counts once per key (keyed by trip, not time: two trips can leave together).
          if (seen.has(`${k}|${tripId}`)) continue;
          seen.add(`${k}|${tripId}`);
          const list = headsignTripStartsByKey.get(k) ?? [];
          list.push(start);
          headsignTripStartsByKey.set(k, list);
        }
      }
    }
    return headsignTripStartsByKey.get(key);
  };

  // #899: each route direction's midday wait (the longest wait in 09:00-15:00) at its best-served
  // stop, from every trip the direction runs that day (stopDepsByGroup), so a timetable split over
  // shapes (TTC 191 changes shape at noon), a thin drawn pattern (SEPTA 98 to Norristown) or a
  // synthesized loop direction (North Bay 4) still reads as all-day service, while a direction
  // whose trips leave every stop with a long midday wait (an AM run ending at 09:10, one stray
  // midday trip) does not. Read by the all-day filter cap in shared/worstDirection.ts.
  const directionMiddayWaitByKey = new Map<string, number | null>();
  const directionMiddayWait = (key: string): number | null => {
    if (directionMiddayWaitByKey.has(key)) return directionMiddayWaitByKey.get(key)!;
    let best: number | null = null;
    for (const times of stopDepsByGroup.get(key)?.values() ?? []) {
      const wait = computePeriodCoverageHeadways(times).midday ?? null;
      if (wait != null && (best == null || wait < best)) best = wait;
    }
    directionMiddayWaitByKey.set(key, best);
    return best;
  };
  // #899's inputs for the stretch selector's limited decision and midday cap (step 6), as main
  // reads them: that wait, and whether the direction has a midday reading (a typical midday gap)
  // at any of its stops, as main takes it from any drawn line. Not only at the best-served stop:
  // TransLink 748's least-wait stop has two midday trips, and no reading, while its route stops
  // read every 122.
  const directionMidday899 = (key: string): { wait: number | null; hasReading: boolean } => {
    const wait = directionMiddayWait(key);
    if (wait == null) return { wait, hasReading: false };
    const hasReading = [...(stopDepsByGroup.get(key)?.values() ?? [])].some(times => computePeriodHeadways(times).midday != null);
    return { wait, hasReading };
  };

  // CIV-1332 (Ryan, 2026-11-03): a night-only route that ends around 4 AM still runs through the night "if daytime
  // buses start within 90 minutes of their last trip. Riders are covered all night, just by a different route after
  // 4 AM." nightHandoverAt(day, stop, route) answers that for one stop: the departures of other daytime routes at the
  // stop or within NIGHT_HANDOVER_RADIUS_M of it, any in (last, last + NIGHT_HANDOVER_MAX_WAIT_MIN]. tripSets
  // nightServicePasses asks it only for a night-only stretch.
  // CIV-1331 review: the morning after a night is the next calendar day's service, so the night of `day` reads that
  // day's own after-midnight trips (24:00 and later) and the next day's trips moved forward 24 hours: Saturday night
  // hands over to Sunday morning, Sunday night to Monday (Weekday), and a Weekday night to both the Weekday morning
  // (Monday to Thursday nights) and the Saturday morning (Friday night), whichever starts later deciding. Only daytime
  // routes count (routeIsDaytime): another night route's bus is not the daytime service taking over.
  // Friday night (CIV-1331 review): the Weekday row stands for Monday to Friday nights, and Friday's morning after is
  // Saturday's service, so a Weekday night must be taken over on both the Weekday and the Saturday morning (the
  // stricter of the two: the later start decides).
  const DAYTIME_TAKEOVER_START_MIN = 5 * 60;
  const DAYTIME_TAKEOVER_END_MIN = 7 * 60 + 30;
  const NEXT_SERVICE_DAYS: Record<string, readonly string[]> = { Weekday: ['Weekday', 'Saturday'], Saturday: ['Sunday'], Sunday: ['Weekday'] };
  /**
   * CIV-1331: a route takes over from a night route when, at some stop that day, it runs regular daytime service (more
   * than NIGHT_ONLY_MAX_DAY_DEPARTURES departures 9 AM to 10 PM, nightOnlyStretch's hours) or its morning service starts
   * there between 5:00 and 7:30 with no bus from 2:00 to 5:00 (early-morning and peak routes, which are the ones that take
   * over; a night route's own tail after 5:00 has night buses before it and does not count).
   */
  const isDaytimeTakeover = (times: readonly number[]): boolean =>
    times.filter(t => t >= NIGHT_ONLY_DAY_START_MIN && t < NIGHT_ONLY_DAY_END_MIN).length > NIGHT_ONLY_MAX_DAY_DEPARTURES
    || (times.some(t => t >= DAYTIME_TAKEOVER_START_MIN && t < DAYTIME_TAKEOVER_END_MIN) && !times.some(t => t >= 2 * 60 && t < DAYTIME_TAKEOVER_START_MIN));
  const routeIsDaytime = (() => {
    const cache = new Map<string, boolean>();
    return (route: string, day: string): boolean => {
      const key = `${route}::${day}`;
      let v = cache.get(key);
      if (v === undefined) {
        v = false;
        for (const [gKey, stops] of stopDepsByGroup) {
          if (!gKey.startsWith(`${route}::`) || gKey.slice(gKey.lastIndexOf('::') + 2) !== day) continue;
          for (const times of stops.values()) if (isDaytimeTakeover(times)) { v = true; break; }
          if (v) break;
        }
        cache.set(key, v);
      }
      return v;
    };
  })();
  const handoverTimesByDay = new Map<string, Map<string, Map<string, number[]>>>();
  /**
   * night of `day` followed by the morning of `next` → stop → daytime route → its departures there after midnight, in
   * GTFS minutes of `day`. `next` null: the night is written on the morning's own service day (plain 00:00-05:59
   * times, moved 24 hours by #297), so the morning is `day`'s own and only its trips before 24:00 count.
   */
  const handoverTimes = (day: string, next: string | null): Map<string, Map<string, number[]>> => {
    const cacheKey = `${day}>${next ?? 'same'}`;
    let byStop = handoverTimesByDay.get(cacheKey);
    if (byStop) return byStop;
    byStop = new Map();
    const add = (fromDay: string, pick: (t: number) => number | null) => {
      for (const [key, stops] of stopDepsByGroup) {
        if (key.slice(key.lastIndexOf('::') + 2) !== fromDay) continue;
        const route = key.slice(0, key.indexOf('::'));
        if (!routeIsDaytime(route, fromDay)) continue;
        for (const [stopId, times] of stops) {
          const picked = times.map(pick).filter((t): t is number => t != null);
          if (picked.length === 0) continue;
          let byRoute = byStop!.get(stopId);
          if (!byRoute) { byRoute = new Map(); byStop!.set(stopId, byRoute); }
          byRoute.set(route, [...(byRoute.get(route) ?? []), ...picked]);
        }
      }
    };
    if (next == null) add(day, t => (t < MINUTES_PER_DAY ? t + MINUTES_PER_DAY : null));
    else {
      add(day, t => (t >= MINUTES_PER_DAY ? t : null));
      add(next, t => (t < MINUTES_PER_DAY ? t + MINUTES_PER_DAY : null));
    }
    handoverTimesByDay.set(cacheKey, byStop);
    return byStop;
  };
  const handoverCache = new Map<string, NightHandover | undefined>();
  /** `route`: the night route itself, left out, so its own bus a few stops on is never the handover. */
  const nightHandoverAt = (day: string, stopId: string, route: string): NightHandover | undefined => {
    const cacheKey = `${day}::${route}::${stopId}`;
    if (handoverCache.has(cacheKey)) return handoverCache.get(cacheKey);
    const here = stopsById.get(stopId);
    let result: NightHandover | undefined;
    if (here) {
      // Gathered on first use only: the check runs just for a night-only stretch whose last bus is early.
      // CIV-1331 final review: the morning after depends on how the night is written. Past 24:00 on the evening's
      // service day: the next calendar day's service (Weekday nights: both the Weekday and the Saturday morning, the
      // later start deciding, for Friday). Plain 00:00-05:59 on the morning's own service day: that day's own morning.
      const lists = new Map<string, number[][]>();
      const nearbyFor = (writtenOnMorningDay: boolean): number[][] => {
        const key = writtenOnMorningDay ? 'morning' : 'evening';
        let got = lists.get(key);
        if (got) return got;
        const nexts: (string | null)[] = writtenOnMorningDay ? [null] : [...(NEXT_SERVICE_DAYS[day] ?? [day])];
        got = nexts.map(next => {
          const found: number[] = [];
          for (const [otherId, byRoute] of handoverTimes(day, next)) {
            const there = otherId === stopId ? here : stopsById.get(otherId);
            if (!there || (otherId !== stopId && haversineDistance(here.lat, here.lon, there.lat, there.lon) > NIGHT_HANDOVER_RADIUS_M)) continue;
            for (const [other, times] of byRoute) if (other !== route) found.push(...times);
          }
          return found;
        });
        lists.set(key, got);
        return got;
      };
      result = (last, writtenOnMorningDay) => nearbyFor(writtenOnMorningDay).every(list => list.some(t => t > last && t <= last + NIGHT_HANDOVER_MAX_WAIT_MIN));
    }
    handoverCache.set(cacheKey, result);
    return result;
  };
  // CIV-1384 (Ryan, 2026-11-10): a night belongs to the service day it starts on, so each day's night is its own evening
  // with each morning after it (NEXT_SERVICE_DAYS): a Weekday's with a Weekday's own morning and, on Friday,
  // Saturday's; Saturday's with Sunday's; Sunday's with a Weekday's (Monday). A next day of another type is read from its
  // raw departures at the stop, with its own morning handover; a route-direction that does not run that day leaves this
  // evening's night on its own. A day type the feed has no service on at all (a one-date cut) is not known, so the
  // day's own morning stands in for it, as before.
  let feedDayTypes: Set<string> | null = null;
  const nextDaysAt = (route: string, dirId: string | number, day: string, stopId: string): NextMorning[] => {
    feedDayTypes ??= new Set([...stopDepsByGroup.keys()].map(key => key.slice(key.lastIndexOf('::') + 2)));
    const known = (NEXT_SERVICE_DAYS[day] ?? [day]).filter(next => next !== day && feedDayTypes!.has(next));
    const own = known.length < (NEXT_SERVICE_DAYS[day] ?? [day]).length ? ['own' as const] : [];
    return [...own, ...known.map(next => ({
      // Sunday's evening runs into Monday's morning, not the representative weekday's (mondayMorningByGroup).
      times: (day === 'Sunday' && next === 'Weekday' ? mondayMorningByGroup : stopDepsByGroup).get(`${route}::${dirId}::${next}`)?.get(stopId) ?? [],
      handover: nightHandoverAt(next, stopId, route),
    }))];
  };
  /**
   * CIV-3934 (#2147): the morning after this day's evening at a stop, for the hour bars and the last trip
   * (withNextMorning): the first of NEXT_SERVICE_DAYS, so a Weekday's own morning (the row's own list, `own`),
   * Saturday's Sunday and Sunday's Monday. A next day the feed has no service on stands in with the day's own morning.
   * Another day's morning is read only for a row that runs at night itself (a trip of its own before 3:30, CIV-1764's
   * test), and, for a row read by headsign, only that headsign's trips on the next day: a weekend short-turn or day
   * variant (MTA B82 Saturday to 25 Av, Q54 Saturday; CTA's weekend variants) would otherwise be handed the main route's
   * night trips through their shared end stop. Monday's morning has no headsign list of its own, so a Sunday row keeps
   * Monday's times its headsign also runs on a weekday.
   */
  const nextMorningAt = (route: string, dirId: string | number, day: string, stopId: string, own: readonly number[], headsign?: string | null): readonly number[] => {
    feedDayTypes ??= new Set([...stopDepsByGroup.keys()].map(key => key.slice(key.lastIndexOf('::') + 2)));
    const next = (NEXT_SERVICE_DAYS[day] ?? [day])[0];
    if (next === day || !feedDayTypes.has(next)) return own;
    if (!runsBeforeNightMidpoint(own)) return [];
    const nextAtStop = (day === 'Sunday' && next === 'Weekday' ? mondayMorningByGroup : stopDepsByGroup).get(`${route}::${dirId}::${next}`)?.get(stopId) ?? [];
    if (!headsign) return nextAtStop;
    const ownPattern = new Set(stopDepsByHeadsignGroup.get(`${route}::${dirId}::${next}::${headsign}`)?.get(stopId) ?? []);
    return nextAtStop.filter(t => ownPattern.has(t));
  };

  /** CIV-7356: nextDaysAt's mornings, in its order, as group keys: null for the day's own, `monday` where Monday's own trips are read. */
  const nextDayGroups = (route: string, dirId: string | number, day: string): Array<{ key: string; monday: boolean } | null> => {
    feedDayTypes ??= new Set([...stopDepsByGroup.keys()].map(key => key.slice(key.lastIndexOf('::') + 2)));
    const known = (NEXT_SERVICE_DAYS[day] ?? [day]).filter(next => next !== day && feedDayTypes!.has(next));
    const own = known.length < (NEXT_SERVICE_DAYS[day] ?? [day]).length ? [null] : [];
    return [...own, ...known.map(next => ({ key: `${route}::${dirId}::${next}`, monday: day === 'Sunday' && next === 'Weekday' }))];
  };

  return { nextDayGroups, headsignTripStarts, directionMiddayWait, directionMidday899, nightHandoverAt, nextDaysAt, nextMorningAt };
}
