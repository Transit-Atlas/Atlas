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
import { loneTripWords } from '../shared/keptRowWords';
import { edgeHasTimes, type PeriodEdge } from '../shared/periodEdge';
import { periodEdgeText } from '../shared/periodEdgeWords';
import { periodEdge } from '../pipeline/periodEdges';
import { combinedReading, departuresNear, onPeriodClock } from './tripData';
import type { needAgency } from './toolHelpers';

/** The clock times a schedule's words name after "from" and "until" or "to", on the period clock. */
function hoursNamed(shown: string): { from?: number; until?: number } {
  const at = (word: string) => { const m = new RegExp(`(?:${word}) (\\d{1,2}(?::\\d{2})? [AP]M)`).exec(shown); const t = m && data.serviceClockMinutes(m[1]); return t == null ? undefined : onPeriodClock(t); };
  return { from: at('from'), until: at('until|to') };
}

/** One stop's own schedule in a part of the day, with its longest usual wait (null where its buses are too few for one). */
export function stopSchedule(starts: readonly number[], part: PeriodKey): { words: string; wait: number | null; edge: PeriodEdge | null } {
  const { start, end } = PERIOD_MINUTES[part];
  const here = starts.filter(t => isHourInPeriod(Math.floor(t / 60), part)).sort((a, b) => a - b);
  const few = { words: loneTripWords(here, part, noNumberRowLabel({ nightView: false })), wait: null, edge: null };
  if (here.length < MIN_SCHEDULE_DEPARTURES) return few;
  // A late start or an early end is said with its time, as the card says it: the wait to the first bus counts too.
  const whole = Math.ceil(Math.max(here[0] - start, end - here[here.length - 1], ...here.slice(1).map((t, i) => t - here[i])));
  const edge = periodEdge(starts, start, end, whole);
  if (edgeHasTimes(edge)) return { words: periodEdgeText(edge), wait: Math.max(edge.every, edge.then ?? 0), edge };
  const { every } = combinedReading([...starts], start, end);
  const waits = data.minutesInShownText(every, { ranges: true, gaps: true }), most = /waits up to (\d+) min/.exec(every);
  if (most) waits.push(Number(most[1]));
  return waits.length ? { words: every, wait: Math.max(...waits), edge: null } : few;
}

/** The busiest listed stop's own schedule where it waits longer than the route's figure, or its first or last bus is more than one wait inside the hours the figure gives; else null. */
export function ownScheduleWhereLonger(sides: ReadonlyArray<{ stops: string[]; starts: number[] }>, shown: string, part: PeriodKey): { words: string; stop: string } | null {
  const figure = data.minutesInShownText(shown, { ranges: true, gaps: true });
  // "5 trips" or "Irregular" gives no wait to hold a stop's to.
  if (!figure.length) return null;
  const slowest = Math.max(...figure), inPart = (s: { starts: number[] }) => s.starts.filter(t => isHourInPeriod(Math.floor(t / 60), part)).length;
  const busiest = [...sides].sort((a, b) => inPart(b) - inPart(a))[0];
  if (!busiest || !inPart(busiest)) return null;
  const own = stopSchedule(busiest.starts, part), answer = { words: own.words, stop: busiest.stops[0] };
  // The two numbers as printed, with no allowance (Strategy, 2026-12-25): every 20 at the stop on a route at every 15 says 20.
  if (own.wait == null || Math.round(own.wait) > slowest) return answer;
  if (!own.edge || own.wait < Math.min(...figure)) return null;
  const said = hoursNamed(shown), { start, end } = PERIOD_MINUTES[part];
  const later = own.edge.from != null && own.edge.from - (said.from ?? start) > own.wait;
  const sooner = own.edge.until != null && own.edge.then == null && (said.until ?? end) - own.edge.until > own.wait;
  return later || sooner ? answer : null;
}

/** Whether a schedule given for a route is one stop's own. */
export const atOneStop = (schedule: string): boolean => schedule.includes(AT_STOP);
const AT_STOP = ', at ';

/** The reading routes_near takes from the listed stops' own departures; nothing changes where the timetable can't be read. */
export async function nearOwnStops(a: Awaited<ReturnType<typeof needAgency>>, day: DayType, part: PeriodKey | null) {
  const list = new Map((await data.routeList(a, day)).map(r => [r.name, r]));
  let sides: Awaited<ReturnType<typeof departuresNear>> = null;
  const inPart = (t: number) => part == null || isHourInPeriod(Math.floor(t / 60), part);
  return {
    async leavingFrom(near: McpStop[], routes: ReadonlyMap<string, ReadonlySet<string>>) {
      const read = await departuresNear(a.slug, near, routes, day).catch(() => null);
      sides = read && new Map([...read].map(([name, s]) => [name, s.map(x => ({ stops: x.stops, starts: x.starts.map(onPeriodClock) }))]));
      if (!sides) return null;
      // A route with no service anywhere in those hours keeps its own words ("no service"); only one that runs elsewhere is named apart.
      const runs = (name: string) => { const r = list.get(name), shown = part ? r?.figures[part]?.shown : r && 'runs'; return shown != null && shown !== 'no service'; };
      return new Map([...sides].filter(([name]) => runs(name)).map(([name, s]) => [name, new Set(s.filter(x => x.starts.some(inPart)).flatMap(x => x.stops))]));
    },
    /** The route's words for the part of the day, or its busiest listed stop's own where those buses come less often. */
    schedule(route: string, listed: readonly string[], shown: string, withHours: (words: string) => string = w => w): string {
      // Only the stops the answer lists for the route (its closest few), so the one named is always among them.
      const at = (sides?.get(route) ?? []).flatMap(s => { const stops = s.stops.filter(n => listed.includes(n)); return stops.length ? [{ ...s, stops }] : []; });
      const own = part && at.length ? ownScheduleWhereLonger(at, shown, part) : null;
      return own ? `${withHours(own.words)}${AT_STOP}${own.stop}` : withHours(shown);
    },
  };
}
