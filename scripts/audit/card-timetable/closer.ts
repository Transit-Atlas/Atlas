/**
 * CIV-7307, EXPECTED SIDE (no app code here): a card line changed; are its new words closer to the timetable than its old
 * ones, the same, or further away? Reads only words and this check's own GTFS reading.
 *
 * In order:
 * 1. A line now gone is closer only where it disagreed and the timetable shows no trip there; where buses run it is further.
 *    A line that agreed and now says nothing, or words the check can't read, is further.
 *    A side that agrees with the timetable (judge.ts) beats one that disagrees: a line that now agrees is always closer.
 * 2. Otherwise, lines of one kind are compared figure by figure, in minutes or trips off the timetable: the wait (from the
 *    typical wait), the first and last bus (from the "from" / "until" time, or, where none is said, how far past one of
 *    the timetable's typical waits the part of the day runs on without a bus, so the wait the line claims plays no part), the "then" wait, the trip count, the hours given, the longest gap. No
 *    figure worse and one better is closer; none better and one worse is further; one of each is further, to be read.
 * 3. Lines of different kinds that both agree are the same. Both disagreeing, with nothing to measure both by: not checked.
 * A line only the new build shows: closer where it agrees, further where it doesn't.
 * "No trips" is judged by rule 1 alone: it agrees only where no trip starts in the part of the day.
 *
 * Where the timetable can be read more than one way (a bus passing a stop twice, the two builds measuring at different
 * stops, a new timetable starting soon after the release's date), every reading is tried: one answer for all of them stands,
 * otherwise the line is not checked.
 */
import { MINUTES_PER_DAY, PERIOD_MINUTES } from '../../../shared/rules/periods';
import type { Departure } from './gtfs';
import { clockFor, feedRouteIds, goesTo, judge, middleWait, partTimes, cardLineBuses, timetables, UNSAID_EDGE_WAITS, type AgencyTimetable, type CardLine } from './judge';
import { readWords, type Claim } from './words';

export type Change = 'closer' | 'same' | 'further' | 'notChecked';
/** `lost`: the old words were judged and there are no new ones that can be; the report names every such line. */
export interface Outcome { change: Change; note: string; lost?: boolean }

const out = (change: Change, note = '', lost = false): Outcome => ({ change, note, ...(lost ? { lost } : {}) });
/** A timetable this soon after the release's date is read on its own too: the card may be from before a change. */
const SOON_DAYS = 13;
/** Figures this close (minutes or trips) read the same. */
const SAME_WITHIN = 0.5;

/** How far each figure a line gives is off the timetable. */
type Errors = Partial<Record<'wait' | 'first bus' | 'last bus' | 'then wait' | 'trip count' | 'hours' | 'longest gap', number>>;

const gapsOf = (times: number[]) => times.slice(1).map((t, i) => t - times[i]);
const off = (t: number, from: number, to = from) => Math.max(0, from - t, t - to);
const nearest = (times: number[], t: number) => Math.min(...times.map(a => Math.abs(a - t)));

function errorsOf(t: AgencyTimetable, line: CardLine, claim: Claim): Errors | null {
  if (line.line === 'card' || (claim.kind !== 'every' && claim.kind !== 'trips')) return null;
  const read = cardLineBuses(t, line);
  if (typeof read === 'string' || !read.times.inPart.length) return null;
  const at = read.times.inPart, first = at[0], last = at[at.length - 1];
  const { start, end, allow, onPartClock } = clockFor(read.times, line.period);
  const e: Errors = {};
  // The timetable's own typical wait, never the claimed one: a truer wait must not make the line's edges read further off.
  const usual = at.length > 1 ? middleWait(gapsOf(at)) : 0;
  if (claim.kind === 'trips') {
    const spans = claim.spans.map(s => ({ from: onPartClock(s.from), to: Math.max(onPartClock(s.to), onPartClock(s.from)) }));
    if (claim.count != null) e['trip count'] = Math.abs(claim.count - read.times.trips.length);
    // Buses outside every span, and span ends no bus is at.
    e.hours = at.reduce((sum, a) => sum + Math.min(...spans.map(s => off(a, s.from, s.to))), 0) + spans.reduce((sum, s) => sum + nearest(at, s.from) + nearest(at, s.to), 0);
    return e;
  }
  const from = claim.from == null ? undefined : onPartClock(claim.from);
  const until = claim.until ? { from: onPartClock(claim.until.from), to: onPartClock(claim.until.to) } : undefined;
  const steady = at.filter(a => (from == null || a >= from - allow) && (!until || a <= until.to + allow));
  const gaps = gapsOf(steady).length ? gapsOf(steady) : gapsOf(at);
  if (gaps.length) { const typical = middleWait(gaps); e.wait = (Math.abs(claim.low - typical) + Math.abs(claim.high - typical)) / 2; }
  const early = claim.early?.map(onPartClock);
  e['first bus'] = from != null ? (claim.beforeEvery != null || early || claim.first ? nearest(at, from) : Math.abs(first - from))
    : early ? Math.max(...early.map(a => nearest(at, a))) : Math.max(0, first - start - usual);
  e['last bus'] = !until ? Math.max(0, end - last - usual)
    : claim.thenEvery == null ? off(last, until.from, until.to) : Math.min(...at.map(a => off(a, until.from, until.to)));
  const then = [
    claim.beforeEvery != null && from != null ? { every: claim.beforeEvery, part: at.filter(a => a < from + allow) } : null,
    claim.thenEvery != null && until ? { every: claim.thenEvery, part: at.filter(a => a >= until.from - allow) } : null,
  ].filter(p => p != null && p.part.length > 1) as { every: number; part: number[] }[];
  if (then.length) e['then wait'] = Math.max(...then.map(p => Math.abs(p.every - middleWait(gapsOf(p.part)))));
  if (claim.first?.count != null && from != null) e['trip count'] = Math.abs(claim.first.count - at.filter(a => a < from - allow).length);
  const longest = Math.max(0, ...gapsOf(steady));
  if (claim.gap == null) e['longest gap'] = Math.max(0, longest - UNSAID_EDGE_WAITS * usual);
  else {
    // The named gap may be the one that runs past either end of the part of the day.
    const i = read.times.all.indexOf(first), k = read.times.all.indexOf(last);
    const across = gapsOf(read.times.all.slice(Math.max(0, i - 1), k + 2));
    e['longest gap'] = Math.min(...[Math.max(0, ...gapsOf(at)), ...across].map(g => Math.abs(claim.gap! - g)));
  }
  return e;
}

interface Side { agrees: boolean; claim: Claim; errors: Errors | null }

/**
 * The line as it can be judged: a stop card row's direction read from the buses at its stop, and a row kept to its own
 * destination where the feed files both ways under one direction. Or why it can't be.
 */
function placed(t: AgencyTimetable, line: CardLine): CardLine | string {
  const routeIds = feedRouteIds(t, line);
  if (!routeIds.size) return 'route not found in the timetable';
  let at = line;
  if (line.stopCard && line.directionId == null) {
    const here = [t.feed.departures, t.feed.arrivals].flatMap(m => m.get(line.stop ?? '') ?? []).filter(d => routeIds.has(d.routeId));
    const mine = line.headsign ? here.filter(d => goesTo(d, line.headsign!)) : here;
    const dirs = new Set(mine.map(d => d.dir));
    if (dirs.size !== 1) return dirs.size ? "the row's direction can't be told at this stop" : "no bus of the row's is at this stop in the timetable";
    const [dir] = dirs;
    if (dir === '') return 'the timetable does not say which direction';
    at = { ...line, directionId: Number(dir) };
  }
  const bothWays = [...routeIds].some(id => (at.line === 'card' ? ['0', '1', ''] : [String(at.directionId ?? 0)]).some(dir => t.feed.twoWay.has(`${id}|${dir}`)));
  // "no trips" counts every trip that starts, so which way they run makes no difference to it.
  if (!bothWays || readWords(at.words)?.kind === 'noTrips') return at;
  return at.line === 'row' && at.headsign ? { ...at, alone: false } : 'the timetable files both ways under one direction';
}

function side(t: AgencyTimetable, line: CardLine): Side | string {
  const at = placed(t, line);
  if (typeof at === 'string') return at;
  const verdict = judge(t, at);
  if (verdict.verdict === 'notChecked') return verdict.reason;
  const claim = readWords(at.words)!;
  return { agrees: verdict.verdict === 'agrees', claim, errors: errorsOf(t, at, claim) };
}

/** Whether the timetable has a bus where a line stood, in its part of the day, on any timetable of its day type. */
function busesRun(t: AgencyTimetable, line: CardLine): 'yes' | 'no' | 'unknown' {
  const ids = feedRouteIds(t, line);
  if (!ids.size) return 'unknown';
  const starts = [...ids].flatMap(id => t.feed.starts.get(id) ?? []);
  const dates = timetables(t.feed, new Set(starts.map(s => s.serviceId)), line.day, t.releaseDate);
  const runs = (serviceId: string) => dates.some(d => d.has(serviceId));
  const { start, end } = PERIOD_MINUTES[line.period];
  const shifts = end > MINUTES_PER_DAY ? [0, MINUTES_PER_DAY] : [0];
  const dir = line.directionId == null ? null : String(line.directionId);
  const sameWay = (d: { dir: string }) => dir == null || d.dir === '' || d.dir === dir;
  const tripStarts = () => starts.some(s => runs(s.serviceId) && sameWay(s) && shifts.some(m => s.min + m >= start && s.min + m < end));
  if (line.line === 'card' || !line.stop || !t.feed.stopIds.has(line.stop)) return !tripStarts() ? 'no' : line.line === 'card' ? 'yes' : 'unknown';
  // A stop card leaves out buses that end at its stop; a route card's row is about buses anywhere on its way.
  const lists = line.stopCard ? [t.feed.departures, t.feed.again] : [t.feed.departures, t.feed.again, t.feed.arrivals];
  const here = lists.flatMap(m => m.get(line.stop!) ?? []).filter(d => ids.has(d.routeId) && runs(d.serviceId) && sameWay(d));
  const inPart = (list: Departure[]) => partTimes(list, line.period).inPart.length > 0;
  const ownOnly = line.line === 'row' && !!line.headsign && (!line.alone || [...ids].some(id => t.feed.twoWay.has(`${id}|${dir ?? '0'}`)));
  if (inPart(ownOnly ? here.filter(d => goesTo(d, line.headsign!)) : here)) return 'yes';
  // Other buses are here and none ever goes where the row says: the destination can't be matched, so nothing is proven.
  if (ownOnly && inPart(here) && !here.some(d => goesTo(d, line.headsign!))) return 'unknown';
  return !line.stopCard && !inPart(here) && tripStarts() ? 'unknown' : 'no';
}

/** Words that say nothing the timetable can be held against. */
const saysNothing = (words: string) => {
  const kind = words ? readWords(words)?.kind : undefined;
  return kind == null || kind === 'noFigure';
};

function compareOnce(t: AgencyTimetable, before: CardLine | null, after: CardLine | null): Outcome {
  const a = before && side(t, before), b = after && side(t, after);
  const judged = !!a && typeof a !== 'string';
  const agreed = !!a && typeof a !== 'string' && a.agrees;
  if (!after) {
    const buses = busesRun(t, before!);
    if (buses === 'yes') return out('further', 'a line was removed where buses run', judged);
    if (agreed) return out('further', 'a line that agreed is gone', true);
    if (!judged) return out('notChecked', `old words: ${a}`);
    return buses === 'no' ? out('closer', 'a line was removed where no bus runs', true) : out('notChecked', "a line was removed, and whether buses run there can't be told", true);
  }
  if (agreed && saysNothing(after.words)) return out('further', 'agreed before, and now says nothing or cannot be read', true);
  // Whether it got closer can't be told, but the new words can still be wrong: the report says which.
  if (typeof a === 'string') return out('notChecked', `old words: ${a}${b && typeof b !== 'string' ? `; the new words ${b.agrees ? 'agree' : 'disagree'}` : ''}`);
  if (typeof b === 'string') return out('notChecked', `new words: ${b}`, judged);
  if (!a) return b!.agrees ? out('closer', 'a new line that agrees') : out('further', 'a new line that disagrees');
  if (a.agrees !== b!.agrees) return b!.agrees ? out('closer', 'now agrees') : out('further', 'no longer agrees');
  if (a.claim.kind !== b!.claim.kind || !a.errors || !b!.errors) return a.agrees ? out('same', 'both agree') : out('notChecked', 'both disagree, with nothing to measure both by');
  const better: string[] = [], worse: string[] = [];
  for (const [figure, was] of Object.entries(a.errors) as [keyof Errors, number][]) {
    const is = b!.errors[figure];
    if (is == null) continue;
    if (is < was - SAME_WITHIN) better.push(figure);
    else if (is > was + SAME_WITHIN) worse.push(figure);
  }
  if (worse.length) return out('further', `${worse.join(', ')} further off${better.length ? `; ${better.join(', ')} closer` : ''}`);
  return better.length ? out('closer', `${better.join(', ')} closer`) : out('same', a.agrees ? 'both agree' : 'both disagree by as much');
}

/** The timetable with each second pass of a bus at a stop counted as a bus too, where there is one for these lines. */
function withSecondPasses(t: AgencyTimetable, lines: readonly CardLine[]): AgencyTimetable | null {
  const departures = new Map<string, Departure[]>();
  for (const line of lines) {
    const ids = feedRouteIds(t, line), stop = line.stop ?? '';
    const again = (t.feed.again.get(stop) ?? []).filter(d => ids.has(d.routeId));
    const { start, end } = PERIOD_MINUTES[line.period];
    if (again.some(d => [d.min - MINUTES_PER_DAY, d.min, d.min + MINUTES_PER_DAY].some(m => m >= start && m < end))) departures.set(stop, [...(t.feed.departures.get(stop) ?? []), ...again]);
  }
  return departures.size ? { ...t, feed: { ...t.feed, departures: new Map([...t.feed.departures, ...departures]) } } : null;
}

/**
 * A station's line at the platform its card reads: of those its own buses board at, the one with the shortest wait in the line's part of
 * the day, then the most trips, then the opened one first (as buildStopRoutes picks it, CIV-7684).
 */
function whereItBoards(t: AgencyTimetable, line: CardLine | null): CardLine | null {
  if (!line?.cardStops) return line;
  const ids = feedRouteIds(t, line);
  const [usual] = timetables(t.feed, new Set([...ids].flatMap(id => (t.feed.starts.get(id) ?? []).map(s => s.serviceId))), line.day, t.releaseDate, t.window);
  const platforms = line.cardStops.map(stop => {
    const own = (t.feed.departures.get(stop) ?? []).filter(d => ids.has(d.routeId)
      && (line.directionId == null || d.dir === String(line.directionId)) && (!line.headsign || goesTo(d, line.headsign)));
    const { inPart } = partTimes(own.filter(d => usual?.has(d.serviceId)), line.period);
    return { stop, boards: own.length > 0, wait: inPart.length > 1 ? middleWait(gapsOf(inPart)) : Infinity, trips: inPart.length };
  }).filter(p => p.boards);
  const best = platforms.reduce<typeof platforms[number] | null>((a, b) => (!a || b.wait < a.wait || (b.wait === a.wait && b.trips > a.trips) ? b : a), null);
  return { ...line, stop: best?.stop ?? line.stop };
}

/** Old words against new ones; null for a build that doesn't show the line. */
export function compareLines(t: AgencyTimetable, openedBefore: CardLine | null, openedAfter: CardLine | null): Outcome {
  const before = whereItBoards(t, openedBefore), after = whereItBoards(t, openedAfter);
  const stops = [...new Set([before?.stop, after && !saysNothing(after.words) ? after.stop : null].filter((s): s is string => !!s))];
  const at = (line: CardLine | null, stop: string | null) => line && (stop ? { ...line, stop } : line);
  const read = (tt: AgencyTimetable) => (stops.length > 1 ? stops : [null]).map(stop => compareOnce(tt, at(before, stop), at(after, stop)));
  const results = read(t);
  if (results.some(r => r.change !== results[0].change)) return out('notChecked', 'the two builds measure at different stops, which answer differently', results.some(r => r.lost));
  const twice = withSecondPasses(t, [before, after].filter((l): l is CardLine => !!l));
  if (twice && read(twice).some(r => r.change !== results[0].change)) return out('notChecked', 'a bus passes this stop twice, and the answer depends on counting it once or twice', results.some(r => r.lost));
  if (read({ ...t, window: SOON_DAYS }).some(r => r.change !== results[0].change)) return out('notChecked', 'the timetable changes soon after the release date, and the answer depends on which is read', results.some(r => r.lost));
  return results[0];
}
