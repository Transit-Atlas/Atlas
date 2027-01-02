/**
 * CIV-7339 (Strategy, 2026-12-25): routes_near gave each route's whole-route figure whatever its buses do at the stops listed. Advance
 * Transit's Pink Route read "every 15 min" at DHMC East, where 3 buses leave between 6 and 9 AM. It now reads the listed stops' own
 * departures: a stop none leave comes off the list, and where the busiest one waits longer than the route's figure, that stop's own
 * schedule is given with its name.
 */
import * as data from './atlasData';
import type { McpStop } from '../shared/mcpStore';
import type { DayType } from '../shared/rules/days';
import { MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency';
import { isHourInPeriod } from '../shared/rules/periods';
import { PERIOD_MINUTES, type PeriodKey } from '../shared/config';
import { noNumberRowLabel } from '../shared/noticeCopy';
import { clockTime } from '../shared/timeText';
import { middleOrAverageWait } from '../shared/segmentStats';
import { headwayScheduleLine, namedEarlyWait } from '../shared/headwayText';
import { loneTripWords } from '../shared/keptRowWords';
import { edgeHasTimes } from '../shared/periodEdge';
import { periodEdgeText } from '../shared/periodEdgeWords';
import { periodEdge } from '../pipeline/periodEdges';
import { countLeavesOneOut } from '../shared/leavingHours';
import { routeStopsHereThen } from '../shared/stopRoutePeriods';
import { departuresNear } from './departuresNear';
import { combinedReading, onPeriodClock } from './tripData';
import type { needAgency } from './toolHelpers';

/** The clock times a schedule's words name after "from" and "until" or "to", on the period clock. */
function hoursNamed(shown: string): { from?: number; until?: number } {
  const at = (word: string) => { const m = new RegExp(`(?:${word}) (\\d{1,2}(?::\\d{2})? [AP]M)`).exec(shown); const t = m && data.serviceClockMinutes(m[1]); return t == null ? undefined : onPeriodClock(t); };
  return { from: at('from'), until: at('until|to') };
}

/** Every wait a schedule's words name, both of two long ones too: 26, 41 and 43 in "every 26 min, with gaps of 41 and 43 min". */
const waitsSaid = (words: string): number[] =>
  [...data.minutesInShownText(words, { ranges: true, gaps: true }), ...[...words.matchAll(/gaps of (\d+) and (\d+) min/g)].flatMap(m => [Number(m[1]), Number(m[2])])];

/**
 * One stop's own schedule in a part of the day, with its longest usual wait (null where its buses are too few for one). `regular` is that wait without
 * the one after a single early bus, which is `early`: 15 and 60 in "At 6 AM, then every 15 min from 7 AM". `longest` is its real longest wait between two buses.
 */
export function stopSchedule(starts: readonly number[], part: PeriodKey): { words: string; wait: number | null; regular: number; early: number; longest: number; ends: { from?: number; until?: number } } {
  const { start, end } = PERIOD_MINUTES[part];
  const here = starts.filter(t => isHourInPeriod(Math.floor(t / 60), part)).sort((a, b) => a - b);
  const longest = Math.floor(Math.max(0, ...here.slice(1).map((t, i) => t - here[i])));
  const few = { words: loneTripWords(here, part, noNumberRowLabel({ nightView: false })), wait: null, regular: 0, early: 0, longest, ends: {} };
  if (here.length < MIN_SCHEDULE_DEPARTURES) return few;
  // A late start or an early end is said with its time, as the card says it: the wait to the first bus counts too.
  const whole = Math.ceil(Math.max(here[0] - start, end - here[here.length - 1], ...here.slice(1).map((t, i) => t - here[i])));
  const read = periodEdge(starts, start, end, whole);
  // A slow end names the longest wait before it, which at one stop can be far from the usual: CTA 60 at 4537 W 26th St, Sunday evening, comes about every 10 and read
  // "every 15 min, then every 19". Unless the two are the same number, the stop is read as stop_frequency reads it.
  const edge = read?.then != null && read.until != null && read.every !== middleOrAverageWait(here.filter(t => t <= read.until!)) ? null : read, timed = edgeHasTimes(edge);
  const words = timed ? periodEdgeText(edge) : combinedReading([...starts], start, end).every;
  // Every wait the words print counts, a slower start's too: "every 10 min, then every 6 from 7:10 AM" waits 10.
  const early = namedEarlyWait(words), waits = [...waitsSaid(words), ...(timed ? [edge.every, edge.then ?? 0, early ? 0 : edge.before ?? 0] : [])], most = /waits up to (\d+) min/.exec(words);
  if (most) waits.push(Number(most[1]));
  if (!waits.length) return few;
  const regular = Math.max(...waits), wait = Math.max(regular, early);
  return { words, wait, regular, early, longest, ends: ownEnds(words, here, part, wait) };
}

/**
 * The stop's first and last bus where each is more than one wait inside the hours and the words name no time for it: CTA 120 at McClurg &
 * Ontario read "every 13–29 min from 3 PM to 7 PM", its last bus at 6:13.
 */
function ownEnds(words: string, here: readonly number[], part: PeriodKey, wait: number): { from?: number; until?: number } {
  const { start, end } = PERIOD_MINUTES[part], first = here[0], last = here[here.length - 1], said = hoursNamed(words);
  const from = said.from == null && !/^at /i.test(words) && first - start > wait, until = (said.until == null || /, then every/.test(words)) && end - last > wait;
  return { ...(from ? { from: first } : {}), ...(until ? { until: last } : {}) };
}

/** A stop's words as a schedule line with the hours it keeps, or as they stand (with a part of the day's hours where asked) where they already say them. */
function lineOf(own: { words: string; ends: { from?: number; until?: number } }, part: PeriodKey, withHours: (words: string) => string): string {
  const { from, until } = own.ends;
  if (from == null && until == null) return withHours(own.words);
  const { start, end } = PERIOD_MINUTES[part], hours = [clockTime(from ?? start), clockTime(until ?? end)] as const, line = headwayScheduleLine(own.words, ...hours);
  return line === own.words ? `${line}, from ${hours[0]} to ${hours[1]}` : line;
}

/** The busiest listed stop's own schedule where it waits longer than the route's figure, or its first or last bus is more than one wait inside the hours the figure gives; else null. */
export function ownScheduleWhereLonger(sides: ReadonlyArray<{ stops: string[]; starts: number[] }>, shown: string, part: PeriodKey): { words: string; ends: { from?: number; until?: number }; stop: string } | null {
  const figure = waitsSaid(shown);
  // "5 trips" or "Irregular" gives no wait to hold a stop's to.
  if (!figure.length) return null;
  const slowest = Math.max(...figure), inPart = (s: { starts: number[] }) => s.starts.filter(t => isHourInPeriod(Math.floor(t / 60), part)).length;
  const busiest = [...sides].sort((a, b) => inPart(b) - inPart(a))[0];
  if (!busiest || !inPart(busiest)) return null;
  const own = stopSchedule(busiest.starts, part), answer = { words: own.words, ends: own.ends, stop: busiest.stops[0] };
  // Strategy, 2027-01-02: a wait takes the place of the route's only where it names the stop's longest, in every direction there; trips always may. MiWay 9 at
  // Creditview & Rathkeale, weekday late, waits 25, 25, 26, 41 and 43: "every 32 min" stood in for "every 26 min, with gaps of 41 and 43 min". Niagara 408 at Welland Ave &
  // Page St, Sunday midday: "every 30 min" one way, where the other way waits 60.
  const longest = Math.max(...sides.filter(s => s.stops.includes(busiest.stops[0])).map(s => stopSchedule(s.starts, part).longest));
  if (own.wait != null && longest > own.wait) return null;
  // The two numbers as printed, with no allowance (Strategy, 2026-12-25): every 20 at the stop on a route at every 15 says 20.
  // The wait after an early bus is held to the route's own, so the same buses at the stop and on the route are never a longer wait.
  if (own.wait == null || Math.round(own.regular) > slowest || own.early > Math.max(slowest, namedEarlyWait(shown))) return answer;
  if (own.wait < Math.min(...figure)) return null;
  const said = hoursNamed(shown), at = hoursNamed(own.words), slows = /, then every/.test(own.words), { start, end } = PERIOD_MINUTES[part];
  const from = own.ends.from ?? (slows ? undefined : at.from), until = own.ends.until ?? (slows ? undefined : at.until);
  const later = from != null && from - (said.from ?? start) > own.wait, sooner = until != null && (said.until ?? end) - until > own.wait;
  return later || sooner ? answer : null;
}

/** Whether a schedule given for a route is one stop's own. */
export const atOneStop = (schedule: string): boolean => schedule.includes(AT_STOP);
const AT_STOP = ', at ';

/** The reading routes_near takes from the listed stops' own departures; nothing changes where the timetable can't be read. */
export async function nearOwnStops(a: Awaited<ReturnType<typeof needAgency>>, day: DayType, part: PeriodKey | null) {
  const list = new Map((await data.routeList(a, day)).map(r => [r.name, r]));
  // The stops of each route whose buses the timetable can't show: it holds no time there then, yet the stop's mark says they stop, or it holds only some of them.
  const untimed = new Map<string, Set<string>>();
  let sides: Awaited<ReturnType<typeof departuresNear>> = null, estimated = false, readOn: string | null = null;
  const inPart = (t: number) => part == null || isHourInPeriod(Math.floor(t / 60), part);
  return {
    async leavingFrom(near: McpStop[], routes: ReadonlyMap<string, ReadonlySet<string>>) {
      readOn = (await data.currentStore().timetableIndex?.(a.slug).catch(() => null))?.days[day] ?? null;
      const read = await departuresNear(a.slug, near, routes, day).catch(() => null);
      sides = read && new Map([...read].map(([name, s]) => [name, s.map(x => ({ stops: x.stops, starts: x.starts.map(onPeriodClock), estimated: x.estimated.map(onPeriodClock), calls: x.calls.map(onPeriodClock) }))]));
      if (!sides) return null;
      // An agency can also print a time for only some of the buses at a stop (Winter Park's Telemark Drive: a 7:32 PM bus beside "2 trips from 8–10 PM"). Its built
      // hours mark where they leave a departure out, a bus's second call too, so the mark is read only at the agencies that leave times blank, a setting the refresh keeps (Strategy, 2027-01-02). Without those hours, no stop there is known to have them all.
      const blank = part != null && a.blankStopTimes === true, hours = blank ? (await data.currentStore().stopEdges?.(a.slug).catch(() => null))?.leaving : null;
      // A route with no service anywhere in those hours keeps its own words ("no service"); only one that runs elsewhere is named apart.
      const runs = (name: string) => { const r = list.get(name), shown = part ? r?.figures[part]?.shown : r && 'runs'; return shown != null && shown !== 'no service'; };
      // An agency can print no time at a stop its buses serve (Corona's Blue: 8 of its 52 stops are timed), so no time there isn't no bus. The mark Near you goes
      // by (routePeriodBits) says it is served; the stop then stays listed with the route's own words. With no mark, the timetable is all there is to go by.
      for (const [name, s] of sides) {
        const ids = routes.get(name)!, shows = new Set(s.filter(x => x.calls.some(inPart)).flatMap(x => x.stops)), leaves = new Set(s.filter(x => x.starts.some(inPart)).flatMap(x => x.stops));
        const served = near.filter(stop => stop.routeIds.some((id, i) => ids.has(id) && stop.routePeriodBits?.[i] != null && routeStopsHereThen(stop.routePeriodBits[i], day, part ?? 'all'))).map(stop => stop.name);
        untimed.set(name, new Set([...served.filter(stop => !shows.has(stop)), ...(blank ? near.filter(stop => leaves.has(stop.name) && (!hours || countLeavesOneOut(hours, ids, [stop.id], day, part!))).map(stop => stop.name) : [])]));
      }
      return new Map([...sides].filter(([name]) => runs(name)).map(([name, s]) => [name, new Set([...s.filter(x => x.starts.some(inPart)).flatMap(x => x.stops), ...untimed.get(name)!])]));
    },
    /** Whether a stop's own schedule given so far names a time Atlas worked out. */
    get namesEstimatedTime() { return estimated; },
    /** The weekday the timetable was read on ("Wednesday"). */
    get readOn() { return readOn; },
    /** The route's words for the part of the day (`whole`, its line with its hours), or its busiest listed stop's own where those buses come less often. */
    schedule(route: string, listed: readonly string[], shown: string, { whole = shown, withHours = w => w }: { whole?: string; withHours?: (words: string) => string } = {}): string {
      // Only the stops the answer lists for the route (its closest few), so the one named is always among them.
      const at = (sides?.get(route) ?? []).flatMap(s => { const stops = s.stops.filter(n => listed.includes(n)); return stops.length ? [{ ...s, stops }] : []; });
      // With a listed stop the timetable has no times for, which one is busiest isn't known.
      const own = part && at.length && !listed.some(n => untimed.get(route)?.has(n)) ? ownScheduleWhereLonger(at, shown, part) : null;
      // CIV-6221: a time the words name that Atlas worked out between timed stops is flagged on the answer.
      if (!own) return whole;
      const line = lineOf(own, part!, withHours);
      if (at.some(s => s.stops[0] === own.stop && s.estimated.some(t => line.includes(clockTime(t))))) estimated = true;
      return `${line}${AT_STOP}${own.stop}`;
    },
  };
}
