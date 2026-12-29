/**
 * CIV-7015, CIV-7017 (Atlas-Internal#2184; Strategy, 2026-12-23): each stop gives its own longest wait, and the line's never stands in
 * for it. stop_frequency gave a typical wait and a count, so answers borrowed another stop's gap or said Atlas has none (Tracy A at Ace
 * Hardware, weekday 3-7 PM: 30 min). Read for each destination row in each part of the day from the departures at the stop, from the
 * published timetable. The wait before the first bus and after the last never counts.
 * Strategy, 2026-12-25: none where it is shorter than the row's own figure, since a usual wait can't be longer than the longest one, and
 * a row left with a figure and no longest wait is said so once, so another stop's isn't used instead.
 */
import { stopMatchText } from '../shared/stopNameText';
import { PERIOD_KEYS, PERIOD_MINUTES, periodWithHours } from '../shared/config';
import { clockTime } from '../shared/timeText';
import { EDGE_GAP_ALLOWANCE_MINUTES } from '../shared/rules/frequency';
import { MINUTES_PER_DAY } from '../shared/rules/periods';
import { nightStartsAfter } from '../shared/nightStarts';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { serviceClockMinutes } from './atlasData/serviceSpan';
import { departureMerge, longestWaitIn, onPeriodClock, type DirectionTrip } from './tripData';

interface Destination { towards?: string | null; direction?: number; periods?: Record<string, string> }
interface StopRoute { route: string; destinations: readonly unknown[]; allDestinations?: Record<string, string> }
type Sides = ReadonlyArray<{ trips?: readonly DirectionTrip[] }>;

/** The minutes in a row's own figure for a part of the day ("Every 45 min from …"; a range's longer end), where it has one. */
const figureIn = (words: string | undefined): number | undefined => {
  const found = /^Every ([\d.]+)(?:\u2013([\d.]+))?/.exec(words ?? '');
  return found ? Number(found[2] ?? found[1]) : undefined;
};

/** The trips a row's own words count for a part of the day ("3 trips from 3–7 PM"), where they count them. */
const tripsIn = (words: string | undefined): number | undefined => {
  const found = /^(\d+) trips?\b/.exec(words ?? '');
  return found ? Number(found[1]) : undefined;
};

/** A sign's place without its path ("Kennedy via Mount Dennis" is Kennedy). */
const placeOf = (text: string): string => text.split(/\s+via\s+/i)[0];

/** The wait in one part of the day, in words, where all the trips leave from one side of the street or platform: two sides are two places to wait. */
function waitIn(sides: readonly (readonly DirectionTrip[])[], key: (typeof PERIOD_KEYS)[number], figure: string | undefined): string | undefined {
  const leaving = sides.filter(s => s.length), { start, end } = PERIOD_MINUTES[key];
  if (leaving.length !== 1) return undefined;
  const starts = leaving[0].map(t => onPeriodClock(t.start)), { trips, departures } = departureMerge(starts, start, end), counted = tripsIn(figure);
  if (counted != null && counted !== trips && counted !== departures) return undefined;
  // A gap that may be the night break is named as that, by CIV-7296's rule (TTC 168: 2:09 to 5:56 AM).
  const { longestWaitMinutes, longestWaitBetween, nightBreak } = longestWaitIn(starts, start, end, figure);
  if (nightBreak) return nightBreak;
  if (!longestWaitMinutes || longestWaitMinutes < (figureIn(figure) ?? 0)) return undefined;
  // Two trips have one wait, never called the longest (CIV-7296; Strategy, 2026-12-27).
  // Where the longest is the wait to the first bus after these hours, the two are not that far apart.
  const inside = starts.filter(t => t >= start && t < end), apart = Math.round(Math.max(...inside) - Math.min(...inside));
  return departures === 2 && apart === longestWaitMinutes ? MCP_ANSWER_NOTES.twoTripsApart(MCP_ANSWER_NOTES.tripsOrDepartures(trips, departures), longestWaitMinutes) : MCP_ANSWER_NOTES.stopLongestWait(longestWaitMinutes, longestWaitBetween!);
}
/**
 * The longest wait in each of these parts of the day. `readings`: the trips that could be the row's, each as the stop's sides. Where the timetable's
 * signs leave more than one, a wait is given only where every reading that fits the row's own trip count has the same one: Bettendorf 1 said
 * "3 trips" beside "2 trips, 60 min apart". `figures`: the row's own words for each part of the day.
 */
function waitsOf(readings: ReadonlyArray<readonly (readonly DirectionTrip[])[]>, labels: Iterable<string>, figures: Record<string, string> = {}): Record<string, string> {
  const wanted = new Set(labels), out: Record<string, string> = {};
  for (const key of PERIOD_KEYS) {
    const label = periodWithHours(key), figure = figures[label], counted = tripsIn(figure);
    if (!wanted.has(label)) continue;
    const { start, end } = PERIOD_MINUTES[key];
    const fits = readings.filter(sides => counted == null || sides.some(s => { const m = departureMerge(s.map(t => onPeriodClock(t.start)), start, end); return m.trips === counted || m.departures === counted; }));
    const said = new Set(fits.map(sides => waitIn(sides, key, figure)));
    const [only] = said;
    if (said.size === 1 && only) out[label] = only;
  }
  return out;
}

/**
 * CIV-7811: a row's words from its own first bus at the stop, or to its last, where its day starts or ends there inside the part of the day
 * and the words run to the part's own end: TTC 373 at 8693 on Saturday read "Every 30 min from 2 AM to 6 AM", and its last bus leaves at
 * 4:35. CIV-7468's rule for a route's line, read at the stop. Words stay where the next bus still comes within the wait and the settled
 * allowance (a route that runs all night), and where the readings give different times.
 * `nights`: on a weekend, each reading's starts on that day's own night (nightsOf). From 2 to 6 AM both the figure and the end are the day's own file's.
 */
function wordsToOwnEnds(readings: Reading[], words: Record<string, string>, nights?: number[][] | null): Record<string, string> {
  const agreed = (days: ReadonlyArray<ReturnType<typeof nightOf>>) => { const known = days.filter(d => d != null); return known[0] && known.every(d => d!.first === known[0]!.first && d!.last === known[0]!.last) ? known[0] : null; };
  const own = agreed(readings.map(r => nightOf(startsOf(r).map(onPeriodClock)))), late = nights ? agreed(nights.map(at => nightOf(at.map(onPeriodClock)))) : own;
  const out = { ...words };
  for (const key of PERIOD_KEYS) {
    const day = key === 'late' ? late : own;
    if (!day) continue;
    const { first, last, gap } = day;
    const label = periodWithHours(key), said = words[label], every = figureIn(said), { start, end } = PERIOD_MINUTES[key];
    const starts = first > start && first < end, stops = last > start && last < end;
    // Both inside one part of the day: buses run at each end of it, with the night between.
    if (every == null || said.includes(';') || gap <= every + EDGE_GAP_ALLOWANCE_MINUTES || (starts && stops && last < first)) continue;
    const from = ` from ${clockTime(start)} `, to = ` to ${clockTime(end)}`;
    // The words' own start or end can be another bus's (GO 33, "every 38 min from 5:40 PM" with this row's last at 5:35), so a start past
    // the end, or an end less than one wait after the start, stays the part's.
    const clock = (words: string, at: RegExp) => { const m = serviceClockMinutes(at.exec(words)?.[1] ?? ''); return m == null ? null : m < start - 1 ? m + MINUTES_PER_DAY : m; };
    const ends = clock(said, / to (\d{1,2}(?::\d{2})? [AP]M)$/);
    if (starts && ends != null && first < ends) out[label] = said.replace(from, ` from ${clockTime(first)} `);
    const begins = clock(out[label], / from (\d{1,2}(?::\d{2})? [AP]M) to /);
    if (stops && out[label].endsWith(to) && begins != null && last - begins >= every) out[label] = `${out[label].slice(0, -to.length)} to ${clockTime(last)}`;
  }
  return out;
}

/** The trips that could be a row's, each side of the stop apart. */
type Reading = readonly (readonly DirectionTrip[])[];
const startsOf = (r: Reading): number[] => r.flat().map(t => t.start);

/**
 * A weekend day's starts at the stop for each reading of a row: the buses from midnight to 2 AM are this night's, from the next day's file, and never the night
 * before's (CTA 47 at 4607 on Saturday: 1:22 AM, not Friday night's 1:20). CIV-7752's one rule says which those are, from every bus that way, since one sign's
 * alone can miss a night (CTA 79 at 2754: no "Wentworth" bus runs late on Friday). Empty lists where it can't tell, so the words stay.
 */
function nightsOf(way: { own: Reading; before: Reading; next: Reading }, readingsOf: (all: Reading) => Reading[]): number[][] {
  const starts = startsOf(way.own), before = nightStartsAfter(startsOf(way.before), starts), night = before && nightStartsAfter(starts.filter(t => !before.includes(t + MINUTES_PER_DAY)), startsOf(way.next));
  const next = readingsOf(way.next);
  return readingsOf(way.own).map((r, i) => (night ? [...startsOf(r).filter(t => !before!.includes(t + MINUTES_PER_DAY)), ...startsOf(next[i]).map(t => t + MINUTES_PER_DAY).filter(t => night.includes(t))] : []));
}

/** The longest gap round the clock in these times: the bus before it is the day's last and the one after it the first (TTC 506's first is at 5:29 AM, before the 6 AM the parts of the day start at). */
function nightOf(at: readonly number[]): { first: number; last: number; gap: number } | null {
  const times = [...new Set(at)].sort((x, y) => x - y);
  if (times.length < 2) return null;
  return times.map((last, i) => { const first = times[(i + 1) % times.length]; return { first, last, gap: first - last + (i + 1 === times.length ? MINUTES_PER_DAY : 0) }; }).reduce((x, y) => (y.gap > x.gap ? y : x));
}

/** Whether words run from the part of the day's own start or to its own end. */
function runsWhole(words: string, label: string): boolean {
  const key = PERIOD_KEYS.find(k => periodWithHours(k) === label);
  return key != null && (words.includes(` from ${clockTime(PERIOD_MINUTES[key].start)} `) || words.endsWith(` to ${clockTime(PERIOD_MINUTES[key].end)}`));
}

/** Whether a row with a figure is left with no longest wait: a destination's, or every destination together's (one row alone in a part of the day says it for both). */
function lacksWait(routes: readonly StopRoute[]): boolean {
  const lacks = (words: Record<string, string> | undefined, waits: Record<string, string> | undefined) =>
    Object.entries(words ?? {}).some(([label, text]) => figureIn(text) != null && waits?.[label] == null);
  return routes.some(r => {
    const rows = r.destinations as ReadonlyArray<Destination & { longestWaits?: Record<string, string> }>;
    const together = Object.fromEntries(Object.entries(r.allDestinations ?? {}).filter(([label]) => rows.filter(row => row.periods?.[label] != null).length !== 1));
    return rows.some(row => lacks(row.periods, row.longestWaits)) || lacks(together, (r as { allDestinationsLongestWaits?: Record<string, string> }).allDestinationsLongestWaits);
  });
}

/** `nights`: on a Saturday or Sunday, the stop's departures the day before and the day after. `timetableRoutes`: the timetable's name for each route on the card (timetableRouteNames). A row whose trips can't be told from another's gets no longest wait. */
export function withStopLongestWaits<T extends { routes?: StopRoute[] }>(card: T, departures: Sides | null, timetableRoutes: ReadonlyMap<string, string> | null, nights?: { before: Sides | null; next: Sides | null } | null): T & { longestWaitsNote?: string; noLongestWaitNote?: string } {
  if (!card.routes) return card;
  let any = false;
  const add = (waits: Record<string, string>) => { if (!Object.keys(waits).length) return {}; any = true; return { longestWaits: waits }; };
  const routes = card.routes.map(r => {
    const name = timetableRoutes?.get(r.route);
    if (!departures || name == null) return r;
    const sidesOf = (given: Sides | null) => (given ?? []).map(d => (d.trips ?? []).filter(t => t.route === name)), sides = sidesOf(departures);
    const around = nights && { before: sidesOf(nights.before), next: sidesOf(nights.next) };
    const rows = r.destinations as readonly Destination[];
    const destinations = rows.map(row => {
      const mine = sides.map(s => s.filter(t => t.direction === row.direction)), text = stopMatchText(row.towards ?? '');
      const onlyRow = rows.filter(x => x.direction === row.direction).length === 1, alone = onlyRow && new Set(mine.flat().map(t => stopMatchText(t.towards)).filter(Boolean)).size <= 1;
      // The next day can have buses that way to another place, which don't end this row's night (CTA 82 at 11179 on Sunday), so a night is always read by sign too.
      const ofWay = (all: Reading): Reading => all.map(x => x.filter(t => t.direction === row.direction));
      const readingsOf = (all: Reading, bySign = !alone): Reading[] => {
        const way = ofWay(all), signed = way.map(x => x.filter(t => text && stopMatchText(t.towards) === text));
        // Buses to the same place by another path can be the row's or not (TTC 334 to Kennedy, Sunday 6-9 AM: 73 min, with three signed "Kennedy via Mount Dennis" in it).
        return !bySign ? [way] : onlyRow ? [signed, way] : [signed, way.map(x => x.filter(t => text && placeOf(stopMatchText(t.towards)) === placeOf(text)))];
      };
      // A trip whose sign names no place could be any row's: where there are several, none gets a wait that may have skipped it (PVPTA's Silver, 4:52 PM).
      if (!alone && mine.flat().some(t => !stopMatchText(t.towards))) return row;
      const readings = readingsOf(sides);
      return { ...row, ...(row.periods ? { periods: wordsToOwnEnds(readings, row.periods, around && nightsOf({ own: ofWay(sides), before: ofWay(around.before), next: ofWay(around.next) }, all => readingsOf(all, true))) } : {}), ...add(waitsOf(readings, Object.keys(row.periods ?? {}), row.periods)) };
    });
    // Every destination together, where the card says the route's own line or two rows run (River Valley 76: 120 and 180 apart by destination, a bus
    // every 60 together), and only where they all go one way.
    // Not where one row has that part of the day and every trip then goes to one place: that row's own, said twice.
    const shared = PERIOD_KEYS.flatMap(k => {
      const label = periodWithHours(k), own = rows.filter(row => row.periods?.[label] != null).length;
      const places = new Set(sides.flat().filter(t => { const at = onPeriodClock(t.start); return at >= PERIOD_MINUTES[k].start && at < PERIOD_MINUTES[k].end; }).map(t => stopMatchText(t.towards)));
      return own > 1 || (r.allDestinations?.[label] != null && !(own === 1 && places.size === 1)) ? [label] : [];
    });
    // A timetable that doesn't say which way its trips go can't show they go one way (the saved answers' timetables of December 11).
    const ways = [...new Set(sides.flat().map(t => t.direction))], oneWay = ways.length === 1 && ways[0] != null;
    const together = oneWay ? waitsOf([sides], shared, r.allDestinations) : {};
    if (Object.keys(together).length) any = true;
    const all = r.allDestinations, cut = all && oneWay ? wordsToOwnEnds([sides], all, around && nightsOf({ own: sides, ...around }, all => [all])) : all;
    // A row that keeps the part's own start or end, since its buses can't be told apart, is never outside the line for them all (Hamilton 35 at 356261, "via Garth").
    const allDestinations = cut && Object.fromEntries(Object.entries(cut).map(([label, words]) => [label, words !== all![label] && destinations.some((row, i) => rows[i].periods?.[label] && row.periods?.[label] === rows[i].periods![label] && figureIn(row.periods![label]) != null && runsWhole(row.periods![label], label)) ? all![label] : words]));
    return { ...r, destinations, ...(allDestinations ? { allDestinations } : {}), ...(Object.keys(together).length ? { allDestinationsLongestWaits: together } : {}) };
  });
  return {
    ...card, routes,
    ...(any ? { longestWaitsNote: MCP_ANSWER_NOTES.stopLongestWaits } : {}),
    ...(lacksWait(routes) ? { noLongestWaitNote: MCP_ANSWER_NOTES.stopNoLongestWait } : {}),
  };
}
