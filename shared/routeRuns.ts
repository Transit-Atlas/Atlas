/** The hours a route runs, read from its published rows (moved here from scripts/build/build-agency-page-summaries.ts, CIV-1840, so a Worker can import it). */
import { TIME_PERIODS } from './config';
import { SPARKLINE_HOURS, isHourInPeriod } from './rules/periods';
import type { RouteDepartureSpan } from './routeProperties';
import type { AgencyPageRoute } from './agencyPages';
import { allStretches } from './measuringStop';
import { onlyLetsOffInPeriod } from './onDemandRoute';
import { boardingFirst, boardingLast, headwayInHour, type BoardingReading, type WithBoardings, type WithHours, type WithStretches } from './routeReadingFields';
import { totalDepartures } from './combinedService';
import { COLUMN_OF_PERIOD } from './agencyPages/types';


type StretchHours = { departuresByHour?: Record<string, number> | null; span?: RouteDepartureSpan | null };

/**
 * CIV-1605, CIV-1611: the weekday hours a route runs, its exact first and last times, and the exact ends of each break
 * inside its day. Read from each direction's stretches (stretchMeta main and tails) and rows: the hours with departures at
 * their reference stops, and their spans, the same times the period edges are read from. An end any list can't give
 * exactly is left out; a break end it can't give is put at the hour's edge on the break's side, so the bar never shows
 * service that isn't there. A release built before spans were published falls back to the rows' own departuresByHour,
 * with an exact end only where a period edge falls in that first or last hour, and no bar when the day has a break (its
 * ends aren't known). Null when the data has no per-hour departures.
 */
/** The trips a route's rows run in a period, from their departures by hour (GTFS hours, so 25 is 1 AM). */
export function departuresInPeriod(rows: ReadonlyArray<{ departuresByHour?: Record<string, number> | null }>, period: string): number {
  const p = TIME_PERIODS.find(t => t.key === period);
  if (!p) return 0;
  return departuresInHours(rows, h => h >= p.startHour && h < p.endHour);
}

/** CIV-4518: the one reader of departuresByHour's hour keys; each period count says only which hours it keeps. */
function departuresInHours(rows: ReadonlyArray<{ departuresByHour?: Record<string, number> | null }>, keep: (hour: number) => boolean): number {
  return totalDepartures(rows.flatMap(row => Object.entries(row.departuresByHour ?? {})
    .filter(([h]) => keep(+h)).map(([, c]) => c)));
}

/**
 * #2146: the same count with each hour read as isHourInPeriod reads it, so a row keying its early departures as clock hours
 * (5, not 29) counts them in Overnight (CTA Brown Line weekday at Kimball: 26:1, 28:2, 5:4 read 3, now 7). The MCP's period figure uses it;
 * departuresInPeriod (no card caller) keeps the literal reading.
 */
export function departuresInPeriodClockHours(rows: ReadonlyArray<{ departuresByHour?: Record<string, number> | null }>, period: string, lastBoarding?: number): number {
  if (!TIME_PERIODS.some(t => t.key === period)) return 0;
  // #2190: the hours after the route's last boarding (routeRuns' last) are a trip on its way to the reference stops, not
  // service a rider can board, the same cut routeRuns makes for the bar (Caltrain Express weekday: last boarding 6:22 PM,
  // two end-stop arrivals at 7:2x read "some trips (2)" in Evening).
  // CIV-6219 (Atlas-Internal#1884): those trips count in the part of the day the last boarding is in, where riders board them,
  // never in none (NYC FX weekday: trains at 4:26 and 4:58 PM pass the reference stop after 5, and PM peak read "no service").
  const lastHour = lastBoarding != null ? Math.floor(lastBoarding / 60) : null;
  return departuresInHours(rows, h => isHourInPeriod(lastHour != null && h > lastHour ? lastHour : h, period));
}

const tripsByPeriod = new WeakMap<object, Map<string, number>>();

/** CIV-7748: one row's trips in a period from its trips by hour, counted once and kept with them: the card asks for the same count many times a row. */
export function tripsInPeriod(byHour: Record<string, number> | null | undefined, period: string): number {
  if (!byHour) return 0;
  let kept = tripsByPeriod.get(byHour);
  if (!kept) tripsByPeriod.set(byHour, kept = new Map());
  let trips = kept.get(period);
  if (trips === undefined) kept.set(period, trips = departuresInPeriodClockHours([{ departuresByHour: byHour }], period));
  return trips;
}

/**
 * CIV-7749: whether a route has a trip in a period, for a list that has no wait for it: the trips Atlas Studio counts there, or, on a row with no
 * hours of its own, a trip that runs alone on its pattern (stopLoneDepartures). Overnight keeps its own rule; a route riders book has its trips and no wait, so it reads as its card does (CIV-8259).
 */
export function hasTripInPeriod(all: ReadonlyArray<Parameters<typeof routeRuns>[0][number] & Parameters<typeof onlyLetsOffInPeriod>[0] & { stopLoneDepartures?: Record<string, number[]> | null }>, period: string): boolean {
  if (period === 'overnight') return false;
  const rows = all.filter(row => !onlyLetsOffInPeriod(row, period));
  if (departuresInPeriodClockHours(rows, period, routeRuns(rows, undefined, 'all')?.last) > 0) return true;
  return rows.some(row => !Object.keys(row.departuresByHour ?? {}).length && Object.values(row.stopLoneDepartures ?? {}).flat().some(m => isHourInPeriod(Math.floor(m / 60), period)));
}

/**
 * CIV-6987: a row's own trips in a period, wherever the card reads the row. At the map's stop the row carries its stretch's hours, and its own
 * are kept beside them (ownDeparturesByHour, readCardAtMapStop).
 */
export function ownTripsInPeriod(row: { departuresByHour?: Record<string, number> | null; ownDeparturesByHour?: Record<string, number> | null }, period: string): number {
  return tripsInPeriod(row.ownDeparturesByHour ?? row.departuresByHour, period);
}

/** The Night Service verdict: a route runs through the night when any of its rows runs its Overnight period (routeRunsByPeriod). */
export function runsAllNight(rows: ReadonlyArray<{ routeRunsByPeriod?: Partial<Record<string, boolean>> | null }>): boolean {
  return rows.some(p => p.routeRunsByPeriod?.overnight === true);
}

/**
 * #1867 (Ryan, option 1: "If a route runs 24/7 then should it say that"): whether every hour of Atlas's day (the
 * sparkline's 24 hours, 5 AM to 5 AM) has service in every direction: a departure counted in that hour, or a regular
 * wait read in it (the hours after midnight are often only the latter).
 */
export function runsEveryHour(rows: ReadonlyArray<{ directionId?: unknown; departuresByHour?: Record<string, number> | null } & WithHours>): boolean {
  if (rows.length === 0) return false;
  const byDirection = new Map<unknown, typeof rows[number][]>();
  for (const row of rows) byDirection.set(row.directionId ?? null, [...(byDirection.get(row.directionId ?? null) ?? []), row]);
  const runsIn = (row: typeof rows[number], h: number) => (row.departuresByHour?.[h] ?? 0) > 0 || headwayInHour(row, h) != null;
  return [...byDirection.values()].every(dir => SPARKLINE_HOURS.every(h => dir.some(row => runsIn(row, h))));
}

/**
 * When a route runs on weekdays. `hours`: each service-day hour (can pass 24) with a departure at any of its directions' and
 * branches' reference stops (the published departuresByHour). `first`/`last`: the exact first and last times (minutes after
 * midnight), only where the data has them (a period edge in the first or last hour). CIV-2229: with published trip starts,
 * `first` is where trips start (first boarding) and `hours` begins at its hour; `last` stays at the reference stops. Read by
 * the MCP (the agency page's hours column that first used it is gone, CIV-3531).
 */
export interface RouteRunHours { hours: number[]; first?: number; last?: number; /** Each break inside the day: [last departure before, first after], exact or widened to the hour, never narrowed. */ gaps?: Array<[number, number]> }

export function routeRuns(
  rows: ReadonlyArray<{ departuresByHour?: Record<string, number> | null; departureSpan?: RouteDepartureSpan | null; routeRunsByPeriod?: Partial<Record<string, boolean>> | null } & WithBoardings & WithStretches<StretchHours>>,
  edge: AgencyPageRoute['edge'],
  /** CIV-4165: 'full' (the first and last bus a rider sees: full-route buses, at their first stop); 'all' counts short trips too (#2190's trip-count cut). */
  boardings: BoardingReading = 'full',
): RouteRunHours | null {
  // Every list a route's hours are read from: each row's own (departuresByHour with departureSpan) and its stretches'.
  const lists: StretchHours[] = rows.flatMap(p => [
    { departuresByHour: p.departuresByHour, span: p.departureSpan },
    ...allStretches(p),
  ]).filter((s): s is StretchHours => !!s && Object.values(s.departuresByHour ?? {}).some(n => n > 0));
  if (lists.length > 0 && lists.every(s => s.span)) {
    const hoursOf = (s: StretchHours) => new Set(Object.entries(s.departuresByHour ?? {}).filter(([, n]) => n > 0).map(([h]) => Number(h)));
    const listHours = lists.map(hoursOf);
    let sorted = [...new Set(listHours.flatMap(h => [...h]))].sort((a, b) => a - b);
    const inHour = (t: number | undefined, h: number) => t != null && Math.floor(t / 60) === h ? t : undefined;
    const firsts = lists.map(s => s.span!.first);
    const lasts = lists.map(s => s.span!.last);
    let first = firsts.every(t => t != null) ? Math.min(...(firsts as number[])) : undefined;
    let last = lasts.every(t => t != null) ? Math.max(...(lasts as number[])) : undefined;
    // CIV-2229 (#1772, Ryan "1"): the first time is read where trips start (each trip's first stop), when a rider can first
    // board, not at the reference stops. Only when every row that gives
    // the bar a list (its own or a stretch's) has it; a trip before the day window (null) leaves the first out. A reference
    // stop's departure earlier than every counted start (a list holding trips the starts don't) stays the first.
    const hasList = (s: StretchHours | null | undefined) => !!s && Object.values(s.departuresByHour ?? {}).some(n => n > 0);
    const listRows = rows.filter(p => hasList(p) || allStretches(p).some(hasList));
    const firstBoardings = listRows.map(p => boardingFirst(p, boardings));
    // #1791: the last time is read where trips start too: the last boarding of the day's trips, none where a row has none (a
    // trip after the window, or a day that runs on into the night). Data without the field keeps the reference stops' last.
    const lastBoardings = listRows.map(p => boardingLast(p, boardings));
    let lastBoardingHour: number | undefined;
    // A route that runs through the night (the Night Service verdict, routeRunsByPeriod's Overnight) has no last boarding:
    // its last trip before the morning isn't one (CTA 9, AC Transit 800).
    const allNight = runsAllNight(rows);
    if (allNight && lastBoardings.some(t => t !== undefined)) last = undefined;
    else if (lastBoardings.length > 0 && lastBoardings.every(t => t !== undefined)) {
      // A row with none of its own (its only trips leave before the day window, or it has no trips that day) doesn't hide
      // the others' last boarding (b-line 50: one 4:50 AM trip one way, the last boarding 3:40 PM the other way).
      const known = lastBoardings.filter((t): t is number => t != null);
      last = known.length > 0 ? Math.max(...known) : undefined;
      // The bar ends at the last boarding: the hours after it are a trip on its way, not service a rider can board. A last
      // boarding in an hour no list counts (a trip that leaves after the reference stops' last, or reaches them in a later
      // hour) ends the bar there, after a break.
      if (last != null) {
        const hi = Math.floor(last / 60);
        sorted = sorted.filter(h => h <= hi);
        if (sorted[sorted.length - 1] !== hi) { sorted.push(hi); lastBoardingHour = hi; }
      }
    }
    if (firstBoardings.length > 0 && firstBoardings.every(t => t !== undefined)) {
      const start = firstBoardings.every(t => t != null) ? Math.min(...(firstBoardings as number[])) : undefined;
      // CIV-4165 (Ryan, 2026-12-07, picked 1): the first bus is the first full-route bus at its first stop, so a reference stop's
      // earlier departure (a short trip) no longer moves it; data without the full-route field keeps the earlier of the two.
      const fullRead = boardings === 'full' && listRows.every(p => p.fullTripFirst !== undefined);
      // CIV-6737 (Atlas-Internal#2013): where only some rows have the field, a reference stop's earlier departure is a trip no
      // row's first bus counts, seen partway along: its start is given, never the time it passes (Union City 8 read 7:48 AM for
      // its 7:31 AM trip).
      const allStarts = listRows.map(p => boardingFirst(p, 'all'));
      const seenEarlier = first != null && start != null && !fullRead && first < start ? first : null;
      const itsStart = seenEarlier != null && allStarts.every(t => t != null) ? Math.min(...(allStarts as number[])) : null;
      first = start == null ? undefined : seenEarlier != null ? Math.min(seenEarlier, itsStart ?? seenEarlier) : start;
      // The bar starts at the first boarding: the hours before the reference stops' first hour are service on the way
      // there, not a break.
      const lo = first != null ? Math.floor(first / 60) : undefined;
      if (lo != null && sorted.length > 0 && lo < sorted[0]) sorted = [...Array.from({ length: sorted[0] - lo }, (_, i) => lo + i), ...sorted];
    }
    // One break per run of empty hours: from the latest departure before it to the earliest after it, over every list.
    const gaps: Array<[number, number]> = [];
    for (let i = 1; i < sorted.length; i++) {
      const [before, after] = [sorted[i - 1], sorted[i]];
      if (after === before + 1) continue;
      // A list without an exact end there falls back to any departure it names in that hour, else the hour's edge:
      // either way the break is drawn wider, never narrower.
      const known = (s: StretchHours, h: number) => [s.span!.first, s.span!.last, ...(s.span!.gaps ?? []).flat()].filter((t): t is number => inHour(t, h) != null);
      const starts = lists.flatMap((s, k) => listHours[k].has(before)
        ? [[s.span!.last, ...(s.span!.gaps ?? []).map(g => g[0])].map(t => inHour(t, before)).find(t => t != null) ?? Math.max(before * 60, ...known(s, before))] : []);
      const ends = lists.flatMap((s, k) => listHours[k].has(after)
        ? [[s.span!.first, ...(s.span!.gaps ?? []).map(g => g[1])].map(t => inHour(t, after)).find(t => t != null) ?? Math.min(after * 60 + 60, ...known(s, after))] : []);
      // #1791: a bar ended at a last boarding no list counts: the break ends at that boarding.
      if (after === lastBoardingHour && ends.length === 0 && last != null) ends.push(last);
      gaps.push([Math.max(...starts), Math.min(...ends)]);
    }
    // CIV-4985 (Atlas-Internal #1540): a break's ends are read where trips start too, as first and last are. A row whose first
    // boarding falls inside a break ends it there (West Coast Express: eastbound leaves Waterfront at 3:50 PM, first seen at
    // the reference stops at 4:19, so the break read "8:40 AM-4:19 PM"), and a row's last boarding inside one starts it there.
    const inGap = (t: number | null | undefined, g: [number, number]): t is number => t != null && t > g[0] && t < g[1];
    for (const g of gaps) {
      const restarts = firstBoardings.filter(t => inGap(t, g));
      if (restarts.length) g[1] = Math.min(...restarts);
      // #1890: a row seen at its reference stops when the break ends (or after) got there on a trip that left by its last
      // boarding, so that boarding ends the break (Roam 8X eastbound: the 10:40 PM trip passes at 10:47, and the break read
      // "10:40-10:47 PM"). Only a row not seen again starts the break at its last boarding.
      const seenAfter = (p: typeof rows[number]) => [p.departureSpan, ...allStretches(p).map(x => (x as StretchHours | null)?.span)].some(x => x?.last != null && x.last >= g[1]);
      const leftInside = listRows.flatMap((p, k) => (inGap(lastBoardings[k], g) ? [{ t: lastBoardings[k] as number, ends: seenAfter(p) }] : []));
      const ends = leftInside.filter(x => x.ends).map(x => x.t);
      const stops = leftInside.filter(x => !x.ends && (!ends.length || x.t < Math.min(...ends))).map(x => x.t);
      if (ends.length) g[1] = Math.min(...ends);
      if (stops.length) g[0] = Math.max(...stops);
    }
    // Each end must sit in the first or last hour with departures, or it isn't the same fact.
    return {
      hours: sorted,
      ...(first != null && Math.floor(first / 60) === sorted[0] ? { first } : {}),
      ...(last != null && Math.floor(last / 60) === sorted[sorted.length - 1] ? { last } : {}),
      ...(gaps.length ? { gaps } : {}),
    };
  }
  const hours = new Set<number>();
  for (const p of rows) for (const [h, n] of Object.entries(p.departuresByHour ?? {})) if (n > 0) hours.add(Number(h));
  if (hours.size === 0) return null;
  const sorted = [...hours].sort((a, b) => a - b);
  // Without spans a break's ends aren't known, and drawing it to the hour would show service that isn't there.
  if (sorted.some((h, i) => i > 0 && h > sorted[i - 1] + 1)) return null;
  const columnAt = (hour: number) => {
    const period = TIME_PERIODS.find(t => hour >= t.startHour && hour < t.endHour);
    return period ? COLUMN_OF_PERIOD[period.key] : undefined;
  };
  const firstHour = sorted[0];
  const lastHour = sorted[sorted.length - 1];
  const from = edge?.[columnAt(firstHour) ?? 'am']?.from;
  const until = edge?.[columnAt(lastHour) ?? 'am']?.until;
  return {
    hours: sorted,
    ...(columnAt(firstHour) && from != null && Math.floor(from / 60) === firstHour ? { first: from } : {}),
    ...(columnAt(lastHour) && until != null && Math.floor(until / 60) === lastHour ? { last: until } : {}),
  };
}
