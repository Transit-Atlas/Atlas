/**
 * CIV-7356: which stops of a route its night buses serve, so a route whose night grade holds on only part of the line is marked
 * "Overnight service on part of the route" and drawn only there. The grade itself is read at one stop (stretchNight.ts); nothing
 * here changes it.
 *
 * Strategy's rule (December 26): take the buses that give the route its grade, at the stop where it is read. A stop has night
 * service if the ones that also serve that stop still pass the same grade, or if the stop's own buses pass it. The first test is
 * read at the grade's own stop, so a stop 20 minutes down the line with the same buses never fails on the clock alone.
 */
import { NIGHT_GRADES, rowNightGrade, type NightServiceFrequency } from '../shared/nightService.js';
import type { GeoJsonFeature } from './geojson-types.js';
import { directionNightVerdict, gradedNightStretches, stretchNight } from './stretchNight.js';
import type { DirectionStretches, NextMorning, Stretch } from './tripSets.js';

/** Two stops in a row is the smallest piece of a route the Night Service view draws, so one stop alone never splits a line. */
export const NIGHT_PART_MIN_STOPS = 2;

/** Whether a next morning's bus that leaves `refStop` at `minutes` also serves `stop`. `next` is the morning's place in Stretch.nextDays. */
export type NextMorningServes = (next: number, refStop: string, minutes: number, stop: string) => boolean;

/** Whether the direction's night buses serve `stop` at `gap` (see the file's rule). null: no trip of the direction serves it, that day or the next morning. */
export function nightStopServed(d: DirectionStretches, gap: number, stop: string, morningServes: NextMorningServes): boolean | null {
  const at = d.timesAtStop;
  if (!at) return null;
  const here = at(stop);
  // A stop only the next morning's buses call at is one the night buses pass by (YRT 77 on Centre Street, whose first Sunday-night bus is at
  // 4:13 AM). A station's own id has calls of the day itself, but no trip counted under it, so nothing is said of it.
  if (here.tripCount === 0) return d.calledThatDay?.(stop) === false && d.nextDaysAt?.(stop).some(next => next !== 'own' && next.times.length > 0) ? false : null;
  if (directionNightVerdict(d, gap) === 'fail') return false;
  const alone: Stretch = { kind: 'main', stops: [stop], refStop: stop, lengthKm: 0, ...here, handover: d.handoverAt?.(stop), nextDays: d.nextDaysAt?.(stop) };
  if (stretchNight(alone, gap) === true) return true;
  return gradedNightStretches(d, gap).some(graded => {
    const both = new Set([...(here.countedTrips ?? [])].filter(id => graded.countedTrips?.has(id) ?? true));
    const read = at(graded.refStop, false, both);
    const nextDays = graded.nextDays?.map((next, i): NextMorning => (next === 'own' ? next
      : { ...next, times: next.times.filter(t => morningServes(i, graded.refStop, t, stop)) }));
    return stretchNight({ ...graded, ...read, nextDays }, gap) === true;
  });
}

/**
 * The stops of one drawn line that have night service, given each stop's answer in travel order. A stop no trip counts at (null: a
 * station's own id) goes with the stop before it, and fewer than NIGHT_PART_MIN_STOPS unserved stops in a row are kept, so the line
 * isn't cut at them. `gap`: whether a longer run is left out.
 */
export function nightPart(stops: readonly string[], served: readonly (boolean | null)[]): { stops: string[]; gap: boolean } {
  const known = served.flatMap((s, i) => (s == null ? [] : [i]));
  const out = new Set<number>();
  for (let from = 0; from < known.length;) {
    if (served[known[from]] === true) { from++; continue; }
    let to = from;
    while (to < known.length && served[known[to]] === false) to++;
    if (to - from >= NIGHT_PART_MIN_STOPS) for (let k = from; k < to; k++) out.add(known[k]);
    from = to;
  }
  const kept: string[] = [];
  let last = known.length > 0 && !out.has(known[0]);
  stops.forEach((stop, i) => {
    if (served[i] != null) last = !out.has(i);
    if (last) kept.push(stop);
  });
  return { stops: kept, gap: out.size > 0 };
}

type Visits = ReadonlyMap<string, readonly { stopId: string; minutes: number }[]>;
/** From this minute on a next morning's bus can't decide a night (its gap from 5 AM is over every grade), so its trip isn't looked up. */
export const NIGHT_MORNING_END_MIN = 7 * 60;

/** morningServes over each next morning's trips, looked up once a stop. `mornings` follows Stretch.nextDays' order. */
export function createMorningServes(mornings: readonly (Visits | undefined)[]): NextMorningServes {
  const byRef = new Map<string, Map<number, Set<string>>>();
  return (next, refStop, minutes, stop) => {
    if (minutes >= NIGHT_MORNING_END_MIN) return true;
    const key = `${next}|${refStop}`;
    let at = byRef.get(key);
    if (!at) {
      at = new Map();
      for (const visits of mornings[next]?.values() ?? []) for (const ref of visits) {
        if (ref.stopId !== refStop) continue;
        const stops = at.get(ref.minutes) ?? new Set<string>();
        for (const v of visits) stops.add(v.stopId);
        at.set(ref.minutes, stops);
      }
      byRef.set(key, at);
    }
    return at.get(minutes)?.has(stop) === true;
  };
}

type Slot = { shortName: string; dirId: string | number; day: string };
/**
 * Stamps a route-day whose night buses leave out a run of stops on any row.
 * nightServiceStops: each lit row's stops by grade, for every grade the row passes, where the route's own (strictest) grade or every
 * 90 leaves some out, so the view at every 30 draws only what runs every 30. nightServicePartOfRoute, the card's words: only where
 * the stops left out pass no grade, not even every 90 (TTC 354's end does pass it, so the whole route has night buses).
 * nightServiceLine: the stops and positions to cut a line by on a row with no stopOrder.
 * Which rows are lit, and at which grade, is settled before this and never changed.
 */
export function stampNightPart(features: readonly GeoJsonFeature[], ctx: {
  slotOf: (feature: GeoJsonFeature) => Slot | null;
  /** A row's stops along its line, for a row published with no stopOrder (an RTC 103 bus to Decatur & Rome): its line is drawn all the same. */
  shapeStopsOf: (feature: GeoJsonFeature) => ReadonlyArray<{ stopId: string; t: number }>;
  stretchesOf: (key: string) => DirectionStretches | undefined;
  morningsOf: (slot: Slot) => readonly (Visits | undefined)[];
}): void {
  const routeDays = new Map<string, Array<{ feature: GeoJsonFeature; slot: Slot }>>();
  for (const feature of features) {
    const slot = ctx.slotOf(feature);
    if (!slot) continue;
    delete feature.properties.nightServicePartOfRoute;
    delete feature.properties.nightServiceStops;
    delete feature.properties.nightServiceLine;
    const key = `${slot.shortName}::${slot.day}`;
    routeDays.set(key, [...(routeDays.get(key) ?? []), { feature, slot }]);
  }
  for (const rows of routeDays.values()) {
    const grades = rows.map(r => rowNightGrade(r.feature.properties)).filter((g): g is NightServiceFrequency => g != null);
    if (grades.length === 0) continue;
    const grade = Math.min(...grades) as NightServiceFrequency;
    const readers = new Map<string, (stop: string, gap: number) => boolean | null>();
    const readerOf = (slot: Slot) => {
      const key = `${slot.shortName}::${slot.dirId}::${slot.day}`;
      let read = readers.get(key);
      if (!read) {
        const d = ctx.stretchesOf(key), serves = createMorningServes(ctx.morningsOf(slot)), memo = new Map<string, boolean | null>();
        read = (stop, gap) => {
          const k = `${gap}|${stop}`;
          if (!memo.has(k)) memo.set(k, d ? nightStopServed(d, gap, stop, serves) : null);
          return memo.get(k)!;
        };
        readers.set(key, read);
      }
      return read;
    };
    const partAt = ({ feature, slot }: (typeof rows)[number], gap: number) => {
      const stops = (feature.properties.stopOrder as string[] | undefined) ?? ctx.shapeStopsOf(feature).map(s => s.stopId), read = readerOf(slot);
      return nightPart(stops, stops.map(stop => read(stop, gap)));
    };
    const noNightBuses = rows.some(row => partAt(row, NIGHT_GRADES[NIGHT_GRADES.length - 1]).gap);
    if (!noNightBuses && !rows.some(row => partAt(row, grade).gap)) continue;
    for (const row of rows) {
      const own = rowNightGrade(row.feature.properties);
      if (own == null) continue;
      if (noNightBuses) row.feature.properties.nightServicePartOfRoute = true;
      row.feature.properties.nightServiceStops = Object.fromEntries(NIGHT_GRADES.filter(g => g >= own).map(g => [g, partAt(row, g).stops]));
      if (row.feature.properties.stopOrder) continue;
      const line = ctx.shapeStopsOf(row.feature);
      row.feature.properties.nightServiceLine = { stops: line.map(s => s.stopId), positions: line.map(s => Math.round(s.t * 10000) / 10000) };
    }
  }
}
