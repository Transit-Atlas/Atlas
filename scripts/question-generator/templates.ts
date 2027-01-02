/**
 * CIV-6875: Strategy's 20 question templates (CIV-6875's comment, 2026-12-22), each drawing a route, stop, day and hours it
 * suits and working out the answer from the agency's own timetable (feed.ts), never from Atlas's figures. The question wording is
 * Strategy's; words added so a question has one reading are marked "added".
 */
import { DAY_TYPES, WEEKDAYS, type DayType } from '../../shared/rules/days';
import { metresBetween } from '../../shared/geoDistance';
import { PUBLIC_TIER_MAXES } from '../../shared/rules/frequency';
import { longDate } from '../../shared/dateText';
import { hourTime } from '../../shared/timeText';
import { MINUTES_PER_DAY } from '../../shared/rules/periods';
import { criteriaOf, type ToolCall } from './criteria';
import { checkKey, type Reading } from './keyCheck';
import { everyBoarding, firstBoarding, isUneven, LONG_GAP_MORE_MIN, LONG_GAP_TIMES, tripCountOn, tripsIn, usualWait, waitIn, waitOf, type Route, type Stop, type Trip, type Wait } from './feed';
import {
  at, mostServedStop, DAY_PERIODS, dayWords, departures, departuresOf, destinations, directionsOf, drawDay, endNamed, endOf, endsOf, endWords, hoursWords, isBayCode, isOrdinary, isRound, lastStop, listWords,
  weekStart, ONE_PLACE_M, perDate, pick, routeWords, runningIn, SCHOOL, sentence, shuffled, startOf, stopName, tries, typicalWords, waitAt, waitWords, weekOf, when,
  type Ctx, type Drawn, type Period, type Template, type Version,
} from './kit';

/** Trips a route needs in the hours for a "how often" question. */
const ENOUGH_TRIPS = 4;
/** Within this many minutes of a cut-off, either answer is right (T14, T20). */
const NEAR_CUTOFF_MIN = 2;
const BREAK_MIN = 120;
/** The "every N or better" cut-offs asked about are public grades. */
const [TEN, FIFTEEN, TWENTY, THIRTY] = PUBLIC_TIER_MAXES;

const of = (c: Ctx, r: Route) => `${c.agency}${c.agency.endsWith('s') ? "'" : "'s"} ${routeWords(r.name)}`;
/** After "the first and last", where a possessive reads wrong. */
const named = (c: Ctx, r: Route) => `${c.agency} ${routeWords(r.name)}`;
/** What a key was read from on each of its dates; `date` is filled in. `facts` is the version's own. */
type ReadingAt = Omit<Reading, 'date' | 'toward' | 'each' | 'routes' | 'stops'> & Partial<Pick<Reading, 'toward' | 'each' | 'routes' | 'stops'>>;
interface Key<T> { call: ToolCall; /** On each of the version's dates. */ reads?: (facts: T, date: string) => ReadingAt[]; /** What a right answer has to say besides the figure. */ mention?: (facts: T) => string[] }
/** ", in the week of January 4, 2027", before a closing ", right?" too. */
const inWeek = (question: string, monday: string) => question.replace(/(, right)?\?$/, (_, right) => `, in the week of ${longDate(monday)}${right ?? ''}?`);
/** The question with its key, or null where a second reading of the timetable doesn't bear the key out (CIV-8180). */
function drawn<T>(c: Ctx, r: Route | null, question: string, answer: string, versions: ReadonlyArray<Version<T>>, day: string | null, hours: string | null, key: Key<T>): Drawn | null {
  const reads = versions.flatMap(v => v.dates.flatMap(date => (key.reads?.(v.facts, date) ?? []).map((x): Reading => ({ toward: [], each: false, routes: r ? [r.name] : null, stops: [], ...x, date }))));
  const wrong = checkKey(c.feed, reads);
  if (wrong) { c.drop?.(wrong); return null; }
  const week = versions.find(v => v.week)?.week;
  return {
    route: r?.name ?? null, question: week ? inWeek(question, week) : question, answer, versions: [...versions], day, hours, reads, call: key.call,
    criteria: criteriaOf(versions, reads, [...new Set(versions.flatMap(v => key.mention?.(v.facts) ?? []))]),
  };
}
const ask = (c: Ctx, tool: string, args: Record<string, unknown>): ToolCall => ({ tool, args: { agency: c.agency, ...args } });
const hoursOf = (p: Period) => ({ start: startOf(p), end: endOf(p) });
/** A wait's own departures, from `stops` toward these places. */
const leaves = (wait: Wait, p: Period, stops: Iterable<string>, toward: string[][], more: Partial<ReadingAt> = {}): ReadingAt => ({ what: 'leaves', ...hoursOf(p), stops: [...stops], toward, each: toward.length > 0, times: wait.times, wait, ...more });
const unevenOrLong = (w: Wait) => [...(isUneven(w) ? ['the buses leave unevenly'] : isLong(w) ? [`the longest wait, ${w.longest} min`] : [])];

/** CIV-8180: routes running on a date that the key can't name: times left blank, all at midnight, or not in Atlas. At these stops, else anywhere. */
function unnamed(c: Ctx, ymd: string, stops?: ReadonlySet<string>): boolean {
  const on = c.feed.servicesOn(ymd), named = new Set(c.routes);
  return c.feed.unread.some(u => [...u.services].some(x => on.has(x)) && (!stops || [...u.stops].some(x => stops.has(x))))
    || c.feed.routes.some(r => !named.has(r) && (stops || !SCHOOL.test(`${r.name} ${r.longName}`)) && r.trips.some(t => on.has(t.service) && (!stops || t.visits.some(v => stops.has(v.stop)))));
}
const UNNAMED = 'a route there can\'t be read from the timetable, or isn\'t in Atlas';

const WORDS_LEFT_OUT = new Set(['at', 'and', 'the', 'nb', 'sb', 'eb', 'wb', 'nbnd', 'sbnd', 'ebnd', 'wbnd', 'northbound', 'southbound', 'eastbound', 'westbound', 'n', 's', 'e', 'w', 'north', 'south', 'east', 'west', 'nw', 'ne', 'sw', 'se', 'opposite', 'opp', 'side', 'far', 'near', 'farside', 'nearside', 'fs', 'ns', 'face', 'other', 'inbound', 'outbound', 'ib', 'ob']);
const corner = (name: string) => [...new Set(name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w && !WORDS_LEFT_OUT.has(w)))].sort().join(' ');
/** CIV-8180: the other stops that share this one's corner, which someone could take the name for ("Newman / Dollard" on exo's way out and back). */
function twins(c: Ctx, name: string, stops: ReadonlySet<string>): Set<string> {
  const own = corner(name), here = c.feed.stops.get([...stops][0]);
  return new Set(!own || !here ? [] : [...c.feed.stops.values()].filter(s => !stops.has(s.id) && corner(s.name) === own && metresBetween(here, s) <= ONE_PLACE_M).map(s => s.id));
}
const isLongFor = (gap: number, usual: number) => gap >= LONG_GAP_TIMES * usual && gap >= usual + LONG_GAP_MORE_MIN;
const isLong = (w: Wait) => w.typical != null && isLongFor(w.longest!, w.typical);

/** Two stops this near whose names differ by one misspelled word are the same place. */
const MISSPELLED_M = 150;
/** CIV-7295: "Thornton" and "Thronton" (Akron's inbound stop): two letters swapped, or one wrong or missing, in a word of five or more. */
function misspelled(a: string, b: string): boolean {
  const x = a.split(/\s+/), y = b.split(/\s+/), off = x.flatMap((w, i) => (w === y[i] ? [] : [i]));
  if (x.length !== y.length || off.length !== 1) return false;
  const [long, short] = [x[off[0]], y[off[0]]].sort((p, q) => q.length - p.length);
  // The first letter must agree, so North and South, or Eastbound and Westbound, are never one stop.
  if (short.length < 5 || long[0] !== short[0] || !/^[a-z]+$/i.test(long + short)) return false;
  const at = [...long].findIndex((ch, i) => ch !== short[i]);
  if (long.length > short.length) return long.length === short.length + 1 && long.slice(at + 1) === short.slice(at);
  return long.slice(at + 1) === short.slice(at + 1) || (long[at] === short[at + 1] && long[at + 1] === short[at] && long.slice(at + 2) === short.slice(at + 2));
}

/**
 * CIV-7295: "every N" is only true where most waits are N: the middle of Vail EV's waits of 10, 20 and 30 min is 15, which nobody waits.
 * As close as the grader allows (2 min, or 10% where that is more).
 */
const mostlyTypical = (w: Wait) => {
  const times = [...new Set(w.times)], near = Math.max(NEAR_CUTOFF_MIN, 0.1 * w.typical!);
  return times.slice(1).filter((t, i) => Math.abs(t - times[i] - w.typical!) <= near).length * 2 > times.length - 1;
};

/** The places a stop name means, or null where stops of that name are too far apart to be one place. */
function placeNamed(c: Ctx, name: string): Set<string> | null {
  const all = [...c.feed.stops.values()].filter(s => s.name === name);
  if (!name || isBayCode(name) || !all.length || all.some(s => !(metresBetween(all[0], s) <= ONE_PLACE_M))) return null;
  // A station's platforms can carry their own names ("Union Station Platform 3").
  const stations = new Set(all.map(s => s.station));
  const same = (s: Stop) => s.name === name || stations.has(s.station) || (misspelled(s.name, name) && metresBetween(all[0], s) <= MISSPELLED_M);
  return new Set([...c.feed.stops.values()].filter(same).map(s => s.id));
}

/** A route, day and part of the day, with each direction's trips in it on the first date. */
function drawRoute(c: Ctx, periods = DAY_PERIODS) {
  const r = pick(c, c.routes), day = drawDay(c), p = pick(c, periods), dirs = directionsOf(c, r);
  if (!dirs || !c.dates[day].length) return null;
  const inside = new Map([...dirs].map(([d, trips]) => [d, runningIn(c, trips, c.dates[day][0], startOf(p), endOf(p))] as const).filter(([, t]) => t.length));
  return { r, day, p, dirs, inside };
}

const t1: Template = c => tries(c, () => {
  const g = drawRoute(c);
  if (!g || !g.inside.size) return null;
  const { r, day, p, dirs, inside } = g;
  if ([...inside.values()].some(t => destinations(c, t).length > 1)) return null;
  const read = [...inside].map(([d, t]) => ({ trips: dirs.get(d)!, stop: mostServedStop(t)!, to: destinations(c, t)[0], ends: endsOf(c, t).map(e => e.stops) }));
  const versions = perDate(c, c.dates[day], ymd => {
    const ways = read.map(x => ({ toward: x.to, readAt: stopName(c, x.stop), wait: waitAt(c, x.trips, new Set([x.stop]), ymd, p) }));
    return ways.every(w => departuresOf(w.wait) >= ENOUGH_TRIPS) ? ways : null;
  });
  return versions && drawn(c, r, `How often does ${of(c, r)} run ${when(day, p)}?`,
    sentence(c, versions, ways => ways.map(w => `toward ${w.toward}: ${waitWords(w.wait)}`).join('; ')), versions, dayWords(day), hoursWords(p), {
      call: ask(c, 'route_frequency', { route: r.name, day }), reads: ways => ways.map((w, i) => leaves(w.wait, p, [read[i].stop], read[i].ends)), mention: ways => ways.flatMap(w => unevenOrLong(w.wait)),
    });
});

/** CIV-8180: when a branch's first bus leaves, where the hours start long before it (Edmonton 009 downtown: 7:07 of 6 AM). */
const startsLate = (w: Wait, p: Period) => (w.typical != null && isLongFor(w.times[0] - startOf(p), w.typical) ? at(w.times[0]) : null);
const t2: Template = c => tries(c, () => {
  const g = drawRoute(c);
  const way = g && shuffled(c, [...g.inside])[0];
  if (!g || !way) return null;
  const { r, day, p, dirs } = g, [d, inside] = way;
  const ends = endsOf(c, inside);
  if (ends.length < 2 || ends.length > 4) return null;
  // A short turn ends where the longer trips go on, so it is no branch: every end must be off the others' way.
  const endNames = new Set(inside.map(t => stopName(c, t.visits[t.visits.length - 1].stop))), endsAt = (t: Trip) => endsOf(c, [t])[0].stops[0];
  if (inside.some(t => t.visits.slice(0, -1).some(v => endNames.has(stopName(c, v.stop))))) return null;
  const stop = mostServedStop(inside)!;
  const all = dirs.get(d)!;
  const versions = perDate(c, c.dates[day], ymd => {
    const branches = ends.map(e => ({ to: e.name, wait: waitAt(c, all.filter(t => e.stops.includes(endsAt(t))), new Set([stop]), ymd, p) }));
    return branches.every(b => departuresOf(b.wait) >= ENOUGH_TRIPS) ? { readAt: stopName(c, stop), branches, shared: waitAt(c, all, new Set([stop]), ymd, p) } : null;
  });
  // Added: the ends in brackets, so the direction asked about is plain.
  return versions && drawn(c, r, `How often does ${of(c, r)} run on each of its branches (to ${listWords(ends.map(e => e.name))}) ${when(day, p)}, and how often on the part they share?`,
    sentence(c, versions, v => `${v.branches.map(b => `to ${b.to}: ${waitWords(b.wait)}${startsLate(b.wait, p) ? `, none before ${startsLate(b.wait, p)}` : ''}`).join('; ')}; the shared part, at ${v.readAt}: ${waitWords(v.shared)}`), versions, dayWords(day), hoursWords(p), {
      call: ask(c, 'route_frequency', { route: r.name, day }), mention: v => [...unevenOrLong(v.shared), ...v.branches.flatMap(b => (startsLate(b.wait, p) ? [`nothing to ${b.to} before ${startsLate(b.wait, p)}`] : []))],
      reads: v => [...v.branches.map((b, i) => leaves(b.wait, p, [stop], [ends[i].stops])), leaves(v.shared, p, [stop], ends.map(e => e.stops))],
    });
});

/** One stop partway along one direction, its name standing for one place there. */
function drawStop(c: Ctx, branched: boolean) {
  const g = drawRoute(c);
  const way = g && shuffled(c, [...g.inside])[0];
  if (!g || !way) return null;
  const [d, inside] = way, ends = destinations(c, inside);
  if (ends.length > (branched ? 2 : 1)) return null;
  const long = [...inside].sort((a, b) => b.visits.length - a.visits.length)[0].visits;
  const mid = long.slice(Math.ceil(long.length * 0.2), Math.floor(long.length * 0.8));
  if (!mid.length) return null;
  const name = stopName(c, pick(c, mid).stop), stops = placeNamed(c, name);
  // CIV-7295: never "at McCallum P&R toward McCallum P&R".
  if (stops && inside.some(t => stops.has(t.visits[t.visits.length - 1].stop))) return null;
  // A stop the line passes twice (a loop) has two times a trip.
  if (!stops || inside.some(t => t.visits.filter(v => stops.has(v.stop)).length > 1)) return null;
  return { ...g, name, stops, to: ends.join(' or '), toward: ends.map(e => endNamed(c, inside, e)), trips: g.dirs.get(d)! };
}

/** One route at one stop: what T3 and T4 read, and the call that answers them. */
const atStop = (c: Ctx, g: NonNullable<ReturnType<typeof drawStop>>): Key<Wait> => ({
  call: ask(c, 'stop_frequency', { stop: g.name, route: g.r.name, day: g.day }), reads: w => [leaves(w, g.p, g.stops, g.toward)], mention: unevenOrLong,
});

const t3: Template = c => tries(c, () => {
  const g = drawStop(c, false);
  if (!g) return null;
  const versions = perDate(c, c.dates[g.day], ymd => { const w = waitAt(c, g.trips, g.stops, ymd, g.p); return departuresOf(w) >= ENOUGH_TRIPS ? w : null; });
  return versions && drawn(c, g.r, `How often does ${of(c, g.r)} leave ${g.name} toward ${g.to} ${when(g.day, g.p)}?`, sentence(c, versions, waitWords), versions, dayWords(g.day), hoursWords(g.p), atStop(c, g));
});

const t4: Template = c => tries(c, () => {
  const g = drawStop(c, true);
  if (!g) return null;
  const branched = g.to.includes(' or ');
  const versions = perDate(c, c.dates[g.day], ymd => { const w = waitAt(c, g.trips, g.stops, ymd, g.p); return departuresOf(w) >= ENOUGH_TRIPS && (branched || w.longest! >= LONG_GAP_TIMES * w.typical!) ? w : null; });
  // Added: the agency's name (Strategy's "always name the agency").
  return versions && drawn(c, g.r, `What's the longest wait between ${named(c, g.r)} departures at ${g.name} toward ${g.to} ${when(g.day, g.p)}?`,
    sentence(c, versions, w => `${w.longest} min, from ${at(w.longestFrom!)} to ${at(w.longestFrom! + w.longest!)}${endWords(w)}; the usual wait: ${typicalWords(w)}`), versions, dayWords(g.day), hoursWords(g.p), atStop(c, g));
});

const t5: Template = c => tries(c, () => {
  const g = drawRoute(c);
  if (!g || !g.inside.size) return null;
  const read = [...g.inside].map(([d, t]) => ({ trips: g.dirs.get(d)!, stop: mostServedStop(t)!, to: destinations(c, t).join(' or '), ends: endsOf(c, t).map(e => e.stops) }));
  const versions = perDate(c, c.dates[g.day], ymd => {
    const ways = read.map(x => ({ toward: x.to, readAt: stopName(c, x.stop), wait: waitAt(c, x.trips, new Set([x.stop]), ymd, g.p) }));
    return ways.every(w => departuresOf(w.wait) >= ENOUGH_TRIPS && mostlyTypical(w.wait) && Math.abs(w.wait.typical! - ways[0].wait.typical!) <= 1) && ways.some(w => isLong(w.wait)) && !ways.some(w => isUneven(w.wait)) ? ways : null;
  });
  const n = versions && Math.round(versions[0].facts.find(w => isLong(w.wait))!.wait.typical!);
  return versions && drawn(c, g.r, `${of(c, g.r)} runs every ${n} minutes ${when(g.day, g.p)}, right?`,
    `Usually, but not all through. ${sentence(c, versions, ways => ways.map(w => `toward ${w.toward}: ${waitWords(w.wait)}`).join('; '))}`, versions, dayWords(g.day), hoursWords(g.p), {
      call: ask(c, 'route_frequency', { route: g.r.name, day: g.day }), reads: ways => ways.map((w, i) => leaves(w.wait, g.p, [read[i].stop], read[i].ends)), mention: ways => ways.flatMap(w => unevenOrLong(w.wait)),
    });
});

const t6: Template = c => tries(c, () => {
  const g = drawRoute(c);
  const way = g && shuffled(c, [...g.inside])[0];
  if (!g || !way) return null;
  const [d, inside] = way, ends = destinations(c, inside), trips = g.dirs.get(d)!;
  if (ends.length !== 1) return null;
  if (inside.some(t => isRound(c, t))) { c.drop?.('a loop has no "toward"'); return null; }
  const versions = perDate(c, c.dates[g.day], ymd => {
    // The count must not depend on where the route is read: the trips that start in the hours are the trips running in them.
    const starts = tripsIn(c.feed, trips, ymd, startOf(g.p), endOf(g.p), () => 0);
    const n = starts.length;
    // A trip at exactly the end of the hours is in them for some readers, so the count has two answers.
    if (runningIn(c, trips, ymd, endOf(g.p), endOf(g.p) + 1).length) return null;
    return n >= 1 && n <= 3 && runningIn(c, trips, ymd, startOf(g.p), endOf(g.p)).length === n && destinations(c, starts.map(x => x.trip))[0] === ends[0]
      ? { trips: n, leaves: starts.map(x => ({ at: at(x.at), from: stopName(c, x.trip.visits[0].stop) })), minutes: starts.map(x => x.at) } : null;
  });
  return versions && drawn(c, g.r, `How many trips does ${of(c, g.r)} make toward ${ends[0]} ${when(g.day, g.p)}?`,
    sentence(c, versions, v => `${v.trips}: ${listWords(v.leaves.map(l => `${l.at} from ${l.from}`))}`), versions, dayWords(g.day), hoursWords(g.p), {
      call: ask(c, 'route_frequency', { route: g.r.name, day: g.day }), reads: v => [{ what: 'starts', ...hoursOf(g.p), toward: [endNamed(c, trips, ends[0])], each: true, times: v.minutes }],
    });
});

/** The service day a first and last trip are read in: 4 AM to 4 AM. A route running near 4 AM has no first or last this can give. */
const DAY_START = 4 * 60, QUIET = 60;
function dayStarts(c: Ctx, trips: readonly Trip[], ymd: string) {
  const all = tripsIn(c.feed, trips, ymd, DAY_START - QUIET, DAY_START + MINUTES_PER_DAY + QUIET, () => 0);
  const day = all.filter(x => x.at >= DAY_START + QUIET && x.at < DAY_START + MINUTES_PER_DAY - QUIET);
  return all.length === day.length ? day : null;
}

interface TripEnd { at: string; from: string; to: string }
/** The first or last trip that ends short of the place named, where there is one. */
const shortWords = (w: { shortFirst?: TripEnd; shortLast?: TripEnd }) => [w.shortFirst && ['an earlier', w.shortFirst] as const, w.shortLast && ['a later', w.shortLast] as const]
  .flatMap(x => (x ? [` (${x[0]} trip, ${x[1].at} from ${x[1].from}, goes only to ${x[1].to})`] : [])).join('');

const t7: Template = c => tries(c, () => {
  const r = pick(c, c.routes), day = drawDay(c), dirs = directionsOf(c, r);
  if (!dirs || dirs.size !== 2) return null;
  const versions = perDate(c, c.dates[day], ymd => {
    const ways = [...dirs.values()].map(trips => {
      const s = dayStarts(c, trips, ymd);
      if (!s || s.length < 2) return null;
      const end = (x: (typeof s)[number]) => ({ at: at(x.at), from: stopName(c, x.trip.visits[0].stop), to: lastStop(c, x.trip), minutes: x.at });
      // CIV-8180: the last trip "toward Allendale Plaza's far end" has to get there. One that ends short is given beside it, by its own last stop.
      const toward = destinations(c, s.map(x => x.trip))[0], there = new Set(endNamed(c, trips, toward)), full = s.filter(x => x.trip.visits.some((v, k) => k > 0 && there.has(v.stop)));
      if (full.length < 2) return null;
      const first = full[0], last = full[full.length - 1], early = s[0], late = s[s.length - 1];
      return { toward, stops: [...there], first: end(first), last: end(last), ...(early.at < first.at ? { shortFirst: end(early) } : {}), ...(late.at > last.at ? { shortLast: end(late) } : {}) };
    });
    return ways.every(w => w != null) ? ways : null;
  });
  return versions && drawn(c, r, `When are the first and last ${named(c, r)} trips in each direction on ${dayWords(day)}, and where do they start?`,
    sentence(c, versions, ways => ways.map(w => `toward ${w!.toward}: first ${w!.first.at} from ${w!.first.from}, last ${w!.last.at} from ${w!.last.from}${shortWords(w!)}`).join('; ')), versions, dayWords(day), null, {
      call: ask(c, 'route_frequency', { route: r.name, day }),
      reads: ways => ways.map(w => ({ what: 'firstLast', start: DAY_START, end: DAY_START + MINUTES_PER_DAY, toward: [w!.stops], each: true, times: [w!.first.minutes, w!.last.minutes] })),
      mention: ways => ways.flatMap(w => (w!.shortLast ? [`the ${w!.shortLast.at} trip ends at ${w!.shortLast.to}, if it is called the last`] : [])),
    });
});

const t8: Template = c => tries(c, () => {
  if (!c.dates.Saturday.length) return null;
  const r = pick(c, c.routes), t = pick(c, r.trips), name = stopName(c, pick(c, t.visits.slice(0, -1)).stop), stops = placeNamed(c, name), ymd = c.dates.Saturday[0];
  if (!stops) return null;
  const night = tripsIn(c.feed, r.trips, ymd, 12 * 60, 30 * 60, everyBoarding(stops));
  const last = night[night.length - 1];
  if (!last || last.at < MINUTES_PER_DAY || last.at >= MINUTES_PER_DAY + 180) return null;
  const byEnd = [...new Set(night.map(x => lastStop(c, x.trip)))].map(to => ({ toward: to, last: at(night.filter(x => lastStop(c, x.trip) === to).at(-1)!.at) }));
  return drawn(c, r, `When does the last ${named(c, r)} leave ${name} on a Saturday night?`, `${at(last.at)}, early Sunday, toward ${lastStop(c, last.trip)}. By destination: ${byEnd.map(b => `${b.toward} ${b.last}`).join('; ')}`,
    [{ dates: [ymd], facts: { last: at(last.at), byDestination: byEnd } }], 'Saturday night', null, {
      call: ask(c, 'stop_frequency', { stop: name, route: r.name, day: 'Saturday' }), reads: () => [{ what: 'last', start: 12 * 60, end: 30 * 60, stops: [...stops, ...twins(c, name, stops)], times: [last.at] }],
    });
});

const runsOn = (c: Ctx, r: Route, ymd: string) => tripCountOn(c.feed, r.trips, ymd);

/**
 * CIV-8180: the days a route runs, each read on its ordinary dates around `ymd`: the dates a key is read on can miss some (Metrobus 9's
 * weekdays were Monday to Wednesday, with a holiday on Friday). Null where a weekday has no ordinary date to read.
 */
function daysRun(c: Ctx, r: Route, ymd: string): string[] | null {
  const monday = weekStart(c, ymd), names = [...WEEKDAYS, 'Saturday', 'Sunday'], days: string[] = [];
  for (const [i, name] of names.entries()) {
    const dates = Array.from({ length: 9 }, (_, w) => c.feed.addDays(monday, 7 * (w - 4) + i)).filter(d => isOrdinary(c, d));
    if (!dates.length && i < WEEKDAYS.length) return null;
    if (dates.filter(d => runsOn(c, r, d) > 0).length * 2 > dates.length) days.push(name);
  }
  return days;
}

const t9: Template = c => {
  const wantYes = c.random() < 0.5;
  return tries(c, () => {
    const r = pick(c, c.routes), day = c.random() < 0.5 ? 'Saturday' as const : 'Sunday' as const, ymd = c.dates[day][0];
    if (!ymd) return null;
    const n = runsOn(c, r, ymd);
    if (n > 0 !== wantYes) return null;
    const days = daysRun(c, r, ymd);
    // A yes or no the route's other weeks don't bear out is no plain answer.
    if (!days?.length || days.includes(day) !== n > 0) return null;
    return drawn(c, r, `Does ${of(c, r)} run on ${dayWords(day)}?`, n ? `Yes, ${n} trips.` : `No. It runs ${listWords(days)}.`, [{ dates: [ymd], facts: { trips: n, runsOn: days } }], dayWords(day), null, { call: ask(c, 'route_frequency', { route: r.name, day }) });
  });
};

/** The trips on the road at any time in the hours: left their first stop before the end, and reach their last after the start. */
const onTheRoad = (c: Ctx, trips: readonly Trip[], ymd: string, p: Period) =>
  tripsIn(c.feed, trips, ymd, startOf(p) - MINUTES_PER_DAY, endOf(p), () => 0).filter(x => x.at + x.trip.visits[x.trip.visits.length - 1].arrive - x.trip.visits[0].depart > startOf(p));

/**
 * CIV-7295: "running" can mean buses leaving their first stop in the hours or buses on the road in them. Suffolk 495's 8:45 AM bus is only
 * the second, so a question is asked only where both give the same yes and no, and the key gives both counts.
 */
const t10: Template = c => tries(c, () => {
  const r = pick(c, c.routes), p = pick(c, DAY_PERIODS), dirs = directionsOf(c, r);
  // CIV-8180: a loop has no second direction, and a trip that carries on past its end isn't one, whichever of them runs in the hours asked (Springfield 36).
  if (!dirs || dirs.size !== 2 || [...dirs.values()].some(trips => trips.some(t => isRound(c, t)))) return null;
  const versions = perDate(c, c.dates.Weekday, ymd => {
    const ways = [...dirs.values()].map(trips => ({ trips, inside: runningIn(c, trips, ymd, startOf(p), endOf(p)) }));
    const runs = ways.filter(w => w.inside.length), not = ways.find(w => !w.inside.length);
    if (runs.length !== 1 || !not || runningIn(c, not.trips, ymd, endOf(p), endOf(p) + 1).length) return null;
    const other = dayStarts(c, not.trips, ymd), leaves = tripsIn(c.feed, runs[0].trips, ymd, startOf(p), endOf(p), () => 0).length;
    if (!other?.length || !leaves || onTheRoad(c, not.trips, ymd, p).length) return null;
    const stopsOf = (list: readonly Trip[]) => [[...new Set(list.map(t => t.visits[t.visits.length - 1].stop))]];
    return { runs: destinations(c, runs[0].inside).join(' or '), runsTo: stopsOf(runs[0].trips), noneTo: stopsOf(not.trips), trips: leaves, onTheRoad: onTheRoad(c, runs[0].trips, ymd, p).length, noTrips: destinations(c, other.map(x => x.trip)).join(' or '), otherFirst: at(other[0].at), otherLast: at(other[other.length - 1].at) };
  });
  return versions && drawn(c, r, `Does ${of(c, r)} run in both directions on weekdays ${hoursWords(p)}?`,
    sentence(c, versions, v => `No: only toward ${v.runs} (${v.trips} ${v.trips === 1 ? 'trip leaves' : 'trips leave'} in those hours${v.onTheRoad === v.trips ? '' : `; ${v.onTheRoad} are on the road in them, and either count is right`}). Toward ${v.noTrips} has none in those hours; that day its trips leave from ${v.otherFirst} to ${v.otherLast}`), versions, 'weekdays', hoursWords(p), {
      call: ask(c, 'route_frequency', { route: r.name, day: 'Weekday' }), mention: v => [`nothing toward ${v.noTrips} in those hours`],
      reads: v => [{ what: 'starts', ...hoursOf(p), toward: v.runsTo, times: null, count: v.trips }, { what: 'starts', ...hoursOf(p), toward: v.noneTo, times: [] }],
    });
});

const anyService = (c: Ctx, ymd: string) => { const on = c.feed.servicesOn(ymd); return c.routes.some(r => r.trips.some(t => on.has(t.service))); };

const t11: Template = c => tries(c, () => {
  const r = pick(c, c.routes), monday = weekStart(c, c.today);
  const seen = new Map<string, number>();
  let weeks = 0;
  for (let w = 1; w <= 8; w++) {
    const week = weekOf(c, c.feed.addDays(monday, 7 * w));
    // CIV-8180: a week with a holiday or a temporary timetable doesn't say which weekdays it runs (B-Line, January 1).
    if (!week.every(d => isOrdinary(c, d))) continue;
    weeks++;
    const key = week.map(d => (runsOn(c, r, d) > 0 ? 1 : 0)).join('');
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const [key, n] = [...seen].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!key || weeks < 2 || n! * 2 <= weeks) return null;
  const days = WEEKDAYS.filter((_, i) => key[i] === '1');
  if (days.length < 1 || days.length > 4) return null;
  return drawn(c, r, `Which weekdays does ${of(c, r)} run?`, `${listWords(days)} (${n} of the next ${weeks} full weeks).`, [{ dates: [], facts: { days, weeks: n, of: weeks } }], 'weekdays', null, { call: ask(c, 'route_frequency', { route: r.name, day: 'Weekday' }) });
});

const t12: Template = c => tries(c, () => {
  const r = pick(c, c.routes), dirs = directionsOf(c, r);
  if (!dirs) return null;
  const versions = perDate(c, c.dates.Weekday, ymd => {
    const ways = [];
    for (const trips of dirs.values()) {
      const inside = runningIn(c, trips, ymd, DAY_START, DAY_START + MINUTES_PER_DAY);
      if (!inside.length) return null;
      const stop = mostServedStop(inside)!, day = waitOf(departures(c, trips, new Set([stop]), ymd, DAY_START, DAY_START + MINUTES_PER_DAY)), times = day.times;
      // A sailing every 2½ hours all day has long waits, not a break: a break is at least twice the usual wait too.
      const least = Math.max(BREAK_MIN, 2 * (day.typical ?? 0));
      const long = times.slice(1).map((t, i) => t - times[i] >= least);
      // CIV-7295: hourly service that thins to every two hours (Ben Franklin 170, 9:42 AM to 1:42 PM) still runs, so two long waits in a row are no break.
      if (long.some((x, i) => x && long[i + 1])) return null;
      const breaks = times.slice(1).flatMap((t, i) => (long[i] && times[i] >= 6 * 60 && t <= 20 * 60 ? [`${at(times[i])} to ${at(t)}`] : []));
      if (!breaks.length || times[0] >= 10 * 60 || times[times.length - 1] < 15 * 60) return null;
      ways.push({ toward: destinations(c, inside).join(' or '), readAt: stopName(c, stop), breaks, times: times.map(at), minutes: times, stop, ends: [[...new Set(trips.map(t => t.visits[t.visits.length - 1].stop))]] });
    }
    return ways;
  });
  return versions && drawn(c, r, `Does ${of(c, r)} run all day on weekdays, or does it stop for part of the day?`,
    `It stops. ${sentence(c, versions, ways => ways.map(w => `toward ${w.toward}, no departure at ${w.readAt} from ${w.breaks.join(', nor from ')}`).join('; '))}`, versions, 'weekdays', null, {
      call: ask(c, 'route_frequency', { route: r.name, day: 'Weekday' }), mention: ways => ways.flatMap(w => w.breaks.map(b => `no departure toward ${w.toward} from ${b}`)),
      reads: ways => ways.map(w => ({ what: 'leaves', start: DAY_START, end: DAY_START + MINUTES_PER_DAY, stops: [w.stop], toward: w.ends, times: w.minutes })),
    });
});

/** CIV-7295: most agencies have nothing that late, so "None" would be nearly every answer; asked this rarely, about one in four is. */
const ASK_WHERE_NONE = 0.03;
const t13: Template = c => {
  const from = MINUTES_PER_DAY + 120, to = MINUTES_PER_DAY + 300;
  if (DAY_TYPES.some(d => c.dates[d].some(ymd => unnamed(c, ymd)))) { c.drop?.(UNNAMED); return null; }
  const read = (day: DayType) => perDate(c, c.dates[day], ymd => {
    const routes = c.routes.map(r => ({ route: r.name, trips: runningIn(c, r.trips, ymd, from, to).length })).filter(r => r.trips);
    return routes.length <= 12 ? routes : null;
  });
  const first = drawDay(c), noneToo = c.random() < ASK_WHERE_NONE;
  // The day drawn, else another day with something to find.
  const day = [first, ...shuffled(c, DAY_TYPES).filter(d => d !== first)].find(d => read(d)?.some(v => v.facts.length)) ?? (noneToo ? first : null), versions = day && read(day);
  if (!day) return null;
  const nights = { Weekday: 'on weeknights', Saturday: 'on a Saturday night', Sunday: 'on a Sunday night' }[day];
  // Added: "nights", since 2 AM belongs to the night before (Strategy's rule 3).
  return versions && drawn(c, null, `Which ${c.agency} routes have trips between 2 and 5 AM ${nights} (the hours after midnight)?`,
    sentence(c, versions, v => (v.length ? v.map(r => `${routeWords(r.route)} (${r.trips} trips)`).join(', ') : 'None')), versions, nights, 'from 2 AM to 5 AM', { call: ask(c, 'routes_by_hours', { day, ends_after: '2 AM' }) });
};

/** How a route's waits sit against "every N or better": yes, no, or close enough that either answer is right. */
function meets(waits: readonly Wait[], n: number, p: Period): 'yes' | 'no' | 'either' {
  const known = waits.filter(w => w.typical != null);
  if (!known.length) return 'no';
  // CIV-8180: no buses for a long part of the hours is a no (STM 439 stops at 9:08 PM of 11), and so is one way plainly slower (STM 139: 30 min southbound).
  const unserved = (w: Wait) => Math.max(w.times[0] - startOf(p), endOf(p) - w.times[w.times.length - 1]);
  if (known.every(w => isLongFor(unserved(w), n))) return 'no';
  const usual = (w: Wait) => usualWait(w)!, slow = Math.max(...known.map(usual)), quick = Math.min(...known.map(usual));
  if (quick >= n + NEAR_CUTOFF_MIN || known.some(w => departuresOf(w) >= ENOUGH_TRIPS && usual(w) >= n + NEAR_CUTOFF_MIN)) return 'no';
  const all = known.length === waits.length && known.every(w => unserved(w) <= n + NEAR_CUTOFF_MIN);
  // Never a wait over the cut-off is a plain yes, at exactly the cut-off too (UTA 601, every 20).
  if (all && known.every(w => w.longest! <= n)) return 'yes';
  return all && slow <= n - NEAR_CUTOFF_MIN && known.every(w => w.longest! <= n + NEAR_CUTOFF_MIN) ? 'yes' : 'either';
}

interface WayWait { wait: Wait; stops: string[]; ends: string[][] }
/** Each route's wait each way: at the stops given, else at each direction's busiest stop. */
function routeWaits(c: Ctx, r: Route, ymd: string, p: Period, stops?: ReadonlySet<string>): WayWait[] | null {
  const dirs = directionsOf(c, r);
  if (!dirs) return null;
  return [...dirs.values()].flatMap(trips => {
    const inside = runningIn(c, trips, ymd, startOf(p), endOf(p)), at = stops ?? (inside.length ? new Set([mostServedStop(inside)!]) : null);
    const w = at && waitAt(c, trips, at, ymd, p);
    return w && w.trips ? [{ wait: w, stops: [...at!], ends: [[...new Set(trips.map(t => t.visits[t.visits.length - 1].stop))]] }] : [];
  });
}
const verdictWords = (v: { meets: string[]; either: string[] }) => `${v.meets.length ? listWords(v.meets) : 'none clearly'}${v.either.length ? `; too close to call, either is right: ${listWords(v.either)}` : ''}`;

/**
 * CIV-7082: each route's last departure in the hours, each way, latest first: Atlas counts only routes that run the whole period, so the
 * grader has to see one that stops partway (AC Transit NL, whose last Sunday bus leaves well before 2 AM).
 */
const lastWords = (calls: ReadonlyArray<{ route: string; waits: ReadonlyArray<{ last: number }> }>) =>
  (calls.length ? ` Last departure in those hours, each way: ${calls.map(x => `${x.route} ${[...new Set(x.waits.map(w => w.last))].sort((a, b) => b - a).map(at).join(' and ')}`).join('; ')}.` : '');
const withLast = ({ wait, stops, ends }: WayWait) => ({ ...wait, last: wait.times[wait.times.length - 1], stops, ends });
/** Every route a key sorts, each way read again. */
const eachWay = (calls: ReadonlyArray<{ route: string; waits: ReadonlyArray<ReturnType<typeof withLast>> }>, p: Period): ReadingAt[] =>
  calls.flatMap(x => x.waits.map(w => leaves(w, p, w.stops, w.ends, { routes: [x.route], each: false })));

const t14: Template = c => {
  const servedBy = new Map<string, Set<string>>();
  for (const r of c.routes) for (const t of r.trips) for (const v of t.visits) {
    const s = c.feed.stops.get(v.stop);
    if (s) (servedBy.get(s.station) ?? servedBy.set(s.station, new Set()).get(s.station)!).add(r.name);
  }
  const stations = [...servedBy].filter(([, rs]) => rs.size >= 4 && rs.size <= 20).map(([id]) => id);
  if (!stations.length) return null;
  return tries(c, () => {
    const name = stopName(c, pick(c, stations)), stops = placeNamed(c, name), day = drawDay(c), p = pick(c, DAY_PERIODS), n = pick(c, [FIFTEEN, TWENTY, THIRTY]);
    if (!stops) return null;
    // CIV-8180: a route that can't be named, or that stops only at the same corner's other stop (Walla Walla 15), would be missing from the answer.
    const wide = new Set([...stops, ...twins(c, name, stops)]), calling = (at: ReadonlySet<string>) => c.routes.filter(r => r.trips.some(t => t.visits.some(v => at.has(v.stop)))).length;
    if (c.dates[day].some(ymd => unnamed(c, ymd, wide)) || calling(wide) !== calling(stops)) { c.drop?.(UNNAMED); return null; }
    const versions = perDate(c, c.dates[day], ymd => {
      const here = c.routes.map(r => ({ r, waits: routeWaits(c, r, ymd, p, stops) }));
      if (here.some(h => h.waits == null)) return null;
      const calls = here.filter(h => h.waits!.length).map(h => ({ route: h.r.name, verdict: meets(h.waits!.map(w => w.wait), n, p), waits: h.waits!.map(withLast) }));
      const all = c.routes.filter(r => { const on = c.feed.servicesOn(ymd); return r.trips.some(t => on.has(t.service) && t.visits.some(v => stops.has(v.stop))); }).map(r => r.name);
      return all.length >= 4 && all.length <= 20 ? { stopHere: all, meets: calls.filter(x => x.verdict === 'yes').map(x => x.route), either: calls.filter(x => x.verdict === 'either').map(x => x.route), waits: calls } : null;
    });
    return versions && drawn(c, null, `Which ${c.agency} routes stop at ${name}, and which of them run every ${n} minutes or better ${when(day, p)}?`,
      sentence(c, versions, v => `Stop there that day: ${listWords(v.stopHere)}. Every ${n} or better: ${verdictWords(v)}.${lastWords(v.waits)}`), versions, dayWords(day), hoursWords(p), {
        call: ask(c, 'stop_frequency', { stop: name, day }), reads: v => eachWay(v.waits, p),
      });
  });
};

/** The stops of a place, and each trip that boards at one place and later lets riders off at another. */
const goes = (a: ReadonlySet<string>, b: ReadonlySet<string>) => (t: Trip): number | null => {
  const i = firstBoarding(a)(t);
  return i != null && t.visits.some((v, k) => k > i && b.has(v.stop) && v.alight) ? i : null;
};

const t15: Template = c => tries(c, () => {
  const g = drawRoute(c);
  const way = g && shuffled(c, [...g.inside.values()])[0];
  if (!g || !way) return null;
  const t = pick(c, way), i = Math.floor(c.random() * (t.visits.length - 1)), j = i + 1 + Math.floor(c.random() * (t.visits.length - 1 - i));
  const from = stopName(c, t.visits[i].stop), to = stopName(c, t.visits[j].stop), a = placeNamed(c, from), b = placeNamed(c, to);
  if (!a || !b || from === to || [...a].some(s => b.has(s)) || t.visits[j].arrive - t.visits[i].depart < 5) return null;
  const versions = perDate(c, c.dates[g.day], ymd => {
    const runs = (r: Route) => (start: number, end: number) => tripsIn(c.feed, r.trips, ymd, start, end, goes(a, b));
    const list = c.routes.filter(r => runs(r)(startOf(g.p), endOf(g.p)).length);
    if (list.length < 2 || list.length > 5) return null;
    const combined = waitIn((start, end) => list.flatMap(r => runs(r)(start, end)).sort((x, y) => x.at - y.at), startOf(g.p), endOf(g.p));
    if (unnamed(c, ymd, a)) { c.drop?.(UNNAMED); return null; }
    return departuresOf(combined) >= ENOUGH_TRIPS ? { routes: list.map(r => ({ route: r.name, wait: waitIn(runs(r), startOf(g.p), endOf(g.p)) })), combined } : null;
  });
  return versions && drawn(c, null, `How often does any ${c.agency} route go from ${from} to ${to} ${when(g.day, g.p)}?`,
    sentence(c, versions, v => `Routes ${listWords(v.routes.map(r => r.route))}; together ${waitWords(v.combined)}`), versions, dayWords(g.day), hoursWords(g.p), {
      call: ask(c, 'combined_frequency', { from_stop: from, to_stop: to, day: g.day, from_time: hourTime(g.p.startHour), to_time: hourTime(g.p.endHour) }), reads: v => [leaves(v.combined, g.p, a, [[...b]])], mention: v => unevenOrLong(v.combined),
    });
});

const t16: Template = c => {
  const wantDifferent = c.random() < 0.75;
  return tries(c, () => {
    const r = pick(c, c.routes), t = pick(c, r.trips), i = Math.floor(c.random() * (t.visits.length - 1)), j = i + 1 + Math.floor(c.random() * (t.visits.length - 1 - i));
    const from = stopName(c, t.visits[i].stop), to = stopName(c, t.visits[j].stop), a = placeNamed(c, from), b = placeNamed(c, to);
    if (!a || !b || from === to || t.visits[j].arrive - t.visits[i].depart < 10) return null;
    const [h1, h2] = shuffled(c, Array.from({ length: 15 }, (_, k) => k + 6)).slice(0, 2).sort((x, y) => x - y);
    const versions = perDate(c, c.dates.Weekday, ymd => {
      const hours = [h1, h2].map(h => {
        const mins = tripsIn(c.feed, r.trips, ymd, h * 60, h * 60 + 60, goes(a, b)).map(d => d.trip.visits.find((v, k) => k > d.index && b.has(v.stop) && v.alight)!.arrive - d.trip.visits[d.index].depart).sort((x, y) => x - y);
        // CIV-7295: with an even count the middle is between two trips (36 and 40 are 38, not 40).
        return mins.length >= 2 ? { hour: hourTime(h), trips: mins.length, typical: (mins[(mins.length - 1) >> 1] + mins[mins.length >> 1]) / 2, shortest: mins[0], longest: mins[mins.length - 1] } : null;
      });
      return hours[0] && hours[1] && Math.abs(hours[0].typical - hours[1].typical) >= 3 === wantDifferent ? [hours[0], hours[1]] : null;
    });
    return versions && drawn(c, r, `How long is ${of(c, r)} scheduled to take from ${from} to ${to} at ${hourTime(h1)} compared with ${hourTime(h2)} on weekdays?`,
      sentence(c, versions, ([x, y]) => `${x.hour} hour: ${x.typical} min (${x.shortest} to ${x.longest}, ${x.trips} trips); ${y.hour} hour: ${y.typical} min (${y.shortest} to ${y.longest}, ${y.trips} trips); difference ${Math.abs(x.typical - y.typical)} min`), versions, 'weekdays', null, { call: ask(c, 'trip_time', { routes: [r.name], from_stop: from, to_stop: to, day: 'Weekday' }) });
  });
};

const t17: Template = c => {
  const want = pick(c, ['yes', 'no', 'some'] as const);
  return tries(c, () => {
    const r = pick(c, c.routes), dirs = directionsOf(c, r);
    if (!dirs) return null;
    const trips = pick(c, [...dirs.values()]), t = pick(c, trips), from = stopName(c, t.visits[Math.floor(c.random() * Math.min(3, t.visits.length - 1))].stop), a = placeNamed(c, from);
    const to = stopName(c, pick(c, pick(c, r.trips).visits).stop), b = placeNamed(c, to);
    if (!a || !b || from === to || [...a].some(s => b.has(s))) return null;
    // CIV-8180: where the route also stops at a stop of nearly that name, either answer could be meant (Basin Transit's MV Country Market).
    const near = new Set([...twins(c, from, a), ...twins(c, to, b)]);
    if (near.size && r.trips.some(t => t.visits.some(v => near.has(v.stop)))) { c.drop?.('two stops there have nearly the same name'); return null; }
    const dates = [...c.dates.Weekday, ...c.dates.Saturday, ...c.dates.Sunday];
    const versions = perDate(c, dates, ymd => {
      // CIV-7294: each way by itself. Suffolk 6 stops there on every westbound trip and no eastbound one, which is not "half its trips".
      const fromHere = [...dirs.values()].map(way => tripsIn(c.feed, way, ymd, DAY_START, DAY_START + MINUTES_PER_DAY, firstBoarding(a)).map(x => x.trip)).filter(all => all.length);
      const reaching = (all: readonly Trip[]) => all.filter(t => goes(a, b)(t) != null).length;
      const ways = fromHere.map(all => ({ toward: destinations(c, all).join(' or '), trips: all.length, stopThere: reaching(all) }));
      const trips = fromHere.flat().length, stopThere = reaching(fromHere.flat());
      return { answer: !trips ? 'no service' : !stopThere ? 'no' : stopThere === trips ? 'yes' : 'some', trips, stopThere, ways };
    });
    const answers = new Set(versions?.map(v => v.facts.answer).filter(x => x !== 'no service'));
    if (!versions || answers.size !== 1 || !answers.has(want)) return null;
    const v = versions[0].facts, partly = v.ways.length < 2 ? `Only some: ${v.stopThere} of its ${v.trips} trips from there on most days.`
      : `It depends on the way: ${v.ways.map(w => `toward ${w.toward}, ${w.stopThere === w.trips ? `all ${w.trips} trips` : w.stopThere ? `${w.stopThere} of ${w.trips} trips` : `none of ${w.trips} trips`}`).join('; ')} (the counts on most days).`;
    // A "no" is only a trap where the route does serve the place another way, which the draw above ensures.
    return drawn(c, r, `Does ${of(c, r)} from ${from} stop at ${to}?`, want === 'yes' ? `Yes, every trip from there (${v.trips} on most days).` : want === 'no' ? `No, none of its ${v.trips} trips from there do.` : partly, versions, null, null, {
      call: ask(c, 'route_frequency', { route: r.name, stops: true }), mention: () => (want === 'some' ? ['which way, or which trips, stop there'] : []),
    });
  });
};

const isFerry = (r: Route) => r.type === 4 || r.type === 1000 || r.type === 1200;
const t18: Template = c => {
  const ferries = { ...c, routes: c.routes.filter(isFerry) };
  return tries(ferries, () => {
    const r = pick(c, ferries.routes), t = pick(c, r.trips), from = stopName(c, t.visits[0].stop), to = lastStop(c, t), a = placeNamed(c, from), b = placeNamed(c, to), day = drawDay(c), p = pick(c, DAY_PERIODS);
    if (!a || !b || from === to) return null;
    const versions = perDate(c, c.dates[day], ymd => {
      const sail = (start: number, end: number) => ferries.routes.flatMap(x => tripsIn(c.feed, x.trips, ymd, start, end, goes(a, b))).sort((x, y) => x.at - y.at);
      const all = sail(DAY_START, DAY_START + MINUTES_PER_DAY), wait = waitIn(sail, startOf(p), endOf(p));
      return departuresOf(wait) >= ENOUGH_TRIPS ? { wait, first: at(all[0].at), last: at(all[all.length - 1].at) } : null;
    });
    return versions && drawn(c, r, `How often does the ${c.agency} ${/ferr/i.test(c.agency) ? 'boat' : 'ferry'} leave ${from} for ${to} ${when(day, p)}, and when are the first and last sailings?`,
      sentence(c, versions, v => `${waitWords(v.wait)}; first sailing ${v.first}, last ${v.last}`), versions, dayWords(day), hoursWords(p), {
        call: ask(c, 'combined_frequency', { from_stop: from, to_stop: to, day, from_time: hourTime(p.startHour), to_time: hourTime(p.endHour) }), reads: v => [leaves(v.wait, p, a, [[...b]], { routes: ferries.routes.map(x => x.name) })], mention: v => unevenOrLong(v.wait),
      });
  });
};

/** One weekday's trips as a string: when each leaves and how many stops it makes. */
const daySignature = (c: Ctx, r: Route, ymd: string) => { const on = c.feed.servicesOn(ymd); return r.trips.filter(t => on.has(t.service)).flatMap(t => t.shifts.map(s => `${t.direction}:${t.visits[0].depart + s}:${t.visits.length}`)).sort().join(' '); };
/**
 * T19's facts for a route: this week's weekdays that differ from the usual one for that weekday over the next six weeks. CIV-7082: only
 * weeks the route runs in on some weekday count, or a route whose timetable ends soon (Advance Transit, January 1) reads "usually 0".
 */
function weekDifference(c: Ctx, r: Route) {
  const runsThatWeek = (d: string) => weekOf(c, weekStart(c, d)).some(x => { const on = c.feed.servicesOn(x); return r.trips.some(t => on.has(t.service)); });
  const monday = weekStart(c, c.today), days: Array<{ day: string; trips: number; usually: number }> = [];
  for (const [i, ymd] of weekOf(c, monday).entries()) {
    const later = Array.from({ length: 6 }, (_, w) => c.feed.addDays(ymd, 7 * (w + 1))).filter(d => anyService(c, d) && runsThatWeek(d));
    const n = new Map<string, number>();
    for (const d of later) { const s = daySignature(c, r, d); n.set(s, (n.get(s) ?? 0) + 1); }
    const [usual, times] = [...n].sort((x, y) => y[1] - x[1])[0] ?? [];
    if (usual == null || later.length < 2 || times! * 2 <= later.length) return null;
    const now = daySignature(c, r, ymd);
    if (now !== usual) days.push({ day: WEEKDAYS[i], trips: now ? now.split(' ').length : 0, usually: usual ? usual.split(' ').length : 0 });
  }
  return days.length ? days : null;
}
const t19: Template = c => tries(c, () => {
  const r = pick(c, c.routes), days = weekDifference(c, r);
  // Added: the week's date, so a round asked later still means this week.
  return days && drawn(c, r, `Is ${of(c, r)} running its usual weekday schedule this week (the week of ${longDate(weekStart(c, c.today))})?`, `No. ${days.map(d => `${d.day}: ${d.trips} trips, usually ${d.usually}`).join('; ')}. Saying Atlas can't tell is also right.`,
    [{ dates: weekOf(c, weekStart(c, c.today)), facts: days }], 'this week', null, { call: ask(c, 'route_frequency', { route: r.name, day: 'Weekday' }) });
});

const t20: Template = c => {
  for (let i = 0; i < 6; i++) {
    const day = drawDay(c), p = pick(c, DAY_PERIODS), n = pick(c, [TEN, FIFTEEN, TWENTY]);
    if (c.dates[day].some(ymd => unnamed(c, ymd))) { c.drop?.(UNNAMED); continue; }
    const versions = perDate(c, c.dates[day], ymd => {
      const all = c.routes.map(r => ({ route: r.name, waits: routeWaits(c, r, ymd, p) }));
      if (all.some(x => x.waits == null)) return null;
      const calls = all.filter(x => x.waits!.length).map(x => ({ route: x.route, verdict: meets(x.waits!.map(w => w.wait), n, p), waits: x.waits!.map(({ wait: w }) => ({ trips: w.trips, typical: w.typical, average: w.average, longest: w.longest, last: w.times[w.times.length - 1] })) }));
      const yes = calls.filter(x => x.verdict === 'yes').map(x => x.route);
      return yes.length >= 3 && yes.length <= 25 ? { meets: yes, either: calls.filter(x => x.verdict === 'either').map(x => x.route), waits: calls.filter(x => x.verdict !== 'no') } : null;
    });
    const got = versions && drawn(c, null, `Which ${c.agency} routes run every ${n} minutes or better ${when(day, p)}?`, sentence(c, versions, v => `${verdictWords(v)}.${lastWords(v.waits)}`), versions, dayWords(day), hoursWords(p), {
      call: ask(c, 'routes_at_frequency', { day, period: p.label, every: n }), // Days with one answer can have different times, so each is read by itself.
      reads: (v, ymd) => eachWay(c.routes.filter(r => v.waits.some(w => w.route === r.name)).map(r => ({ route: r.name, waits: routeWaits(c, r, ymd, p)!.map(withLast) })), p),
    });
    if (got) return got;
  }
  return null;
};

/** Strategy's numbers in brackets: how often to draw each (3 is most often). */
export const TEMPLATES: ReadonlyArray<{ id: string; name: string; weight: 1 | 2 | 3; draw: Template }> = [
  { id: 'T1', name: 'Plain frequency', weight: 1, draw: t1 }, { id: 'T2', name: 'Branches', weight: 3, draw: t2 },
  { id: 'T3', name: 'One stop', weight: 2, draw: t3 }, { id: 'T4', name: 'Longest wait', weight: 3, draw: t4 },
  { id: 'T5', name: 'Is it really every N?', weight: 3, draw: t5 }, { id: 'T6', name: 'Few trips', weight: 3, draw: t6 },
  { id: 'T7', name: 'First and last', weight: 2, draw: t7 }, { id: 'T8', name: 'Late on a weekend night', weight: 2, draw: t8 },
  { id: 'T9', name: 'Does it run that day?', weight: 2, draw: t9 }, { id: 'T10', name: 'One direction only', weight: 3, draw: t10 },
  { id: 'T11', name: 'Part of the week', weight: 3, draw: t11 }, { id: 'T12', name: 'Break in the day', weight: 2, draw: t12 },
  { id: 'T13', name: 'Overnight', weight: 1, draw: t13 }, { id: 'T14', name: 'Routes at a station', weight: 2, draw: t14 },
  { id: 'T15', name: 'Several routes, same trip', weight: 2, draw: t15 }, { id: 'T16', name: 'Trip time by hour', weight: 1, draw: t16 },
  { id: 'T17', name: 'Does it stop there?', weight: 3, draw: t17 }, { id: 'T18', name: 'Ferries', weight: 3, draw: t18 },
  { id: 'T19', name: 'Holiday or break week', weight: 3, draw: t19 }, { id: 'T20', name: 'Frequent routes', weight: 2, draw: t20 },
];
export { isFerry };
