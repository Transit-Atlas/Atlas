/**
 * CIV-7567: which day's card a destination's 2 to 6 AM buses are on. The row's own counts at a stop (stopOwnDepartures, stopBranchDepartures)
 * read the day's own list, where a night's last buses can be on the next day's (CIV-7522): SEPTA 63 to Overbrook Rail Station at 24439 counts
 * none on a Sunday, and Sunday's night has four from 4:22 AM, all on Monday's list.
 */
import { DAY_TYPES, NIGHT_BEFORE, type DayType } from '../shared/dayTypes.js';
import type { RouteProperties } from '../shared/routeProperties.js';
import { MINUTES_PER_DAY, type PeriodKey } from '../shared/rules/periods.js';
import type { AbsorbedPatterns } from './featureDedupe.js';
import type { GeoJsonFeature } from './geojson-types.js';
import type { SignNights } from './leavingHoursByStop.js';
import type { StopTripGroup } from './stopDepartureIndex.js';

type Counts = Record<string, Partial<Record<PeriodKey, number>>>;
const signKey = (shortName: string, dirId: string, headsign: string) => `${shortName}::${dirId}::${headsign}`;

/** Collects each destination's overnight buses, keyed as the rows' own counts are. */
export function signNightsOf(tripGroupByTripId: ReadonlyMap<string, readonly StopTripGroup[]>): SignNights {
  return {
    at: new Map(), stops: new Set(), ends: new Map(),
    signOf: tripId => { const group = tripGroupByTripId.get(tripId)?.[0]; return group?.headsign ? signKey(group.shortName, group.dirId, group.headsign) : undefined; },
  };
}

export interface StopNightContext {
  slots: ReadonlyMap<GeoJsonFeature, { shortName: string; dirId: string; day: string }>;
  headsignOf: (feature: GeoJsonFeature) => string | null;
  absorbedShapesOf: ReadonlyMap<GeoJsonFeature, AbsorbedPatterns>;
  childToParent: ReadonlyMap<string, string>;
}

/**
 * Writes stopNightDepartures on each row, and nightsCounted, so the card knows a stop without one was counted: its overnight buses at a stop ([first, last, how many], in minutes of the service day), only where the
 * night's aren't the day's own list's, or the row's own count has none (CTA 77 to Belmont & Halsted at 9225, Saturday: two on its list are Friday
 * night's, and Saturday night has five or more). null: not known, its night buses go there under a sign with no row on the card (New Orleans 3's
 * "Main Lib." beside the "Main Library-CBD" of the day), or an hour holds two mornings' buses, so the card keeps the row and one listed in place of another gives no number. Every other stop reads its own count as before. A row's buses are never moved to a night
 * whose card lists the route at the stop but not that destination, or no card would show them; with no row there, the route's own line counts them.
 * Also stopNightsElsewhere: the last stops of the night's buses there, that way, that this row's own trips don't go to, so the card can keep a line
 * that would take the only sign of such a bus with it: under a sign with no row (LA Metro 51 at 5506), or whose row the card leaves off (GCRTA 14 at 02916).
 */
export function stampStopNightDepartures({ at, stops: listedStops, ends }: SignNights, { slots, headsignOf, absorbedShapesOf, childToParent }: StopNightContext): void {
  const rowAt = (sign: string, day: string, stopId: string) => `${sign}|${day}|${childToParent.get(stopId) ?? stopId}`;
  const rows = new Set<string>(), routes = new Set<string>(), shown = new Set<string>();
  const signsOf = (feature: GeoJsonFeature, headsign: string): string[] => {
    const absorbed = absorbedShapesOf.get(feature);
    return [...new Set([headsign, ...(absorbed?.drawnHeadsigns ?? []), ...(absorbed?.shapes.flatMap(s => s.headsigns) ?? [])])];
  };
  for (const [feature, { shortName, dirId, day }] of slots) {
    const headsign = headsignOf(feature);
    if (headsign) for (const field of ['stopOwnDepartures', 'stopBranchDepartures']) for (const stopId of Object.keys((feature.properties[field] as Counts | undefined) ?? {})) {
      rows.add(rowAt(signKey(shortName, dirId, headsign), day, stopId));
      routes.add(rowAt(shortName, day, stopId));
      for (const sign of field === 'stopBranchDepartures' ? signsOf(feature, headsign) : [headsign]) shown.add(rowAt(signKey(shortName, dirId, sign), day, stopId));
    }
  }
  const canMove = (shortName: string, sign: string, nightBefore: DayType | undefined, stopId: string) =>
    !!nightBefore && (rows.has(rowAt(sign, nightBefore, stopId)) || !routes.has(rowAt(shortName, nightBefore, stopId)));
  // The timetable lists a station's bays apart only where a trip can call at several: a lone bay reads its station.
  const listedAt = (stopId: string) => (listedStops.has(stopId) ? stopId : childToParent.get(stopId) ?? stopId);
  const signsOfDirection = new Map<string, string[]>();
  for (const sign of at.keys()) { const direction = sign.split('::', 2).join('::'); signsOfDirection.set(direction, [...(signsOfDirection.get(direction) ?? []), sign]); }
  /** Whether a night bus leaves the stop for where this row's trips go, under a sign none of the card's rows count. */
  const underAnotherSign = (shortName: string, dirId: string, day: string, dayIndex: number, signs: readonly string[], stopId: string) => {
    const listed = listedAt(stopId), goes = new Set(signs.flatMap(sign => [...(ends.get(signKey(shortName, dirId, sign))?.get(listed)?.values() ?? [])]));
    return (signsOfDirection.get(`${shortName}::${dirId}`) ?? []).some(sign => !shown.has(rowAt(sign, day, stopId))
      && (at.get(sign)?.get(listed)?.[dayIndex]?.minutes.size ?? 0) > 0 && [...(ends.get(sign)?.get(listed)?.values() ?? [])].some(end => goes.has(end)));
  };
  const stationOf = (stopId: string) => childToParent.get(stopId) ?? stopId;
  /** Row key -> station (or stop) -> the last stops of its trips from there, each as its station. */
  const endsAt = new Map<string, Map<string, Set<string>>>();
  for (const [sign, byStop] of ends) for (const [stopId, lasts] of byStop) {
    const stops = endsAt.get(sign) ?? endsAt.set(sign, new Map()).get(sign)!, station = stationOf(stopId);
    const all = stops.get(station) ?? stops.set(station, new Set()).get(station)!;
    for (const last of lasts.keys()) all.add(stationOf(last));
  }
  /** Route and direction -> station -> by day, the last stops of the night buses there. */
  const nightEnds = new Map<string, Map<string, Array<Set<string>>>>();
  for (const [sign, byStop] of at) for (const [stopId, days] of byStop) {
    const direction = sign.split('::', 2).join('::'), station = stationOf(stopId);
    const stops = nightEnds.get(direction) ?? nightEnds.set(direction, new Map()).get(direction)!;
    const byDay = stops.get(station) ?? stops.set(station, DAY_TYPES.map(() => new Set<string>())).get(station)!;
    days.forEach((night, i) => { for (const last of night.lasts) byDay[i].add(stationOf(last)); });
  }
  const idleAt = new Set<string>(), marks: Array<{ feature: GeoJsonFeature; way: string; stopId: string; ends: string[] }> = [];
  for (const [feature, { shortName, dirId, day }] of slots) {
    feature.properties.nightsCounted = true;
    const headsign = headsignOf(feature), dayIndex = DAY_TYPES.indexOf(day as DayType), nightBefore = NIGHT_BEFORE[day as DayType];
    if (!headsign || dayIndex < 0) continue;
    const out: NonNullable<RouteProperties['stopNightDepartures']> = {};
    /** Notes where the night's buses there go that these signs' trips don't; whether there is any such place. */
    const mark = (stopId: string, signs: readonly string[]): boolean => {
      const lasts = nightEnds.get(`${shortName}::${dirId}`)?.get(stationOf(stopId))?.[dayIndex];
      if (!lasts?.size) return false;
      const goes = new Set(signs.flatMap(sign => [...(endsAt.get(signKey(shortName, dirId, sign))?.get(stationOf(stopId)) ?? [])]));
      const missing = [...lasts].filter(end => !goes.has(end)).sort();
      marks.push({ feature, way: rowAt(`${shortName}::${dirId}`, day, stopId), stopId, ends: missing });
      return missing.length > 0;
    };
    const read = (counts: Counts | undefined, signs: readonly string[]) => {
      for (const [stopId, count] of Object.entries(counts ?? {})) {
        const own = count.overnight ?? 0;
        const nights = signs.flatMap(sign => {
          return at.get(signKey(shortName, dirId, sign))?.get(listedAt(stopId))?.[dayIndex] ?? [];
        });
        const buses = [...new Set(nights.flatMap(n => [...n.minutes]))].sort((a, b) => a - b), unknown = nights.some(n => n.unknown);
        const onDay = new Set(nights.flatMap(n => [...n.onDay])), left = [...onDay].some(minute => !buses.includes(minute));
        const night = buses.length > 0 ? [buses[0] + MINUTES_PER_DAY, buses[buses.length - 1] + MINUTES_PER_DAY, buses.length] as const : 0;
        if (nights.some(n => n.twoMornings)) out[stopId] = null;
        else if (own === 0) { if (night) out[stopId] = night; else if (unknown || underAnotherSign(shortName, dirId, day, dayIndex, signs, stopId)) out[stopId] = null; }
        // Where its own buses aren't on the timetable's list for the day, nothing says which night they belong to.
        else if (nights.some(n => n.listed) && !unknown && (left ? canMove(shortName, signKey(shortName, dirId, headsign), nightBefore, stopId) : buses.length > onDay.size)) out[stopId] = night;
        if (mark(stopId, signs) && (out[stopId] === undefined ? own === 0 : out[stopId] === 0)) idleAt.add(rowAt(`${shortName}::${dirId}`, day, stopId));
      }
    };
    read(feature.properties.stopOwnDepartures as Counts | undefined, [headsign]);
    read(feature.properties.stopBranchDepartures as Counts | undefined, signsOf(feature, headsign));
    // A row listed there only for its lone trips names their last stop too (LA Metro 111 to Pacific / Florence at 1433).
    for (const stopId of Object.keys((feature.properties.stopLoneDepartures as Record<string, number[]> | undefined) ?? {})) {
      if (![feature.properties.stopOwnDepartures, feature.properties.stopBranchDepartures].some(counts => (counts as Counts | undefined)?.[stopId])) mark(stopId, [headsign]);
    }
    if (Object.keys(out).length > 0) feature.properties.stopNightDepartures = out;
  }
  // Only where a row with no night bus of its own could take the sign of another's with it.
  for (const { feature, way, stopId, ends } of marks) if (idleAt.has(way)) ((feature.properties.stopNightsElsewhere ??= {}) as Record<string, string[]>)[stopId] = ends;
}
