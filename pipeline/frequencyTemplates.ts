import { totalDepartures } from '../shared/combinedService.js';
import {
  expandFrequencyWindow,
  expandTripFrequencyWindows,
  isSingleTripFrequencyWindow,
  parseFrequencyWindow,
  SINGLE_TRIP_WINDOW_MAX_DEPARTURES,
  SINGLE_TRIP_WINDOW_SPAN_TOLERANCE_MIN,
  t2m,
  type FrequencyWindow,
} from './transit-utils.js';


/**
 * Return offsets for the repeated departures described by one frequencies.txt row.
 *
 * Per GTFS, start_time/end_time bound when trips start, so departures are
 * generated while `generated < end`. Some exporters (TransLoc, e.g. Coast RTA)
 * instead write one row per scheduled trip: the window is exactly that trip's
 * run time and headway_secs is a meaningless value below it, so the literal
 * expansion invents a second departure just before the window ends (#702).
 * When `tripSpanMinutes` is given and the row is one scheduled trip
 * (isSingleTripFrequencyWindow in transit-utils), only that trip is returned.
 * Long windows (genuine all-day frequency blocks, even when the exporter
 * stretched stop_times to the window) still expand normally.
 */
export function expandFrequencyOffsets(
  firstTripDeparture: number,
  start: number,
  end: number,
  headwayMinutes: number,
  tripSpanMinutes?: number,
  tripFrequencyRowCount?: number,
): number[] {
  if (!Number.isFinite(firstTripDeparture)) return [];
  return expandFrequencyWindow({ start, end, headwayMinutes }, tripSpanMinutes, tripFrequencyRowCount)
    .map(generated => generated - firstTripDeparture);
}

/**
 * True when a frequencies.txt row is one scheduled trip written as a window
 * (#702, #706). Delegates to the shared rule in transit-utils
 * (isSingleTripFrequencyWindow), so the #711 timetable-repeat exemption below
 * and the expansion itself (expandFrequencyWindow) always agree on which rows
 * are single trips, including the #706 single-row layover allowance.
 */
export function isSingleTripWindow(window: FrequencyWindow, tripSpanMinutes?: number, tripFrequencyRowCount?: number): boolean {
  if (!(window.headwayMinutes > 0) || window.end <= window.start) return false;
  const departures = Math.ceil((window.end - window.start) / window.headwayMinutes);
  return isSingleTripFrequencyWindow(window.end - window.start, departures, tripSpanMinutes, tripFrequencyRowCount);
}

/**
 * TransLoc block exports write one frequency trip per vehicle block, timed
 * only at its first stop (the block's start) and last stop (the block's end),
 * with the stops between untimed: waco TL-56 05:00 ... 19:15 across 26 stops
 * with a 05:00-19:15 window every 2807 s, clemson-cat Gold 07:00 ... 18:07.
 * The last stop's time is not one run's offset, so adding each generated
 * departure to it put that stop's service 14 hours late, and since the last
 * stop is the route terminal, the route showed only evening and overnight
 * service (#722).
 *
 * Recognised by that exact signature: exactly two timed stops, the first and
 * last in stop_sequence order, matching the earliest window start and latest
 * window end, with more departures than a single-trip row (#702) has.
 */
export function isStretchedBlockTrip(
  tripStops: ReadonlyArray<{ stop_sequence?: string | number; departure_time?: string; arrival_time?: string }>,
  windows: readonly FrequencyWindow[],
): boolean {
  if (tripStops.length < 2 || windows.length === 0) return false;
  const ordered = [...tripStops].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
  const timeOf = (st: { departure_time?: string; arrival_time?: string }) => t2m(st.departure_time || st.arrival_time || '');
  const timed = ordered.filter(st => timeOf(st) !== null);
  if (timed.length !== 2 || timed[0] !== ordered[0] || timed[1] !== ordered[ordered.length - 1]) return false;
  const first = timeOf(timed[0])!;
  const last = timeOf(timed[1])!;
  const start = Math.min(...windows.map(window => window.start));
  const end = Math.max(...windows.map(window => window.end));
  const departures = totalDepartures(windows.map(window => (window.headwayMinutes > 0 && window.end > window.start ? Math.ceil((window.end - window.start) / window.headwayMinutes) : 0)));
  return departures > SINGLE_TRIP_WINDOW_MAX_DEPARTURES
    && Math.abs(first - start) <= SINGLE_TRIP_WINDOW_SPAN_TOLERANCE_MIN
    && Math.abs(last - end) <= SINGLE_TRIP_WINDOW_SPAN_TOLERANCE_MIN;
}

/**
 * Departures per frequency trip, used to pick the representative weekday. Same
 * rule as the route and stop levels: single-trip windows count once and
 * overlapping rows dedupe, so phantom departures cannot sway which weekday is
 * picked (#723). Trips with no valid window are absent.
 */
export function frequencyDepartureCounts(
  frequencies: ReadonlyArray<{ trip_id: string; start_time: string; end_time: string; headway_secs: string | number }> | undefined,
  stopTimes: ReadonlyArray<{ trip_id: string; arrival_time?: string; departure_time?: string }> | undefined,
): Map<string, number> {
  const windowsByTripId = new Map<string, FrequencyWindow[]>();
  for (const frequency of frequencies ?? []) {
    const window = parseFrequencyWindow(frequency);
    if (!window) continue;
    const rows = windowsByTripId.get(frequency.trip_id) ?? [];
    rows.push(window);
    windowsByTripId.set(frequency.trip_id, rows);
  }
  const spanBounds = new Map<string, [number, number]>();
  if (windowsByTripId.size > 0) {
    for (const st of stopTimes ?? []) {
      if (!windowsByTripId.has(st.trip_id)) continue;
      const mins = t2m(st.departure_time || st.arrival_time || '');
      if (mins === null) continue;
      const bounds = spanBounds.get(st.trip_id);
      if (!bounds) spanBounds.set(st.trip_id, [mins, mins]);
      else { bounds[0] = Math.min(bounds[0], mins); bounds[1] = Math.max(bounds[1], mins); }
    }
  }
  const counts = new Map<string, number>();
  for (const [tripId, windows] of windowsByTripId) {
    const bounds = spanBounds.get(tripId);
    const count = expandTripFrequencyWindows(windows, bounds ? bounds[1] - bounds[0] : undefined).length;
    if (count > 0) counts.set(tripId, count);
  }
  return counts;
}

/**
 * Offsets for every frequencies.txt row of one trip, with overlapping rows
 * deduplicated (#711): a departure generated by a later row inside an earlier
 * row's window is dropped, so two window sets describing the same hours (uga
 * M Milledge has 07:00-18:30 twice) do not stack. Back-to-back and
 * after-midnight rows (18:30-25:00 then 01:00-02:30) do not overlap and still
 * expand in full. Rows on different trips are not touched: two vehicles with
 * offset windows (terrebonne-parish 21) are real combined service.
 */
export function expandTripFrequencyOffsets(
  firstTripDeparture: number,
  windows: readonly FrequencyWindow[],
  tripSpanMinutes?: number,
): number[] {
  if (!Number.isFinite(firstTripDeparture)) return [];
  return expandTripFrequencyWindows(windows, tripSpanMinutes).map(generated => generated - firstTripDeparture);
}

/** Departures this close (minutes) from different template trips are one departure. */
const COINCIDENT_DEPARTURE_TOLERANCE_MIN = 1;

/**
 * Offsets kept for each template trip of one route, service, direction and
 * stop pattern, once departures that coincide with an earlier trip's are
 * dropped (#711).
 *
 * TransLoc block exports write one frequency trip per vehicle block, and a
 * block that takes over mid-day can restart on top of another block's cycle:
 * clemson-cat Gold_03 starts at 13:45, 0.7 min after Gold_01's 13:44 pass, and
 * both repeat every 1213 s, so every afternoon departure is listed twice and
 * the stop headway drops to 1. Riders see one bus, so a departure within
 * COINCIDENT_DEPARTURE_TOLERANCE_MIN of one already kept (earlier trip in file
 * order wins) is dropped. Offset vehicles (Gold_02 15 min behind Gold_01,
 * terrebonne-parish 21's 7 min) are real extra service and stay.
 */
export function dropCoincidentTemplateDepartures(
  templates: ReadonlyArray<{ first: number; offsets: readonly number[] }>,
): number[][] {
  const kept: number[] = [];
  return templates.map(({ first, offsets }) => {
    const own = offsets.filter(offset => !kept.some(start => Math.abs(start - (first + offset)) <= COINCIDENT_DEPARTURE_TOLERANCE_MIN));
    kept.push(...own.map(offset => first + offset));
    return own;
  });
}

/**
 * Share of a pattern's generated frequency departures that same-pattern
 * scheduled trips must account for before its templates count as a repeat of
 * the timetable.
 */
const TIMETABLE_REPEAT_MIN_SHARE = 0.5;

/**
 * Frequency windows that repeat a timetable the feed also lists as ordinary
 * trips, so their generated departures must not be added again (#711).
 *
 * uga writes a 00:00 template with frequency windows next to the full
 * timetable for the same route and stop pattern (M Milledge: 37 same-pattern
 * scheduled trips plus a template that expands to about 33 more), so counting
 * both stacks every departure. `templates` and `scheduledStartMinutes` must be
 * for one route, service, direction and stop pattern.
 *
 * Two tests, both needed:
 * - Pattern level: same-pattern scheduled starts inside the template windows
 *   must reach half of the departures the templates generate. A few scheduled
 *   extras inside a genuine frequency block (terrebonne-parish 21: 1 start in
 *   a 2-departure window, ~40 generated overall) leave every window expanded.
 * - Window level: only windows that contain at least one same-pattern
 *   scheduled start are dropped. A window the timetable never reaches (say an
 *   evening-only frequency block after a daytime timetable) keeps its service.
 *
 * Window density alone cannot replace the pattern test: uga L's morning
 * windows hold 0.33 scheduled starts per generated departure, below
 * terrebonne's 0.5, yet they repeat the timetable.
 */
export function windowsRepeatedByTimetable(
  templates: ReadonlyArray<{ windows: readonly FrequencyWindow[]; departures: number }>,
  scheduledStartMinutes: readonly number[],
): Set<FrequencyWindow> {
  const repeated = new Set<FrequencyWindow>();
  const generated = totalDepartures(templates.map(template => template.departures));
  if (generated === 0 || scheduledStartMinutes.length === 0) return repeated;
  const inWindow = (minute: number, window: FrequencyWindow) => minute >= window.start && minute < window.end;
  const inside = scheduledStartMinutes.filter(minute =>
    templates.some(template => template.windows.some(window => inWindow(minute, window)))).length;
  if (inside < generated * TIMETABLE_REPEAT_MIN_SHARE) return repeated;
  for (const template of templates) {
    for (const window of template.windows) {
      if (scheduledStartMinutes.some(minute => inWindow(minute, window))) repeated.add(window);
    }
  }
  return repeated;
}

export const CHAINED_TRIP_MAX_LAYOVER_MIN = 10;

/**
 * Stop times where a bus ends one trip and the same block continues from that stop on the next
 * trip of the same service, route and direction within 10 minutes (#341). Keyed
 * trip|stop|stop_sequence of the ending trip's last stop; the value says whether the continuing
 * trip keeps the headsign. Trips without a block_id, hand-overs between different blocks, and
 * layovers over 10 minutes are not chained.
 */
export function findChainedTripEnds(
  trips: ReadonlyArray<{ trip_id: string; route_id: string; service_id: string; block_id?: string; direction_id?: string; trip_headsign?: string }>,
  stopTimesByTripId: ReadonlyMap<string, ReadonlyArray<{ stop_id: string; stop_sequence: string | number; arrival_time?: string; departure_time?: string }> | undefined>,
  firstDepartureByTripId: ReadonlyMap<string, number>,
): Map<string, boolean> {
  const chained = new Map<string, boolean>();
  const tripsByBlock = new Map<string, Array<(typeof trips)[number]>>();
  for (const trip of trips) {
    const block = trip.block_id?.trim();
    if (!block || !firstDepartureByTripId.has(trip.trip_id)) continue;
    const key = `${block}::${trip.service_id}`;
    const list = tripsByBlock.get(key) ?? [];
    list.push(trip);
    tripsByBlock.set(key, list);
  }
  const endpoints = (tripId: string) => {
    const ordered = [...(stopTimesByTripId.get(tripId) ?? [])]
      .sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    return { first: ordered[0], last: ordered[ordered.length - 1] };
  };
  for (const list of tripsByBlock.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => firstDepartureByTripId.get(a.trip_id)! - firstDepartureByTripId.get(b.trip_id)!);
    for (let i = 0; i + 1 < list.length; i++) {
      const ending = list[i], next = list[i + 1];
      if (ending.route_id !== next.route_id || (ending.direction_id ?? '') !== (next.direction_id ?? '')) continue;
      const a = endpoints(ending.trip_id).last, b = endpoints(next.trip_id).first;
      if (!a || !b || a.stop_id !== b.stop_id) continue;
      const arrive = t2m(a.arrival_time || a.departure_time || ''), leave = t2m(b.departure_time || b.arrival_time || '');
      if (arrive === null || leave === null || leave < arrive || leave - arrive > CHAINED_TRIP_MAX_LAYOVER_MIN) continue;
      chained.set(`${ending.trip_id}|${a.stop_id}|${a.stop_sequence}`,
        (ending.trip_headsign ?? '').trim() === (next.trip_headsign ?? '').trim());
    }
  }
  return chained;
}

/**
 * A trip's stop_times in stop_sequence order, keeping only its first visit to
 * each stop. Loop and out-and-back trips pass the same stop twice; counting both
 * visits interleaves two departures per trip and halves the headway (#712,
 * same rule as the stop_times pass, AI-121).
 */
// Sorted by stop_sequence here, while the stop_times pass walks file order.
// GTFS does not require stop_times.txt to be sorted, so stop_sequence is the
// correct order; the stop_times pass is shared by every agency and is left as
// it is (feeds in practice write each trip in sequence order, so the two agree).
export function firstVisitStopTimes<T extends { stop_id: string; stop_sequence?: string | number }>(tripStops: readonly T[]): T[] {
  const ordered = [...tripStops].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
  const seen = new Set<string>();
  const out: T[] = [];
  for (const st of ordered) {
    if (seen.has(st.stop_id)) continue;
    seen.add(st.stop_id);
    out.push(st);
  }
  return out;
}

/** A trip runs a drawn line when it serves at least two thirds of the line's stops (the branch pool's test). */
export function servesMostOfLine(servedStops: number, lineStops: number): boolean {
  return servedStops * 3 >= lineStops * 2;
}

/**
 * CIV-2233 (#1776; Ryan, 2026-11-26, option 1: "Count every trip of the row, wherever it ends"): a row's trip count
 * is read at its end stop, so a trip that ends without reaching it was counted nowhere (RTD FreeRide toward Union
 * Station: 41 of 296 weekday trips end at Union Station Loop). Per row of one route, direction and day, how many trips
 * reach no row's end stop but run most of that row's line; each such trip goes to the one row it covers best (ties:
 * the first). A trip that reaches any row's end stop is already in that row's count and is left alone, which keeps
 * the CIV-1069 rule that a row never takes another pattern's trips. `trips` holds each trip's stops (with parents).
 */
export function offEndTripsPerRow(rowStops: ReadonlyArray<readonly string[]>, trips: Iterable<ReadonlySet<string>>): number[] {
  return offEndTripRows(rowStops, trips).map(list => list.length);
}

/**
 * CIV-5487 (#1701): offEndTripsPerRow's assignment, listing each row's trips (as given) instead of counting them, so the
 * same trips that raise a row's day count reach its hour counts and span (offEndTimesPerRow).
 */
export function offEndTripRows<T extends ReadonlySet<string>>(rowStops: ReadonlyArray<readonly string[]>, trips: Iterable<T>): T[][] {
  const added: T[][] = rowStops.map(() => []);
  const lines = rowStops.map(order => [...new Set(order)]);
  const ends = new Set(rowStops.filter(order => order.length > 0).map(order => order[order.length - 1]));
  for (const served of trips) {
    if ([...ends].some(id => served.has(id))) continue;
    let best = -1;
    let bestShare = 0;
    lines.forEach((line, i) => {
      if (line.length === 0) return;
      const hit = line.filter(id => served.has(id)).length;
      const share = hit / line.length;
      if (servesMostOfLine(hit, line.length) && share > bestShare) { best = i; bestShare = share; }
    });
    if (best >= 0) added[best].push(served);
  }
  return added;
}

/**
 * CIV-5487 (#1701), accuracy first (Ryan, 2026-12-09): the off-end trips offEndTripsPerRow adds to a row's day count, each
 * read at the last of the row's stops it serves, so they count in the row's hours and span as well. RTL 98 Parent's
 * 23:06 skips the row's end stop: its day count read 9 while its hours held 8 and no 11 PM trip. `times` maps each
 * trip's stops (with parents) to its minutes there.
 */
export function offEndTimesPerRow(rowStops: ReadonlyArray<readonly string[]>, trips: ReadonlyArray<ReadonlyMap<string, number>>): number[][] {
  const served = trips.map(at => Object.assign(new Set(at.keys()), { at }));
  return offEndTripRows(rowStops, served).map((list, i) => list.flatMap(({ at }) => {
    const last = [...rowStops[i]].reverse().find(id => at.has(id));
    return last == null ? [] : [at.get(last)!];
  }));
}

/**
 * CIV-3154 (#1929), under CIV-2233's rule (Ryan, 2026-11-26: "Count every trip of the row, wherever it ends"): when a
 * route, direction and day has only one row, every trip of the group with the row's headsign that runs most of that
 * row's line is the row's own (a trip under another headsign is left out, as it may be a pattern Atlas doesn't draw), so its trip count is never lower than the number of those trips (distinct start times, as countDayDepartures
 * reads distinct times). The end-stop list the count reads drops trips that skip stops near the end (Danville VA North
 * Main: 7 of 17 weekday loops skip Squire Armory and Social Security, so the row read 11). Only the count: the hour
 * counts, span and every frequency value keep reading the end stop (the off-end trips above reach the hours and span, CIV-5487). Rows that share a group are left alone, since a
 * trip there may belong to a sibling (CIV-1069). `trips` holds each trip's stops (with parents) and its first time.
 */
export function loneRowTripCount(rowStops: readonly string[], trips: Iterable<{ served: ReadonlySet<string>; start: number }>): number {
  const line = [...new Set(rowStops)];
  if (line.length === 0) return 0;
  const starts = new Set<number>();
  for (const { served, start } of trips) {
    if (servesMostOfLine(line.filter(id => served.has(id)).length, line.length)) starts.add(start);
  }
  return starts.size;
}
