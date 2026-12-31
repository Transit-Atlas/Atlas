import type { ShapeProperties, TimePeriod } from './cardTypes';
import { totalDepartures } from './combinedService';
import type { PeriodKey } from './config';
import { keptRowWords, tripsByHourWords } from './keptRowWords';
import { noNumberRowLabel } from './noticeCopy';
import { rowBoardsAt } from './ownDepartures';
import { edgeHasTimes, type PeriodEdge } from './periodEdge';
import { MINUTES_PER_DAY } from './rules/periods';
import { MIN_SCHEDULE_DEPARTURES, TWO_BUS_WAIT_TOLERANCE_MIN } from './rules/frequency';
import { loneEdgeRange } from './stopEdgeWords';
import type { StopPeriodEdge } from './stopEdges';
import { leavingWhereOthersEnd } from './stopLeavingValues';
import { stopRowHeadway, type StopBranch } from './stopRowFigures';

/**
 * CIV-7593 (CIV-4832 B, Ryan, 2026-12-09, picked 1: "Stop card rows read their own buses at that stop, with a number only when 3 or more
 * buses come there"): the one check of a stop card row's finished words, wherever they came from (its branch, another stop, joined paths
 * or the row's own number). The Rapid 33 at stop 8441, weekday PM peak, read "every 30 min until 4:42 PM" where its 2 buses leave after 5.
 */

/**
 * The row's 1 or 2 buses at the card's stops as the build saved them (pipeline/fewBuses.ts): first, last and count, each trip once however many
 * of the card's stops or the row's patterns it serves. Null where none were saved: 3 or more leave, none do, or their times aren't known.
 * None at a stop where all its buses only end or let nobody off after (CIV-7591): SEPTA 113 to Chester 9th-Highland at 24978, weekday late.
 */
export function savedBusesHere(rows: readonly ShapeProperties[], cardStops: Iterable<string>, period: PeriodKey): StopPeriodEdge | null {
  const stops = [...cardStops], minutes = new Map<string, number>();
  for (const bus of rows.flatMap(p => stops.flatMap(id => leavingWhereOthersEnd(p, period, id) === 0 ? [] : p.stopFewBuses?.[id]?.[period] ?? []))) minutes.set(bus.trip, Math.min(bus.minute, minutes.get(bus.trip) ?? Infinity));
  const times = [...new Set(minutes.values())];
  return times.length ? [Math.min(...times), Math.max(...times), times.length] : null;
}

/** Whether a bus of the row that isn't one of the saved ones calls at a card stop with no time, so more than those may leave (Glendale Beeline 3 at Harvard & Louise). */
export function untimedBusesHere(rows: readonly ShapeProperties[], cardStops: Iterable<string>, period: PeriodKey): boolean {
  const stops = [...cardStops], saved = new Set(rows.flatMap(p => stops.flatMap(id => p.stopFewBuses?.[id]?.[period] ?? [])).map(bus => bus.trip));
  return rows.some(p => stops.some(id => p.stopUntimedBuses?.[id]?.[period]?.some(trip => !saved.has(trip))));
}

/**
 * The buses the row's published counts hold here, the second check: where they give 3 or more (another stop of the card has them, or a count
 * the saved list missed), the row keeps its number. Counted over every pattern to the row's destination (WMATA Silver to Ashburn starts at
 * two ends, 2 trains each) and every stop the card stands for, from the first / last / count its trip words are written from, or the stop's own count, whichever holds more: a row never
 * loses its number to a count that missed a bus. Lone trips count too, and where they are the row's only buses here (NJ Transit 400 to
 * Blackwood at stop 1582, Saturday AM peak: 1 bus, "every 53"). Null where the data counts nothing here, which says nothing.
 * @param stopIds the card's stops, without a platform whose station is one of them (the station's count holds it already)
 * @param cardStops every stop of the card, platforms included: a lone trip is listed at its platform (WMATA Silver to Largo at STN_N06)
 */
export function rowBusesHere(rows: readonly ShapeProperties[], stopIds: readonly string[], period: PeriodKey, loneMinutes?: ReadonlySet<number>, cardStops: Iterable<string> = stopIds): number | null {
  let known = false, count = 0, loneInEdges = 0;
  // Two patterns of the row can hold the very same buses (Pace 802 at 802s0460, weekday evening: 7:39 and 8:04 PM in both), counted once.
  const seen = new Set<string>();
  for (const p of rows) {
    for (const id of stopIds) {
      // Its buses only end or let people off here: none leave (Muni PH at 16924, weekday late: 1 car leaves and 2 to Washington & Mason end there).
      if (!rowBoardsAt(p, id)) { known = true; continue; }
      const edge = p.stopPeriodEdges?.[id]?.[period], counted = p.stopOwnDepartures?.[id];
      if (edge == null && counted == null) {
        // Counted at every stop of its path, so none leave here; off it, only its lone trips do, unless the stop publishes a wait of its own.
        const loneOnly = p.stopLoneDepartures?.[id]?.length && typeof p.stopPeriodHeadways?.[id]?.[period] !== 'number';
        known ||= p.stopOwnDepartures != null && (p.stopOrder?.includes(id) === true || !!loneOnly);
        continue;
      }
      known = true;
      const buses = Math.max(edge?.[2] ?? 0, counted?.[period] ?? 0);
      const times = edge && edge[2] === buses ? `${id}:${edge.join()}` : null;
      if (!buses || (times && seen.has(times))) continue;
      if (times) seen.add(times);
      count = totalDepartures([count, buses]);
      // Off the row's path with no count of its own, the stop's edge holds its lone trips already (CIV-7055, noNumberWords).
      if (counted == null && p.stopLoneDepartures?.[id]?.length && !p.stopOrder?.includes(id)) loneInEdges = Math.max(loneInEdges, buses);
    }
  }
  const alreadyCounted = new Set(rows.flatMap(p => [...cardStops].flatMap(id => p.stopLoneInOwn?.[id] ?? [])));
  for (const minutes of loneMinutes ?? []) {
    const here = alreadyCounted.has(minutes) ? undefined : loneEdgeRange(period, new Set([minutes]));
    if (here && loneInEdges-- > 0) continue;
    if (here) count = totalDepartures([count, 1]);
  }
  return known ? count : null;
}

/**
 * The most buses of the row the published counts show leaving here for certain, each one once: one bus can call at several of the card's stops, and a
 * count doesn't say which buses it holds (Strategy, 2026-12-27; Milton 6 beside stop 00194: 5 counted for 2). So it is the most counted at any one
 * stop, or the saved buses with the counts of the stops where none were saved, whose buses can't be told apart from them: there the row keeps its number.
 * A stop with a wait of its own in the period but no count and no saved buses has 3 or more, or some that aren't known, so the row keeps its number
 * (Beloit-Janesville Express beside stop 787357: 6:46, 7:46 and 8:46 AM at the next stop, where only 7:11 and 8:11 were saved).
 * @param stops the card's stops as stopsCountedOnce groups them
 */
export function mostBusesHere(rows: readonly ShapeProperties[], stops: readonly (readonly string[])[], period: PeriodKey, loneMinutes?: ReadonlySet<number>): number | null {
  let most: number | null = null, notSaved = 0;
  for (const group of stops) {
    const lone = new Set(rows.flatMap(p => group.flatMap(id => p.stopLoneDepartures?.[id] ?? [])).filter(m => loneMinutes?.has(m)));
    const count = rowBusesHere(rows, group.slice(0, 1), period, lone, group);
    const unknown = count == null && !savedBusesHere(rows, group, period) && rows.some(p => group.some(id => typeof p.stopPeriodHeadways?.[id]?.[period] === 'number'));
    if (unknown) return MIN_SCHEDULE_DEPARTURES;
    if (count == null) continue;
    most = Math.max(most ?? 0, count);
    if (!savedBusesHere(rows, group, period)) notSaved = totalDepartures([notSaved, count]);
  }
  return most == null ? null : Math.max(most, notSaved > 0 ? totalDepartures([savedBusesHere(rows, stops.flat(), period)?.[2] ?? 0, notSaved]) : 0);
}

/** 1 or 2 buses with each one's own hour, as a row that already gave trips says it: NJ Transit 1 to Exchange Place at 2178, weekday evening, "2 trips from 8–9 PM and 10–11 PM". */
const hoursOf = ([first, last, count]: StopPeriodEdge, period: PeriodKey, word: string): string => {
  const hours = [first, last].slice(0, count).map(m => Math.floor(m / 60));
  return tripsByHourWords(Object.fromEntries(hours.map(h => [h, hours.filter(x => x === h).length])), period, word);
};

/**
 * The buses of rows that have no line on the card, each sign's counted as mostBusesHere counts a row's: none where they only end or
 * let people off (Pace 411 to its garage at 411v0005, weekday PM peak).
 */
export function unshownBusesHere(rows: readonly ShapeProperties[], stops: readonly (readonly string[])[], period: PeriodKey): number {
  const bySign = new Map<string, ShapeProperties[]>();
  const ids = stops.flat();
  for (const p of rows) (bySign.get(p.headsign ?? '') ?? bySign.set(p.headsign ?? '', []).get(p.headsign ?? '')!).push(p);
  return totalDepartures([...bySign.values()].map(own => {
    const lone = new Set(own.flatMap(p => ids.flatMap(id => p.stopLoneDepartures?.[id] ?? [])));
    return Math.max(mostBusesHere(own, stops, period, lone) ?? 0, savedBusesHere(own, ids, period)?.[2] ?? 0);
  }));
}

/** "every N min from X" or "until X", with no other wait named. */
const isPlainEdge = (edge: PeriodEdge | undefined): edge is PeriodEdge => edgeHasTimes(edge) && edge.before == null && edge.then == null;

/**
 * Whether the row's wait comes off: 1 or 2 of its buses leave here. Two keep it where it has a "from" or "until" time and is their own
 * wait (CIV-4873, Ryan, 2026-12-09, "1"). With none leaving, or none saved, the row stays as it is (CIV-7449).
 */
export function tooFewForWait(saved: StopPeriodEdge | null, published: number | null, wordsEdge: PeriodEdge | undefined): saved is StopPeriodEdge {
  if (!saved || saved[2] >= MIN_SCHEDULE_DEPARTURES || (published ?? 0) >= MIN_SCHEDULE_DEPARTURES) return false;
  return !(saved[2] === 2 && isPlainEdge(wordsEdge) && Math.abs(wordsEdge.every - (saved[1] - saved[0])) <= TWO_BUS_WAIT_TOLERANCE_MIN);
}

/** The row with no wait: its trips and their hours, `trips` where given, else as it had them (tripsText). The route's own line at the stop still reads the row as it was. */
export function withoutWait<B extends StopBranch>(row: B, trips?: string): B {
  const { periodText: _words, estimatedMinutes: _estimated, rangeLow: _low, poolsWithWords: _pools, wordsAddTime: _adds, ...rest } = row;
  return { ...rest, rowHeadway: null, ownTripsAtStop: true, lineRow: row, ...(trips ? { tripsText: trips } : {}) } as unknown as B;
}

/** Each stop's station by id. */
export type StationOfStop = ReadonlyMap<string, string>;

/** Each stop point's station. */
export function stationsOfPoints(features: readonly GeoJSON.Feature[]): StationOfStop {
  return new Map(features.flatMap(({ properties: p }) => (p?.stopId != null && p.parentStation && p.parentStation !== p.stopId ? [[String(p.stopId), String(p.parentStation)] as const] : [])));
}

/** The card's stops, with every platform of a station that is one of them: its buses are saved at the platform they leave from (WMATA Silver at Rosslyn, STN_C05). */
export function withPlatforms(stopIds: ReadonlySet<string>, stations: StationOfStop): ReadonlySet<string> {
  return new Set([...stopIds, ...[...stations].flatMap(([id, station]) => (stopIds.has(station) ? [id] : []))]);
}

/** The row's lone buses in the period at platforms the card doesn't list itself, without the ones saved or counted there already. */
function loneAtPlatforms(rows: readonly ShapeProperties[], cardStops: ReadonlySet<string>, listed: ReadonlySet<string>, period: PeriodKey): number[] {
  const ids = [...cardStops], there = ids.filter(id => !listed.has(id)), known = new Set(rows.flatMap(p => ids.flatMap(id => [...p.stopLoneInOwn?.[id] ?? [], ...(p.stopFewBuses?.[id]?.[period] ?? []).map(bus => bus.minute % MINUTES_PER_DAY)])));
  const listedLone = new Set(rows.flatMap(p => [...listed].flatMap(id => p.stopLoneDepartures?.[id] ?? [])));
  return [...new Set(rows.flatMap(p => there.flatMap(id => p.stopLoneDepartures?.[id] ?? [])))].filter(m => !known.has(m) && !known.has(Math.floor(m) % MINUTES_PER_DAY) && !listedLone.has(m) && loneEdgeRange(period, new Set([m])) != null);
}

/** The card's stops to count buses at, a station first and then its platforms on the card: its count holds theirs. */
export function stopsCountedOnce(stopIds: ReadonlySet<string>, stations: StationOfStop): string[][] {
  const on = (id: string) => { const station = stations.get(id); return station != null && stopIds.has(station) ? station : null; };
  return [...stopIds].filter(id => !on(id)).map(id => [id, ...[...stopIds].filter(other => on(other) === id)]);
}

/**
 * CIV-7593: last of all, whatever gave a row its words: where only 1 or 2 of its buses leave here in the period it gives its trips and hours,
 * no wait. Never overnight, whose number is the route's Night Service one (CIV-1764).
 */
export function dropWaitsOfFewBuses<B extends StopBranch & { dirKey: string; headsign: string | null; wordsEdge?: PeriodEdge; offPace?: readonly unknown[] }>(routeMap: ReadonlyMap<string, { agencySlug: string; branches: Map<string, B> }>, c: { layers: Record<string, GeoJSON.FeatureCollection>; siblingIdsByAgency: Record<string, Set<string>>; stationsByAgency?: Record<string, StationOfStop>; directionFeaturesByKey: Map<string, ShapeProperties[]>; lone: Map<string, { minutes: Set<number> }>; period: TimePeriod }): void {
  const { period } = c, noNumberWord = noNumberRowLabel({ nightView: false });
  if (period === 'all' || period === 'overnight') return;
  const stopsBySlug = new Map<string, { cardStops: ReadonlySet<string>; stops: string[][] }>();
  const readStops = (slug: string) => {
    const stations = c.stationsByAgency?.[slug] ?? stationsOfPoints(c.layers[slug].features), cardStops = withPlatforms(c.siblingIdsByAgency[slug], stations);
    return { cardStops, stops: stopsCountedOnce(cardStops, stations) };
  };
  for (const entry of routeMap.values()) {
    const shown = new Set([...entry.branches.values()].map(b => `${b.dirKey}::${b.headsign ?? ''}`));
    for (const [key, b] of entry.branches) {
      // A row whose number or change of pace was already left out (CIV-7588, CIV-7605) still takes its buses' own hours: NJ Transit 73 to East Orange at 27295, weekday midday, 12:27 PM.
      const alreadyOut = !!(b.waitLeftOut || b.startsLate || b.offPace);
      if (b.periodText === noNumberWord || (!alreadyOut && !b.periodText && stopRowHeadway(b, period) == null)) continue;
      const slug = entry.agencySlug;
      const rows = (c.directionFeaturesByKey.get(b.dirKey) ?? []).filter(p => (p.headsign ?? '') === (b.headsign ?? ''));
      const { cardStops, stops } = stopsBySlug.get(slug) ?? stopsBySlug.set(slug, readStops(slug)).get(slug)!;
      const saved = savedBusesHere(rows, cardStops, period as PeriodKey);
      if (!saved || untimedBusesHere(rows, cardStops, period as PeriodKey)) continue;
      // A lone bus listed only at a platform of the station, never among the card's own (Rock Region 13 to River Cities at 1_12575, Sunday PM peak: 3:39 and a lone 4:28).
      const atPlatforms = loneAtPlatforms(rows, cardStops, c.siblingIdsByAgency[slug], period as PeriodKey);
      const published = mostBusesHere(rows, stops, period as PeriodKey, new Set([...c.lone.get(`${b.dirKey}::${b.headsign ?? ''}`)?.minutes ?? [], ...atPlatforms]));
      if (!tooFewForWait(saved, published, b.periodText ? b.wordsEdge : undefined)) continue;
      // Buses under a sign that has no line on this card count with the ones that do, as the build counts a place with no line at the stop (CapMetro 7
      // at stop 553, weekday late: 1 bus says "William Cannon SB" and 3 the same place misspelt, so "1 trip" would hide three).
      const unshown = (c.directionFeaturesByKey.get(b.dirKey) ?? []).filter(p => !shown.has(`${b.dirKey}::${p.headsign ?? ''}`));
      if (totalDepartures([saved[2], unshownBusesHere(unshown, stops, period as PeriodKey)]) >= MIN_SCHEDULE_DEPARTURES) continue;
      // The words the row had count the same buses, or a lone trip more; where they hold fewer, they missed one.
      const row = withoutWait(b, saved[2] >= (published ?? 0) || atPlatforms.length ? keptRowWords(rows[0], period, noNumberWord, saved, atPlatforms) : undefined);
      // Words that count 3 or more trips say the number has its buses (LA Metro 62 to Civic Center / Ibex beside stop 13597: 4 trips).
      if (parseInt(row.tripsText ?? '', 10) >= MIN_SCHEDULE_DEPARTURES) continue;
      entry.branches.set(key, alreadyOut && !b.periodText && stopRowHeadway(b, period) == null ? { ...b, tripsText: saved[2] <= 2 && saved[2] >= (published ?? 0) && !atPlatforms.length ? hoursOf(saved, period, noNumberWord) : row.tripsText } : row);
    }
  }
}
