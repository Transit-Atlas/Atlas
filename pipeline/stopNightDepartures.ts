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
    const listed = listedAt(stopId), goes = new Set(signs.flatMap(sign => [...(ends.get(signKey(shortName, dirId, sign))?.get(listed) ?? [])]));
    return (signsOfDirection.get(`${shortName}::${dirId}`) ?? []).some(sign => !shown.has(rowAt(sign, day, stopId))
      && (at.get(sign)?.get(listed)?.[dayIndex]?.minutes.size ?? 0) > 0 && [...(ends.get(sign)?.get(listed) ?? [])].some(end => goes.has(end)));
  };
  for (const [feature, { shortName, dirId, day }] of slots) {
    feature.properties.nightsCounted = true;
    const headsign = headsignOf(feature), dayIndex = DAY_TYPES.indexOf(day as DayType), nightBefore = NIGHT_BEFORE[day as DayType];
    if (!headsign || dayIndex < 0) continue;
    const out: NonNullable<RouteProperties['stopNightDepartures']> = {};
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
      }
    };
    read(feature.properties.stopOwnDepartures as Counts | undefined, [headsign]);
    read(feature.properties.stopBranchDepartures as Counts | undefined, signsOf(feature, headsign));
    if (Object.keys(out).length > 0) feature.properties.stopNightDepartures = out;
  }
}
