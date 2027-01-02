/**
 * CIV-7187, EXPECTED SIDE: every expected count, hour and wait comes only from the timetable, never from app code.
 * Does a route card line agree with the timetable? Reads only the card's words (words.ts), this check's own GTFS
 * reading (gtfs.ts) and the shared period and tier constants.
 *
 * What a line claims, and the stop it is read at:
 * - "every N min": the typical (median) wait between buses that can be boarded at the row's measuring stop, over the part of
 *   the day, or over the hours its "from" / "until" names. With no such words, service covers the whole part of the day.
 * - "from T" / "until T" / "At T, then": a bus boards at that time there, the first or the last of the part of the day.
 * - "N trips from A–B": that many buses board there, inside those hours. On a card with no rows, that many trips run
 *   each way (read first stop to last).
 * - A wait with no gap named: no wait is more than twice it.
 * - "with one G min gap": the longest wait there is G.
 * - "Irregular": the buses there do not come evenly through the whole part of the day.
 * - "no trips" (the whole card): no trip of the route starts in the part of the day.
 *
 * The allowances below are the check's own, not a rule of the app's.
 */
import { MINUTES_PER_DAY, PERIOD_MINUTES, type PeriodKey } from '../../../shared/rules/periods';
import { PUBLIC_TIER_MAXES } from '../../../shared/rules/frequency';
import { publicTierIndex as band } from '../../../shared/publicTierIndex';
import { dayOfWeek, type Departure, type Feed } from './gtfs';
import { readWords, type Claim } from './words';

export interface CardLine {
  day: string;
  period: PeriodKey;
  /** As the published files name them. */
  routeId: string;
  route: string;
  directionId: number | null;
  /** A destination row, the Shared stretch line, or the card's own "no trips". */
  line: 'row' | 'shared' | 'card';
  label: string;
  headsign: string | null;
  words: string;
  stop: string | null;
  /** The stops its card reads, the opened one first, where that is more than one (a station's platforms, CIV-7684). */
  cardStops?: string[];
  /** The stop is the row's own stretch's, so no bus of the row there is a finding, not a gap in the check. */
  ownStop: boolean;
  /** The direction shows this one line, so every bus of the direction at the stop is its bus. */
  alone: boolean;
  /** A stop card's row (CIV-7307): it names a stop and no direction. */
  stopCard?: true;
  /** Other published route ids under the line's number, which the card shows as one route. */
  sameNumber?: string[];
}

/** Allowances: a wait may differ by the larger of 2 minutes and a fifth; a clock time by 2 minutes (3 where interpolated). */
export const WAIT_ALLOWANCE_MIN = 2, WAIT_ALLOWANCE_SHARE = 0.2, TIME_ALLOWANCE_MIN = 2, ESTIMATED_TIME_ALLOWANCE_MIN = 3;
/** A start or end the words don't name: no bus for more than this many of the claimed waits. */
export const UNSAID_EDGE_WAITS = 2;
/** How far ahead of the release's date a day type's timetables are looked for. */
export const DATE_WINDOW_DAYS = 56;

const near = (wait: number, low: number, high: number) =>
  wait >= low - Math.max(WAIT_ALLOWANCE_MIN, low * WAIT_ALLOWANCE_SHARE) && wait <= high + Math.max(WAIT_ALLOWANCE_MIN, high * WAIT_ALLOWANCE_SHARE);
export const middleWait = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const gapsOf = (times: number[]) => times.slice(1).map((t, i) => t - times[i]);

/** `all` and `inPart` are the minutes buses come, each once, for waits; `trips` is one per bus of the part, for counts: two to
 * different destinations in one minute are two trips. */
export interface Times { all: number[]; inPart: number[]; trips: number[]; estimated: boolean }

/** The part of the day's departure minutes; after midnight counts on either way of writing it. */
export function partTimes(departures: readonly Departure[], period: PeriodKey): Times {
  const { start, end } = PERIOD_MINUTES[period];
  const buses = new Map<string, number>();
  for (const d of departures) {
    let min = Math.round(d.min);
    if (end > MINUTES_PER_DAY && min < end - MINUTES_PER_DAY) min += MINUTES_PER_DAY;
    buses.set(`${min}|${d.headsign}|${d.lastStopName}`, min);
  }
  const sorted = [...buses.values()].sort((a, b) => a - b);
  const all = [...new Set(sorted)];
  const inside = (t: number) => t >= start && t < end;
  return { all, inPart: all.filter(inside), trips: sorted.filter(inside), estimated: departures.some(d => d.estimated) };
}

export interface Fault { cause: string; found: string }

/** The buses before the "from" time, or from the "until" time on: the parts a "then" claim is about. */
function thenParts(claim: Claim, times: Times, period: PeriodKey): { every: number; part: number[] }[] {
  if (claim.kind !== 'every') return [];
  const { allow, onPartClock } = clockFor(times, period);
  const out: { every: number; part: number[] }[] = [];
  const { from, until } = claim;
  if (claim.beforeEvery != null && from != null) out.push({ every: claim.beforeEvery, part: times.inPart.filter(t => t < onPartClock(from) + allow) });
  if (claim.thenEvery != null && until) out.push({ every: claim.thenEvery, part: times.inPart.filter(t => t >= onPartClock(until.from) - allow) });
  return out;
}

/** Why a claim no fault was found in still hasn't been shown right: too few buses to judge it by. */
export function unjudged(claim: Claim, times: Times, period: PeriodKey): string | null {
  if (claim.kind === 'irregular' && times.inPart.length < 3) return 'too few buses to judge "Irregular"';
  return thenParts(claim, times, period).some(p => p.part.length < 2) ? 'too few buses to judge the "then" part' : null;
}

export function clockFor(times: Times, period: PeriodKey) {
  const { start, end } = PERIOD_MINUTES[period];
  const allow = times.estimated ? ESTIMATED_TIME_ALLOWANCE_MIN : TIME_ALLOWANCE_MIN;
  return { start, end, allow, onPartClock: (t: number) => (t < start && t + MINUTES_PER_DAY < end + allow ? t + MINUTES_PER_DAY : t) };
}

/** A card with no rows that says it runs: trips each way, read first stop to last since it names no stop. */
function cardTripsFault(claim: Extract<Claim, { kind: 'trips' }>, trips: readonly { min: number; end: number; dir: string }[], period: PeriodKey): Fault | null {
  const { start, end } = PERIOD_MINUTES[period];
  const shifted = (end > MINUTES_PER_DAY ? [0, MINUTES_PER_DAY] : [0]).flatMap(m => trips.map(s => ({ dir: s.dir, min: s.min + m, end: s.end + m })));
  const running = shifted.filter(s => s.min < end && s.end >= start);
  if (!running.length) return { cause: 'says the route runs where no trip does', found: 'no trips' };
  // A span's hours on the part of the day's clock: "11 PM–1 AM" ends past midnight, "1–2 AM" starts past it.
  const spans = claim.spans.map(s => {
    const from = s.from < start && s.from + MINUTES_PER_DAY < end ? s.from + MINUTES_PER_DAY : s.from;
    const to = from + ((s.to - s.from + MINUTES_PER_DAY) % MINUTES_PER_DAY);
    return { from: from - TIME_ALLOWANCE_MIN, to: to + TIME_ALLOWANCE_MIN };
  });
  const meets = (s: { min: number; end: number }, span: { from: number; to: number }) => s.min <= span.to && s.end >= span.from;
  let fault: Fault | null = null;
  // The words hold if either direction bears them out: a bus boards inside the part only while its trip runs in it.
  for (const dir of new Set(running.map(s => s.dir))) {
    const mine = running.filter(s => s.dir === dir);
    const whole = mine.filter(s => s.min >= start && s.end < end);
    if (claim.count != null && (claim.count < whole.length || claim.count > mine.length)) {
      fault = { cause: claim.count > mine.length ? 'the line counts more trips than run' : 'the line counts fewer trips than run', found: `${mine.length} trips` };
    } else if (!whole.every(s => spans.some(span => meets(s, span))) || !spans.every(span => mine.some(s => meets(s, span)))) {
      fault = { cause: 'trips run outside the hours the line gives', found: mine.map(s => clock(s.min)).join(' ') };
    } else return null;
  }
  return fault;
}

/** Judges one claim against one set of departures: null where they agree. */
export function faultOf(claim: Claim, times: Times, period: PeriodKey): Fault | null {
  const { start, end, allow, onPartClock } = clockFor(times, period);
  const at = times.inPart;
  if (claim.kind === 'trips') {
    if (at.length === 0) return { cause: 'gives hours where no bus boards', found: 'no trips' };
    if (claim.count != null && claim.count !== times.trips.length) return { cause: times.trips.length < claim.count ? 'the line counts more trips than board' : 'the line counts fewer trips than board', found: `${times.trips.length} trips` };
    const inside = (t: number) => claim.spans.some(s => t >= onPartClock(s.from) - allow && t <= Math.max(onPartClock(s.to), onPartClock(s.from)) + allow);
    return at.every(inside) ? null : { cause: 'trips board outside the hours the line gives', found: at.map(clock).join(' ') };
  }
  if (claim.kind === 'irregular') {
    if (at.length < 3) return null;
    const gaps = gapsOf(at), typical = middleWait(gaps);
    const even = typical <= PUBLIC_TIER_MAXES[PUBLIC_TIER_MAXES.length - 1] && gaps.every(g => near(g, typical, typical))
      && at[0] - start <= typical + allow && end - at[at.length - 1] <= typical + allow;
    return even ? { cause: 'says irregular where buses come evenly all through', found: `every ${Math.round(typical)} min` } : null;
  }
  if (claim.kind !== 'every') return null;

  if (at.length === 0) return { cause: 'gives a frequency where no bus boards', found: 'no trips' };
  const from = claim.from == null ? undefined : onPartClock(claim.from);
  const until = claim.until ? { from: onPartClock(claim.until.from), to: onPartClock(claim.until.to) } : undefined;
  if (claim.early?.some(t => !at.some(a => Math.abs(a - onPartClock(t)) <= allow))) return { cause: 'wrong time named for an early bus', found: at.slice(0, 3).map(clock).join(' ') };
  if (from != null) {
    if (!at.some(a => Math.abs(a - from) <= allow)) return { cause: 'wrong "from" time', found: `first ${clock(at[0])}` };
    if (claim.beforeEvery == null && !claim.early && !claim.first && at[0] < from - allow) return { cause: 'wrong "from" time', found: `first ${clock(at[0])}` };
  }
  // "5 trips from A–B, then every N min from T": the counted buses are the ones before T.
  if (claim.first && from != null) {
    const counted = faultOf({ kind: 'trips', ...claim.first }, { ...times, inPart: at.filter(t => t < from - allow), trips: times.trips.filter(t => t < from - allow) }, period);
    if (counted) return counted;
  }
  const last = at[at.length - 1];
  if (until) {
    const atUntil = at.some(a => a >= until.from - allow && a <= until.to + allow);
    if (!atUntil || (claim.thenEvery == null && last > until.to + allow)) return { cause: 'wrong "until" time', found: `last ${clock(last)}` };
  }
  const steady = at.filter(t => (from == null || t >= from - allow) && (!until || t <= until.to + allow));
  // With one bus in the stretch read, its wait is to the buses on either side of the part of the day.
  let gaps = gapsOf(steady);
  if (gaps.length === 0 && steady.length === 1) {
    const i = times.all.indexOf(steady[0]);
    gaps = gapsOf(times.all.slice(Math.max(0, i - 1), i + 2));
  }
  if (gaps.length === 0) return { cause: 'gives a frequency for a single trip', found: `1 trip at ${clock(at[0])}` };
  const typical = middleWait(gaps);
  if (!near(typical, claim.low, claim.high)) {
    const better = typical > claim.high;
    const other = band(typical) !== band(better ? claim.high : claim.low) ? ', another colour band' : '';
    return { cause: `${better ? 'shows buses more often than they come' : 'shows buses less often than they come'}${other}`, found: `every ${Math.round(typical)} min (${steady.length} trips)` };
  }
  const parts = thenParts(claim, times, period);
  for (const { every, part } of parts) {
    if (part.length < 2) continue;
    const slow = middleWait(gapsOf(part));
    if (!near(slow, every, every)) return { cause: 'wrong frequency for the "then" part', found: `every ${Math.round(slow)} min` };
  }
  if (claim.gap != null) {
    // The named gap may be the one that runs past either end of the part of the day.
    const i = times.all.indexOf(at[0]), j = times.all.indexOf(at[at.length - 1]);
    const across = gapsOf(times.all.slice(Math.max(0, i - 1), j + 2));
    const longest = Math.max(...gapsOf(at), 0);
    if (!near(longest, claim.gap, claim.gap) && !across.some(g => near(g, claim.gap!, claim.gap!))) return { cause: 'wrong longest gap', found: `longest ${Math.round(longest)} min` };
  }
  const hole = UNSAID_EDGE_WAITS * claim.high;
  // A hole in the middle moves no median, so it is read on its own wherever the words name no gap.
  if (claim.gap == null) {
    for (const { every, buses } of [{ every: claim.high, buses: steady }, ...parts.map(p => ({ every: p.every, buses: p.part }))]) {
      const longest = Math.max(...gapsOf(buses), 0);
      if (longest > UNSAID_EDGE_WAITS * every) return { cause: 'a long gap the line does not say', found: `longest ${Math.round(longest)} min` };
    }
  }
  if (from == null && !claim.early && at[0] - start > hole) return { cause: 'service starts later and the line does not say', found: `first ${clock(at[0])}` };
  if (!until && end - last > hole) return { cause: 'service stops earlier and the line does not say', found: `last ${clock(last)}` };
  return null;
}

export function clock(min: number): string {
  const m = ((Math.round(min) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

const addDays = (ymd: string, days: number) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) + days)).toISOString().slice(0, 10).replace(/-/g, '');
const isDayType = (ymd: string, day: string) => { const d = dayOfWeek(ymd); return day === 'Saturday' ? d === 6 : day === 'Sunday' ? d === 0 : d >= 1 && d <= 5; };

/**
 * The different timetables a route runs on one day type from the release's date on, as sets of service ids, the one most
 * dates run first. A date it doesn't run at all is left out; a feed that has ended is read over its last weeks.
 */
export function timetables(feed: Feed, serviceIds: ReadonlySet<string>, day: string, releaseDate: string, window = DATE_WINDOW_DAYS): Set<string>[] {
  const from = releaseDate > feed.lastDate ? addDays(feed.lastDate, -DATE_WINDOW_DAYS) : releaseDate < feed.firstDate ? feed.firstDate : releaseDate;
  const counts = new Map<string, { n: number; ids: Set<string> }>();
  for (let i = 0; i <= window; i++) {
    const date = addDays(from, i);
    if (date > feed.lastDate || !isDayType(date, day)) continue;
    const ids = [...feed.servicesOn(date)].filter(id => serviceIds.has(id)).sort();
    if (!ids.length) continue;
    const key = ids.join('|');
    const entry = counts.get(key) ?? counts.set(key, { n: 0, ids: new Set(ids) }).get(key)!;
    entry.n++;
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).map(c => c.ids);
}

export type Verdict =
  | { verdict: 'agrees' }
  | { verdict: 'disagrees'; cause: string; found: string }
  | { verdict: 'notChecked'; reason: string };

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** A trip goes to the row's destination: its sign or its last stop names it. */
export function goesTo(d: Departure, headsign: string): boolean {
  const want = squash(headsign);
  if (!want) return false;
  return [d.headsign, d.lastStopName].some(name => { const have = squash(name); return have === want || (want.length >= 4 && have.includes(want)); });
}

export interface AgencyTimetable {
  feed: Feed;
  releaseDate: string;
  /** Every route id the published files use, so a route sharing its number with another isn't pooled with it. */
  publishedRouteIds: ReadonlySet<string>;
  /** How far ahead of the release's date to read; the default is DATE_WINDOW_DAYS. */
  window?: number;
}

/** The feed's route ids behind a published route: its own, with any unpublished twin under the same number, or under it
 * with a letter set apart ("purple A" beside "purple": YRT's two Viva Purple routes, which one card shows). */
export function feedRouteIds(t: AgencyTimetable, line: Pick<CardLine, 'routeId' | 'route' | 'sameNumber'>): Set<string> {
  const own = t.feed.routes.filter(r => r.id === line.routeId);
  const number = own[0]?.shortName ?? line.route;
  const twin = (short: string) => short === number || (short.startsWith(`${number} `) && /^[A-Z]$/.test(short.slice(number.length + 1)));
  return new Set(t.feed.routes.filter(r => r.id === line.routeId || line.sameNumber?.includes(r.id) || (number && twin(r.shortName) && !t.publishedRouteIds.has(r.id))).map(r => r.id));
}

/** The buses a line with a stop is read by, on the timetable most dates run; or why there are none to read. */
export function cardLineBuses(t: AgencyTimetable, line: CardLine) {
  const routeIds = feedRouteIds(t, line);
  const serviceIds = new Set([...routeIds].flatMap(id => (t.feed.starts.get(id) ?? []).map(s => s.serviceId)));
  const dates = timetables(t.feed, serviceIds, line.day, t.releaseDate, t.window);
  if (!line.stop) return 'no measuring stop in the published data';
  if (!t.feed.stopIds.has(line.stop)) return 'measuring stop not found in the timetable';
  if (!dates.length) return 'no date of this day type in the timetable';
  const here = (map: Map<string, Departure[]>) => (map.get(line.stop!) ?? []).filter(d => routeIds.has(d.routeId));
  const anyDirection = [...here(t.feed.departures), ...here(t.feed.arrivals)];
  if (anyDirection.some(d => d.dir === '')) return 'the timetable does not say which direction';
  const inDirection = (list: Departure[]) => list.filter(d => d.dir === String(line.directionId ?? 0));
  const boards = inDirection(here(t.feed.departures));
  let own = boards;
  if (line.line === 'row' && !line.alone) {
    const headsign = line.headsign ?? '';
    own = boards.filter(d => goesTo(d, headsign));
    if (!own.length && !inDirection(here(t.feed.arrivals)).some(d => goesTo(d, headsign))) return "the row's destination cannot be matched to trips at the stop";
  }
  const on = (list: Departure[], ids: ReadonlySet<string>) => partTimes(list.filter(d => ids.has(d.serviceId)), line.period);
  const times = on(own, dates[0]);
  if (!times.inPart.length && !line.ownStop) return "the row's buses do not board at the measuring stop";
  return { routeIds, dates, here, inDirection, boards, own, on, times };
}

export function judge(t: AgencyTimetable, line: CardLine): Verdict {
  const notChecked = (reason: string): Verdict => ({ verdict: 'notChecked', reason });
  const said = readWords(line.words);
  // A card with no rows that says only "Irregular" claims that trips run in this part of the day, not when or how many.
  const claim: Claim | null = line.line === 'card' && said?.kind === 'irregular'
    ? { kind: 'trips', count: null, spans: [{ from: PERIOD_MINUTES[line.period].start % MINUTES_PER_DAY, to: PERIOD_MINUTES[line.period].end % MINUTES_PER_DAY }] } : said;
  if (!line.words) return notChecked('the card says nothing for this part of the day');
  if (!claim) return notChecked('words the check cannot read');
  if (claim.kind === 'noFigure') return notChecked('the line gives no figure');
  const routeIds = feedRouteIds(t, line);
  if (!routeIds.size) return notChecked('route not found in the timetable');
  const serviceIds = new Set([...routeIds].flatMap(id => (t.feed.starts.get(id) ?? []).map(s => s.serviceId)));
  const dates = timetables(t.feed, serviceIds, line.day, t.releaseDate, t.window);

  // A card with no rows names no stop: its trips are read first stop to last.
  if (claim.kind === 'noTrips' || line.line === 'card') {
    if (claim.kind !== 'noTrips' && claim.kind !== 'trips') return notChecked('words the check cannot read');
    if (!dates.length) return notChecked('no date of this day type in the timetable');
    const trips = [...routeIds].flatMap(id => t.feed.starts.get(id) ?? []).filter(s => dates[0].has(s.serviceId));
    if (claim.kind === 'trips') {
      const fault = cardTripsFault(claim, trips, line.period);
      return fault ? { verdict: 'disagrees', ...fault } : { verdict: 'agrees' };
    }
    const { start, end } = PERIOD_MINUTES[line.period];
    const shifts = end > MINUTES_PER_DAY ? [0, MINUTES_PER_DAY] : [0];
    const n = trips.filter(s => shifts.some(m => s.min + m >= start && s.min + m < end)).length;
    return n ? { verdict: 'disagrees', cause: 'says no trips where trips start', found: `${n} trips` } : { verdict: 'agrees' };
  }
  const read = cardLineBuses(t, line);
  if (typeof read === 'string') return notChecked(read);
  const { here, inDirection, boards, own, on, times } = read;
  const fault = faultOf(claim, times, line.period);
  if (!fault) {
    const reason = unjudged(claim, times, line.period);
    return reason ? notChecked(reason) : { verdict: 'agrees' };
  }
  // The likely cause, most telling first. It stays a disagreement either way.
  let cause = fault.cause;
  const holds = (list: Departure[], ids: ReadonlySet<string>) => !faultOf(claim, on(list, ids), line.period) && !unjudged(claim, on(list, ids), line.period);
  if (dates.slice(1).some(ids => holds(own, ids))) cause = 'matches the timetable of other dates only';
  else if (own !== boards && holds(boards, dates[0])) cause = "the figure counts other destinations' buses";
  else if (!times.inPart.length) {
    // A destination's last stop: nothing boards there, so a figure its arrivals bear out is not shown wrong, or right.
    const arriving = inDirection(here(t.feed.arrivals)).filter(d => line.line !== 'row' || line.alone || goesTo(d, line.headsign ?? ''));
    if (on(arriving, dates[0]).inPart.length) {
      if (holds(arriving, dates[0])) return notChecked('the measuring stop only sets down, and the figure matches the buses arriving');
      cause = 'the measuring stop only sets down';
    }
  }
  return { verdict: 'disagrees', cause, found: fault.found };
}
