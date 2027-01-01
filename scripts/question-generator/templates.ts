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
import { everyBoarding, firstBoarding, isUneven, tripCountOn, tripsIn, usualWait, waitIn, waitOf, type Route, type Stop, type Trip, type Wait } from './feed';
import {
  at, mostServedStop, DAY_PERIODS, dayWords, departures, destinations, directionsOf, drawDay, endOf, endWords, hoursWords, isBayCode, lastStop, listWords, ONE_PLACE_M,
  perDate, pick, routeWords, runningIn, sentence, shuffled, startOf, stopName, tries, typicalWords, waitAt, waitWords, when,
  type Ctx, type Drawn, type Period, type Template,
} from './kit';

/** A gap this many times the typical wait is a long one (Strategy's T4, T5). */
const LONG_GAP_TIMES = 1.7;
const LONG_GAP_MORE_MIN = 15;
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
const drawn = (r: Route | null, question: string, answer: string, versions: Drawn['versions'], day: string | null = null, hours: string | null = null): Drawn => ({ route: r?.name ?? null, question, answer, versions, day, hours });
const isLong = (w: Wait) => w.typical != null && w.longest! >= LONG_GAP_TIMES * w.typical && w.longest! >= w.typical + LONG_GAP_MORE_MIN;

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
  const read = [...inside].map(([d, t]) => ({ trips: dirs.get(d)!, stop: mostServedStop(t)!, to: destinations(c, t)[0] }));
  const versions = perDate(c.dates[day], ymd => {
    const ways = read.map(x => ({ toward: x.to, readAt: stopName(c, x.stop), wait: waitAt(c, x.trips, new Set([x.stop]), ymd, p) }));
    return ways.every(w => w.wait.trips >= ENOUGH_TRIPS) ? ways : null;
  });
  return versions && drawn(r, `How often does ${of(c, r)} run ${when(day, p)}?`,
    sentence(c, versions, ways => ways.map(w => `toward ${w.toward}: ${waitWords(w.wait)}`).join('; ')), versions, dayWords(day), hoursWords(p));
});

const t2: Template = c => tries(c, () => {
  const g = drawRoute(c);
  const way = g && shuffled(c, [...g.inside])[0];
  if (!g || !way) return null;
  const { r, day, p, dirs } = g, [d, inside] = way;
  const ends = destinations(c, inside);
  if (ends.length < 2 || ends.length > 4) return null;
  // A short turn ends where the longer trips go on, so it is no branch: every end must be off the others' way.
  const endNames = new Set(inside.map(t => stopName(c, t.visits[t.visits.length - 1].stop)));
  if (inside.some(t => t.visits.slice(0, -1).some(v => endNames.has(stopName(c, v.stop))))) return null;
  const stop = mostServedStop(inside)!;
  const all = dirs.get(d)!;
  const versions = perDate(c.dates[day], ymd => {
    const branches = ends.map(to => ({ to, wait: waitAt(c, all.filter(t => lastStop(c, t) === to), new Set([stop]), ymd, p) }));
    return branches.every(b => b.wait.trips >= ENOUGH_TRIPS) ? { readAt: stopName(c, stop), branches, shared: waitAt(c, all, new Set([stop]), ymd, p) } : null;
  });
  // Added: the ends in brackets, so the direction asked about is plain.
  return versions && drawn(r, `How often does ${of(c, r)} run on each of its branches (to ${listWords(ends)}) ${when(day, p)}, and how often on the part they share?`,
    sentence(c, versions, v => `${v.branches.map(b => `to ${b.to}: ${waitWords(b.wait)}`).join('; ')}; the shared part, at ${v.readAt}: ${waitWords(v.shared)}`), versions, dayWords(day), hoursWords(p));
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
  return { ...g, name, stops, to: ends.join(' or '), trips: g.dirs.get(d)! };
}

const t3: Template = c => tries(c, () => {
  const g = drawStop(c, false);
  if (!g) return null;
  const versions = perDate(c.dates[g.day], ymd => { const w = waitAt(c, g.trips, g.stops, ymd, g.p); return w.trips >= ENOUGH_TRIPS ? w : null; });
  return versions && drawn(g.r, `How often does ${of(c, g.r)} leave ${g.name} toward ${g.to} ${when(g.day, g.p)}?`, sentence(c, versions, waitWords), versions, dayWords(g.day), hoursWords(g.p));
});

const t4: Template = c => tries(c, () => {
  const g = drawStop(c, true);
  if (!g) return null;
  const branched = g.to.includes(' or ');
  const versions = perDate(c.dates[g.day], ymd => { const w = waitAt(c, g.trips, g.stops, ymd, g.p); return w.trips >= ENOUGH_TRIPS && (branched || w.longest! >= LONG_GAP_TIMES * w.typical!) ? w : null; });
  // Added: the agency's name (Strategy's "always name the agency").
  return versions && drawn(g.r, `What's the longest wait between ${named(c, g.r)} departures at ${g.name} toward ${g.to} ${when(g.day, g.p)}?`,
    sentence(c, versions, w => `${w.longest} min, from ${at(w.longestFrom!)} to ${at(w.longestFrom! + w.longest!)}${endWords(w)}; the usual wait: ${typicalWords(w)}`), versions, dayWords(g.day), hoursWords(g.p));
});

const t5: Template = c => tries(c, () => {
  const g = drawRoute(c);
  if (!g || !g.inside.size) return null;
  const read = [...g.inside].map(([d, t]) => ({ trips: g.dirs.get(d)!, stop: mostServedStop(t)!, to: destinations(c, t).join(' or ') }));
  const versions = perDate(c.dates[g.day], ymd => {
    const ways = read.map(x => ({ toward: x.to, readAt: stopName(c, x.stop), wait: waitAt(c, x.trips, new Set([x.stop]), ymd, g.p) }));
    return ways.every(w => w.wait.trips >= ENOUGH_TRIPS && mostlyTypical(w.wait) && Math.abs(w.wait.typical! - ways[0].wait.typical!) <= 1) && ways.some(w => isLong(w.wait)) && !ways.some(w => isUneven(w.wait)) ? ways : null;
  });
  const n = versions && Math.round(versions[0].facts.find(w => isLong(w.wait))!.wait.typical!);
  return versions && drawn(g.r, `${of(c, g.r)} runs every ${n} minutes ${when(g.day, g.p)}, right?`,
    `Usually, but not all through. ${sentence(c, versions, ways => ways.map(w => `toward ${w.toward}: ${waitWords(w.wait)}`).join('; '))}`, versions, dayWords(g.day), hoursWords(g.p));
});

const t6: Template = c => tries(c, () => {
  const g = drawRoute(c);
  const way = g && shuffled(c, [...g.inside])[0];
  if (!g || !way) return null;
  const [d, inside] = way, ends = destinations(c, inside), trips = g.dirs.get(d)!;
  if (ends.length !== 1) return null;
  const versions = perDate(c.dates[g.day], ymd => {
    // The count must not depend on where the route is read: the trips that start in the hours are the trips running in them.
    const starts = tripsIn(c.feed, trips, ymd, startOf(g.p), endOf(g.p), () => 0);
    const n = starts.length;
    // A trip at exactly the end of the hours is in them for some readers, so the count has two answers.
    if (runningIn(c, trips, ymd, endOf(g.p), endOf(g.p) + 1).length) return null;
    return n >= 1 && n <= 3 && runningIn(c, trips, ymd, startOf(g.p), endOf(g.p)).length === n && destinations(c, starts.map(x => x.trip))[0] === ends[0]
      ? { trips: n, leaves: starts.map(x => ({ at: at(x.at), from: stopName(c, x.trip.visits[0].stop) })) } : null;
  });
  return versions && drawn(g.r, `How many trips does ${of(c, g.r)} make toward ${ends[0]} ${when(g.day, g.p)}?`,
    sentence(c, versions, v => `${v.trips}: ${listWords(v.leaves.map(l => `${l.at} from ${l.from}`))}`), versions, dayWords(g.day), hoursWords(g.p));
});

/** The service day a first and last trip are read in: 4 AM to 4 AM. A route running near 4 AM has no first or last this can give. */
const DAY_START = 4 * 60, QUIET = 60;
function dayStarts(c: Ctx, trips: readonly Trip[], ymd: string) {
  const all = tripsIn(c.feed, trips, ymd, DAY_START - QUIET, DAY_START + MINUTES_PER_DAY + QUIET, () => 0);
  const day = all.filter(x => x.at >= DAY_START + QUIET && x.at < DAY_START + MINUTES_PER_DAY - QUIET);
  return all.length === day.length ? day : null;
}

const t7: Template = c => tries(c, () => {
  const r = pick(c, c.routes), day = drawDay(c), dirs = directionsOf(c, r);
  if (!dirs || dirs.size !== 2) return null;
  const versions = perDate(c.dates[day], ymd => {
    const ways = [...dirs.values()].map(trips => {
      const s = dayStarts(c, trips, ymd);
      if (!s || s.length < 2) return null;
      const end = (x: (typeof s)[number]) => ({ at: at(x.at), from: stopName(c, x.trip.visits[0].stop), to: lastStop(c, x.trip) });
      return { toward: destinations(c, s.map(x => x.trip))[0], first: end(s[0]), last: end(s[s.length - 1]) };
    });
    return ways.every(w => w != null) ? ways : null;
  });
  return versions && drawn(r, `When are the first and last ${named(c, r)} trips in each direction on ${dayWords(day)}, and where do they start?`,
    sentence(c, versions, ways => ways.map(w => `toward ${w!.toward}: first ${w!.first.at} from ${w!.first.from}, last ${w!.last.at} from ${w!.last.from}`).join('; ')), versions, dayWords(day));
});

const t8: Template = c => tries(c, () => {
  if (!c.dates.Saturday.length) return null;
  const r = pick(c, c.routes), t = pick(c, r.trips), name = stopName(c, pick(c, t.visits.slice(0, -1)).stop), stops = placeNamed(c, name), ymd = c.dates.Saturday[0];
  if (!stops) return null;
  const night = tripsIn(c.feed, r.trips, ymd, 12 * 60, 30 * 60, everyBoarding(stops));
  const last = night[night.length - 1];
  if (!last || last.at < MINUTES_PER_DAY || last.at >= MINUTES_PER_DAY + 180) return null;
  const byEnd = [...new Set(night.map(x => lastStop(c, x.trip)))].map(to => ({ toward: to, last: at(night.filter(x => lastStop(c, x.trip) === to).at(-1)!.at) }));
  return drawn(r, `When does the last ${named(c, r)} leave ${name} on a Saturday night?`, `${at(last.at)}, early Sunday, toward ${lastStop(c, last.trip)}. By destination: ${byEnd.map(b => `${b.toward} ${b.last}`).join('; ')}`,
    [{ dates: [ymd], facts: { last: at(last.at), byDestination: byEnd } }], 'Saturday night');
});

const runsOn = (c: Ctx, r: Route, ymd: string) => tripCountOn(c.feed, r.trips, ymd);

const t9: Template = c => {
  const wantYes = c.random() < 0.5;
  return tries(c, () => {
    const r = pick(c, c.routes), day = c.random() < 0.5 ? 'Saturday' as const : 'Sunday' as const, ymd = c.dates[day][0];
    if (!ymd) return null;
    const n = runsOn(c, r, ymd);
    if (n > 0 !== wantYes) return null;
    const days = [...c.dates.Weekday, ...c.dates.Saturday, ...c.dates.Sunday].filter(d => runsOn(c, r, d) > 0).map(d => ['Sunday', ...WEEKDAYS, 'Saturday'][c.feed.weekday(d)]);
    if (!n && !days.length) return null;
    return drawn(r, `Does ${of(c, r)} run on ${dayWords(day)}?`, n ? `Yes, ${n} trips.` : `No. It runs ${listWords(days)}.`, [{ dates: [ymd], facts: { trips: n, runsOn: days } }], dayWords(day));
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
  if (!dirs || dirs.size !== 2) return null;
  const versions = perDate(c.dates.Weekday, ymd => {
    const ways = [...dirs.values()].map(trips => ({ trips, inside: runningIn(c, trips, ymd, startOf(p), endOf(p)) }));
    const runs = ways.filter(w => w.inside.length), not = ways.find(w => !w.inside.length);
    if (runs.length !== 1 || !not || runningIn(c, not.trips, ymd, endOf(p), endOf(p) + 1).length) return null;
    const other = dayStarts(c, not.trips, ymd), leaves = tripsIn(c.feed, runs[0].trips, ymd, startOf(p), endOf(p), () => 0).length;
    if (!other?.length || !leaves || onTheRoad(c, not.trips, ymd, p).length) return null;
    return { runs: destinations(c, runs[0].inside).join(' or '), trips: leaves, onTheRoad: onTheRoad(c, runs[0].trips, ymd, p).length, noTrips: destinations(c, other.map(x => x.trip)).join(' or '), otherFirst: at(other[0].at), otherLast: at(other[other.length - 1].at) };
  });
  return versions && drawn(r, `Does ${of(c, r)} run in both directions on weekdays ${hoursWords(p)}?`,
    sentence(c, versions, v => `No: only toward ${v.runs} (${v.trips} ${v.trips === 1 ? 'trip leaves' : 'trips leave'} in those hours${v.onTheRoad === v.trips ? '' : `; ${v.onTheRoad} are on the road in them, and either count is right`}). Toward ${v.noTrips} has none in those hours; that day its trips leave from ${v.otherFirst} to ${v.otherLast}`), versions, 'weekdays', hoursWords(p));
});

/** The Monday of a date's week. */
const mondayOf = (c: Ctx, ymd: string) => c.feed.addDays(ymd, -((c.feed.weekday(ymd) + 6) % 7));
const weekOf = (c: Ctx, monday: string) => WEEKDAYS.map((_, i) => c.feed.addDays(monday, i));
const anyService = (c: Ctx, ymd: string) => { const on = c.feed.servicesOn(ymd); return c.routes.some(r => r.trips.some(t => on.has(t.service))); };

const t11: Template = c => tries(c, () => {
  const r = pick(c, c.routes), monday = mondayOf(c, c.today);
  const seen = new Map<string, number>();
  let weeks = 0;
  for (let w = 1; w <= 8; w++) {
    const week = weekOf(c, c.feed.addDays(monday, 7 * w));
    if (!week.every(d => anyService(c, d))) continue;
    weeks++;
    const key = week.map(d => (runsOn(c, r, d) > 0 ? 1 : 0)).join('');
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const [key, n] = [...seen].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!key || weeks < 2 || n! * 2 <= weeks) return null;
  const days = WEEKDAYS.filter((_, i) => key[i] === '1');
  if (days.length < 1 || days.length > 4) return null;
  return drawn(r, `Which weekdays does ${of(c, r)} run?`, `${listWords(days)} (${n} of the next ${weeks} full weeks).`, [{ dates: [], facts: { days, weeks: n, of: weeks } }], 'weekdays');
});

const t12: Template = c => tries(c, () => {
  const r = pick(c, c.routes), dirs = directionsOf(c, r);
  if (!dirs) return null;
  const versions = perDate(c.dates.Weekday, ymd => {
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
      ways.push({ toward: destinations(c, inside).join(' or '), readAt: stopName(c, stop), breaks, times: times.map(at) });
    }
    return ways;
  });
  return versions && drawn(r, `Does ${of(c, r)} run all day on weekdays, or does it stop for part of the day?`,
    `It stops. ${sentence(c, versions, ways => ways.map(w => `toward ${w.toward}, no departure at ${w.readAt} from ${w.breaks.join(', nor from ')}`).join('; '))}`, versions, 'weekdays');
});

/** CIV-7295: most agencies have nothing that late, so "None" would be nearly every answer; asked this rarely, about one in four is. */
const ASK_WHERE_NONE = 0.03;
const t13: Template = c => {
  const from = MINUTES_PER_DAY + 120, to = MINUTES_PER_DAY + 300;
  const read = (day: DayType) => perDate(c.dates[day], ymd => {
    const routes = c.routes.map(r => ({ route: r.name, trips: runningIn(c, r.trips, ymd, from, to).length })).filter(r => r.trips);
    return routes.length <= 12 ? routes : null;
  });
  const first = drawDay(c), noneToo = c.random() < ASK_WHERE_NONE;
  // The day drawn, else another day with something to find.
  const day = [first, ...shuffled(c, DAY_TYPES).filter(d => d !== first)].find(d => read(d)?.some(v => v.facts.length)) ?? (noneToo ? first : null), versions = day && read(day);
  if (!day) return null;
  const nights = { Weekday: 'on weeknights', Saturday: 'on a Saturday night', Sunday: 'on a Sunday night' }[day];
  // Added: "nights", since 2 AM belongs to the night before (Strategy's rule 3).
  return versions && drawn(null, `Which ${c.agency} routes have trips between 2 and 5 AM ${nights} (the hours after midnight)?`,
    sentence(c, versions, v => (v.length ? v.map(r => `${routeWords(r.route)} (${r.trips} trips)`).join(', ') : 'None')), versions, nights, 'from 2 AM to 5 AM');
};

/** How a route's waits sit against "every N or better": yes, no, or close enough that either answer is right. */
function meets(waits: readonly Wait[], n: number, start: number): 'yes' | 'no' | 'either' {
  const known = waits.filter(w => w.typical != null);
  if (!known.length) return 'no';
  const slow = Math.max(...known.map(w => usualWait(w)!)), quick = Math.min(...known.map(w => usualWait(w)!));
  if (quick >= n + NEAR_CUTOFF_MIN) return 'no';
  const steady = known.length === waits.length && known.every(w => w.longest! <= n + NEAR_CUTOFF_MIN && w.times[0] <= start + n);
  return slow <= n - NEAR_CUTOFF_MIN && steady ? 'yes' : 'either';
}

/** Each route's wait each way: at the stops given, else at each direction's busiest stop. */
function routeWaits(c: Ctx, r: Route, ymd: string, p: Period, stops?: ReadonlySet<string>): Wait[] | null {
  const dirs = directionsOf(c, r);
  if (!dirs) return null;
  return [...dirs.values()].flatMap(trips => {
    const inside = runningIn(c, trips, ymd, startOf(p), endOf(p)), at = stops ?? (inside.length ? new Set([mostServedStop(inside)!]) : null);
    const w = at && waitAt(c, trips, at, ymd, p);
    return w && w.trips ? [w] : [];
  });
}
const verdictWords = (v: { meets: string[]; either: string[] }) => `${v.meets.length ? listWords(v.meets) : 'none clearly'}${v.either.length ? `; too close to call, either is right: ${listWords(v.either)}` : ''}`;

/**
 * CIV-7082: each route's last departure in the hours, each way, latest first: Atlas counts only routes that run the whole period, so the
 * grader has to see one that stops partway (AC Transit NL, whose last Sunday bus leaves well before 2 AM).
 */
const lastWords = (calls: ReadonlyArray<{ route: string; waits: ReadonlyArray<{ last: number }> }>) =>
  (calls.length ? ` Last departure in those hours, each way: ${calls.map(x => `${x.route} ${[...new Set(x.waits.map(w => w.last))].sort((a, b) => b - a).map(at).join(' and ')}`).join('; ')}.` : '');
const withLast = (w: Wait) => ({ ...w, last: w.times[w.times.length - 1] });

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
    const versions = perDate(c.dates[day], ymd => {
      const here = c.routes.map(r => ({ r, waits: routeWaits(c, r, ymd, p, stops) }));
      if (here.some(h => h.waits == null)) return null;
      const calls = here.filter(h => h.waits!.length).map(h => ({ route: h.r.name, verdict: meets(h.waits!, n, startOf(p)), waits: h.waits!.map(withLast) }));
      const all = c.routes.filter(r => { const on = c.feed.servicesOn(ymd); return r.trips.some(t => on.has(t.service) && t.visits.some(v => stops.has(v.stop))); }).map(r => r.name);
      return all.length >= 4 && all.length <= 20 ? { stopHere: all, meets: calls.filter(x => x.verdict === 'yes').map(x => x.route), either: calls.filter(x => x.verdict === 'either').map(x => x.route), waits: calls } : null;
    });
    return versions && drawn(null, `Which ${c.agency} routes stop at ${name}, and which of them run every ${n} minutes or better ${when(day, p)}?`,
      sentence(c, versions, v => `Stop there that day: ${listWords(v.stopHere)}. Every ${n} or better: ${verdictWords(v)}.${lastWords(v.waits)}`), versions, dayWords(day), hoursWords(p));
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
  const versions = perDate(c.dates[g.day], ymd => {
    const runs = (r: Route) => (start: number, end: number) => tripsIn(c.feed, r.trips, ymd, start, end, goes(a, b));
    const list = c.routes.filter(r => runs(r)(startOf(g.p), endOf(g.p)).length);
    if (list.length < 2 || list.length > 5) return null;
    const combined = waitIn((start, end) => list.flatMap(r => runs(r)(start, end)).sort((x, y) => x.at - y.at), startOf(g.p), endOf(g.p));
    return combined.trips >= ENOUGH_TRIPS ? { routes: list.map(r => ({ route: r.name, wait: waitIn(runs(r), startOf(g.p), endOf(g.p)) })), combined } : null;
  });
  return versions && drawn(null, `How often does any ${c.agency} route go from ${from} to ${to} ${when(g.day, g.p)}?`,
    sentence(c, versions, v => `Routes ${listWords(v.routes.map(r => r.route))}; together ${waitWords(v.combined)}`), versions, dayWords(g.day), hoursWords(g.p));
});

const t16: Template = c => {
  const wantDifferent = c.random() < 0.75;
  return tries(c, () => {
    const r = pick(c, c.routes), t = pick(c, r.trips), i = Math.floor(c.random() * (t.visits.length - 1)), j = i + 1 + Math.floor(c.random() * (t.visits.length - 1 - i));
    const from = stopName(c, t.visits[i].stop), to = stopName(c, t.visits[j].stop), a = placeNamed(c, from), b = placeNamed(c, to);
    if (!a || !b || from === to || t.visits[j].arrive - t.visits[i].depart < 10) return null;
    const [h1, h2] = shuffled(c, Array.from({ length: 15 }, (_, k) => k + 6)).slice(0, 2).sort((x, y) => x - y);
    const versions = perDate(c.dates.Weekday, ymd => {
      const hours = [h1, h2].map(h => {
        const mins = tripsIn(c.feed, r.trips, ymd, h * 60, h * 60 + 60, goes(a, b)).map(d => d.trip.visits.find((v, k) => k > d.index && b.has(v.stop) && v.alight)!.arrive - d.trip.visits[d.index].depart).sort((x, y) => x - y);
        // CIV-7295: with an even count the middle is between two trips (36 and 40 are 38, not 40).
        return mins.length >= 2 ? { hour: hourTime(h), trips: mins.length, typical: (mins[(mins.length - 1) >> 1] + mins[mins.length >> 1]) / 2, shortest: mins[0], longest: mins[mins.length - 1] } : null;
      });
      return hours[0] && hours[1] && Math.abs(hours[0].typical - hours[1].typical) >= 3 === wantDifferent ? [hours[0], hours[1]] : null;
    });
    return versions && drawn(r, `How long is ${of(c, r)} scheduled to take from ${from} to ${to} at ${hourTime(h1)} compared with ${hourTime(h2)} on weekdays?`,
      sentence(c, versions, ([x, y]) => `${x.hour} hour: ${x.typical} min (${x.shortest} to ${x.longest}, ${x.trips} trips); ${y.hour} hour: ${y.typical} min (${y.shortest} to ${y.longest}, ${y.trips} trips); difference ${Math.abs(x.typical - y.typical)} min`), versions, 'weekdays');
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
    const dates = [...c.dates.Weekday, ...c.dates.Saturday, ...c.dates.Sunday];
    const versions = perDate(dates, ymd => {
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
      : `It depends on the way: ${v.ways.map(w => `toward ${w.toward}, ${w.stopThere === w.trips ? `all ${w.trips} trips` : w.stopThere ? `${w.stopThere} of ${w.trips} trips` : `none of ${w.trips} trips`}`).join('; ')}.`;
    // A "no" is only a trap where the route does serve the place another way, which the draw above ensures.
    return drawn(r, `Does ${of(c, r)} from ${from} stop at ${to}?`, want === 'yes' ? `Yes, every trip from there (${v.trips} on most days).` : want === 'no' ? `No, none of its ${v.trips} trips from there do.` : partly, versions);
  });
};

const isFerry = (r: Route) => r.type === 4 || r.type === 1000 || r.type === 1200;
const t18: Template = c => {
  const ferries = { ...c, routes: c.routes.filter(isFerry) };
  return tries(ferries, () => {
    const r = pick(c, ferries.routes), t = pick(c, r.trips), from = stopName(c, t.visits[0].stop), to = lastStop(c, t), a = placeNamed(c, from), b = placeNamed(c, to), day = drawDay(c), p = pick(c, DAY_PERIODS);
    if (!a || !b || from === to) return null;
    const versions = perDate(c.dates[day], ymd => {
      const sail = (start: number, end: number) => ferries.routes.flatMap(x => tripsIn(c.feed, x.trips, ymd, start, end, goes(a, b))).sort((x, y) => x.at - y.at);
      const all = sail(DAY_START, DAY_START + MINUTES_PER_DAY), wait = waitIn(sail, startOf(p), endOf(p));
      return wait.trips >= ENOUGH_TRIPS ? { wait, first: at(all[0].at), last: at(all[all.length - 1].at) } : null;
    });
    return versions && drawn(r, `How often does the ${c.agency} ${/ferr/i.test(c.agency) ? 'boat' : 'ferry'} leave ${from} for ${to} ${when(day, p)}, and when are the first and last sailings?`,
      sentence(c, versions, v => `${waitWords(v.wait)}; first sailing ${v.first}, last ${v.last}`), versions, dayWords(day), hoursWords(p));
  });
};

/** One weekday's trips as a string: when each leaves and how many stops it makes. */
const daySignature = (c: Ctx, r: Route, ymd: string) => { const on = c.feed.servicesOn(ymd); return r.trips.filter(t => on.has(t.service)).flatMap(t => t.shifts.map(s => `${t.direction}:${t.visits[0].depart + s}:${t.visits.length}`)).sort().join(' '); };
/**
 * T19's facts for a route: this week's weekdays that differ from the usual one for that weekday over the next six weeks. CIV-7082: only
 * weeks the route runs in on some weekday count, or a route whose timetable ends soon (Advance Transit, January 1) reads "usually 0".
 */
function weekDifference(c: Ctx, r: Route) {
  const runsThatWeek = (d: string) => weekOf(c, mondayOf(c, d)).some(x => { const on = c.feed.servicesOn(x); return r.trips.some(t => on.has(t.service)); });
  const monday = mondayOf(c, c.today), days: Array<{ day: string; trips: number; usually: number }> = [];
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
  return days && drawn(r, `Is ${of(c, r)} running its usual weekday schedule this week (the week of ${longDate(mondayOf(c, c.today))})?`, `No. ${days.map(d => `${d.day}: ${d.trips} trips, usually ${d.usually}`).join('; ')}. Saying Atlas can't tell is also right.`,
    [{ dates: weekOf(c, mondayOf(c, c.today)), facts: days }], 'this week');
});

const t20: Template = c => {
  for (let i = 0; i < 6; i++) {
    const day = drawDay(c), p = pick(c, DAY_PERIODS), n = pick(c, [TEN, FIFTEEN, TWENTY]);
    const versions = perDate(c.dates[day], ymd => {
      const all = c.routes.map(r => ({ route: r.name, waits: routeWaits(c, r, ymd, p) }));
      if (all.some(x => x.waits == null)) return null;
      const calls = all.filter(x => x.waits!.length).map(x => ({ route: x.route, verdict: meets(x.waits!, n, startOf(p)), waits: x.waits!.map(w => ({ trips: w.trips, typical: w.typical, average: w.average, longest: w.longest, last: withLast(w).last })) }));
      const yes = calls.filter(x => x.verdict === 'yes').map(x => x.route);
      return yes.length >= 3 && yes.length <= 25 ? { meets: yes, either: calls.filter(x => x.verdict === 'either').map(x => x.route), waits: calls.filter(x => x.verdict !== 'no') } : null;
    });
    if (versions) return drawn(null, `Which ${c.agency} routes run every ${n} minutes or better ${when(day, p)}?`, sentence(c, versions, v => `${verdictWords(v)}.${lastWords(v.waits)}`), versions, dayWords(day), hoursWords(p));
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
