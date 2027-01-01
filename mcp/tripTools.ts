/**
 * CIV-3205: trip_time and combined_frequency on both servers, from the agency's published timetable (tripData.ts).
 * The only copy: the local schedule-zip twins were retired in CIV-3633 (Ryan picked the app's counting).
 */
import { PERIOD_KEYS, PERIOD_MINUTES, periodWithHours } from '../shared/config';
import { clockTime, timeRange } from '../shared/timeText';
import { MINUTES_PER_DAY } from '../shared/rules/periods';
import type { DayType } from '../shared/rules/days';
import { plural } from '../shared/overflowText';
import { vehiclesWordForLabels } from '../shared/modeVehicles';
import * as data from './atlasData';
import { routeCodeIds } from './atlasData/routes';
import * as trips from './tripData';
import type { OneWayStop } from './oneWayStops';
import { distinctAgencyNames } from '../shared/agencyName';
import { HEADLINE_MIN_DEPARTURES } from '../pipeline/headway/windows';
import { serviceClock } from './atlasData/serviceSpan';
import { TRIP_TIME_ONE_WAY } from './tripTimeText';
import { routesPartway, runHours, withRunHours } from './windowEdges';
import { cutList, needAgency, window, withAlso, windowOrNow, nowAt, nowBlock, windowNote, windowHas, startsInWindow, dayStartHas, validThrough, SOURCE, estimatedTimesField, usingAgencies, type Args } from './toolHelpers';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { cardSharedStretches } from './atlasData/branchShared';
import { frequencyText } from '../shared/frequencyDisplay';
import { headwayEvery } from '../shared/headwayText';
import { UNEVEN_SHARED_RANGE_RULE } from '../shared/unevenSharedRange';

/** #1679: how many of the routes listed combined_frequency compares with their route card's Shared stretch line. */
const CARD_COMPARE_MAX_ROUTES = 3;

import { MCP_SERVER_TITLE } from '../shared/pageNames';
import { countedToday, notCounted, outToday, todayLine, todaySay, type NowService } from './todayService';
const NO_DIRECT = `No scheduled trip goes from the first stop to the second without a transfer on these agencies. ${MCP_SERVER_TITLE} counts direct trips only.`;
/** The agencies asked about, each labelled by its short name; two that share it read apart by place (CIV-4003). */
const agenciesOf = async (args: Args) => {
  const list = await withAlso(await needAgency(args.agency), args);
  const labels = distinctAgencyNames(list);
  return list.map(x => ({ slug: x.slug, name: x.name, label: labels.get(x.slug) ?? trips.agencyLabel(x.name), scheduleEnds: validThrough(x) }));
};
/**
 * CIV-153 (Ryan, 2026-12-12: combine routes "when needed": "if they ask how often service runs between Lawrence and Dufferin
 * and Dufferin station sure but if they ask abt the 29 specifically then no"): combined_frequency names each route's mode
 * and can keep to one mode, so a street's streetcar is not combined with the subway under it (the 505 and Line 2).
 */
async function routeModes(args: Args, routeIdsOf: ReadonlyMap<string, { slug: string; ids: ReadonlySet<string> }>, day: Parameters<typeof data.routeList>[1]): Promise<Map<string, string>> {
  const cats = await withAlso(await needAgency(args.agency), args);
  const out = new Map<string, string>();
  for (const cat of cats) {
    const mine = [...routeIdsOf].filter(([, v]) => v.slug === cat.slug);
    if (!mine.length) continue;
    const list = await data.routeList(cat, day);
    for (const [label, { ids }] of mine) {
      const s = list.find(r => r.routeIds.some(id => ids.has(id)));
      if (s?.mode) out.set(label, s.mode);
    }
  }
  return out;
}
/** CIV-153: a mode as asked ("subway", "streetcar") matches the mode's label ("Subway/Metro", "Streetcar"). */
export const modeMatches = (mode: string, asked: string) => {
  const q = asked.trim().toLowerCase();
  return !!q && mode.toLowerCase().split('/').some(part => part.startsWith(q) || q.startsWith(part));
};
/** CIV-153: which routes the combined figure pairs, with each one's mode: "29 Dufferin (Bus) and 929 Dufferin Express (Bus)". */
export function pairsNote(routes: readonly string[], modes: ReadonlyMap<string, string>): string | null {
  if (routes.length < 2) return null;
  const named = routes.map(r => (modes.get(r) ? `${r} (${modes.get(r)})` : r));
  const kinds = new Set(routes.map(r => modes.get(r)).filter(Boolean));
  const list = `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
  return `The combined figure pairs ${list}.${kinds.size > 1 ? ' They are different modes; to combine only one, ask again with mode.' : ''}`;
}
/**
 * CIV-3557 (Ryan, 2026-12-01, picked 4; wording his own, word for word): each leg the agency's feed times wrong (a
 * reported problem on the weekly feed watch, timetable.flagged) that a trip in the answer passes gets one sentence,
 * "This timetable allows 1 minute to travel 4.2 km, so it may be incorrect.", with that leg's minutes and km filled in.
 */
export function flaggedLegSentence(leg: { minutes: number; km: number }): string {
  return `This timetable allows ${leg.minutes} ${plural(leg.minutes, 'minute')} to travel ${leg.km.toFixed(1)} km, so it may be incorrect.`;
}
export function flaggedTripsWarning(runs: ReadonlyArray<{ flaggedLegs?: ReadonlyArray<{ minutes: number; km: number }> }>): { warning: string } | Record<string, never> {
  const legs = new Map<string, { minutes: number; km: number }>();
  for (const r of runs) for (const l of r.flaggedLegs ?? []) legs.set(`${l.minutes}|${l.km}`, l);
  return legs.size ? { warning: [...legs.values()].map(flaggedLegSentence).join(' ') } : {};
}
/** CIV-4988 (#1543): the trips leaving before the first period or after the last, as a note (MCP_ANSWER_NOTES.tripsOutsidePeriods). */
export function outsidePeriodsNote(runs: ReadonlyArray<{ start: number }>): { outsidePeriods: string } | Record<string, never> {
  const first = PERIOD_MINUTES[PERIOD_KEYS[0]].start, last = PERIOD_MINUTES[PERIOD_KEYS[PERIOD_KEYS.length - 1]].end;
  // CIV-5197: on the period clock, so a start from 2 to 6 AM is Overnight's, as the stop figures count it, not outside.
  const outside = runs.map(r => r.start).filter(m => trips.onPeriodClock(m) < first || trips.onPeriodClock(m) >= last).sort((x, y) => x - y);
  return outside.length ? { outsidePeriods: MCP_ANSWER_NOTES.tripsOutsidePeriods([...new Set(outside)].map(clockTime), clockTime(first), clockTime(last % MINUTES_PER_DAY)) } : {};
}
/**
 * CIV-5509 (#1711 E1): trip_time with `routes` that no trip matches says which filter emptied it. The routes that do go between
 * the stops come from the same read without the filter; a name Atlas has no route for gets the closest route names.
 */
/** CIV-7103: the routes asked for, one asked by id as each of its own route ids (Eau Claire's "id:AM"), so its trips aren't added to the other route of its name. */
async function routesAskedByCode(args: Args): Promise<string[]> {
  const asked = Array.isArray(args.routes) ? args.routes.map(String).filter(r => r.trim()) : [];
  if (!asked.length) return [];
  const a = await needAgency(args.agency), idNames = await data.routeIdNames(a);
  return (await Promise.all(asked.map(async r => (await routeCodeIds(a, idNames, r))?.routeIds.map(id => `id:${id}`) ?? [r]))).flat();
}
/** The routes asked for as they are named: a code is only for calling again, never read out. */
async function routesAskedNames(a: Awaited<ReturnType<typeof needAgency>>, asked: readonly string[]): Promise<string[]> {
  const idNames = await data.routeIdNames(a);
  return Promise.all(asked.map(async r => { const code = await routeCodeIds(a, idNames, r); return code ? idNames.get(code.id)!.name : r; }));
}

async function noRouteBetween(args: Args, ags: Awaited<ReturnType<typeof agenciesOf>>, dayType: ReturnType<typeof data.parseDay>, read: Awaited<ReturnType<typeof trips.tripTimes>>): Promise<string | null> {
  const asked = Array.isArray(args.routes) ? args.routes.map(String).filter(x => x.trim()) : [];
  if (!asked.length || read.byRoute.size || read.noTimetable.length) return null;
  const any = await trips.tripTimes(ags, String(args.from_stop ?? ''), String(args.to_stop ?? ''), dayType, []);
  if (!any.byRoute.size) return null;
  const a = await needAgency(args.agency), list = await data.routeList(a, dayType);
  const near = (await Promise.all(asked.filter(r => !data.findRoute(list, r)).map(r => data.closestRouteNames(a, r, dayType)))).flat();
  const names = await routesAskedNames(a, asked);
  // A route of the same name that does serve both is the other one (Eau Claire's two "DRC Express").
  return MCP_ANSWER_NOTES.tripTimeNoRoute(names, [...any.byRoute.keys()].map(n => (names.includes(n) ? `the other ${n}` : n)), [...new Set(near)]);
}
/** CIV-5488: with several `routes`, the ones no trip matches while others do, each read by the same matcher; said in tripTimeNoRoute's words. */
async function routesNotBetween(args: Args, ags: Awaited<ReturnType<typeof agenciesOf>>, dayType: ReturnType<typeof data.parseDay>, read: Awaited<ReturnType<typeof trips.tripTimes>>): Promise<string | null> {
  const asked = Array.isArray(args.routes) ? args.routes.map(String).filter(x => x.trim()) : [];
  if (asked.length < 2 || !read.byRoute.size || read.noTimetable.length) return null;
  const missing: string[] = [];
  // A route the answer already has isn't read again (the hosted server limits a call's reads).
  const listed = await data.routeList(await needAgency(args.agency), dayType), have = new Set([...read.routeIdsOf.values()].flatMap(v => (v.slug === ags[0].slug ? [...v.ids] : [])));
  for (const r of asked) {
    if (data.findRoute(listed, r)?.routeIds.some(id => have.has(id))) continue;
    const own = await trips.tripTimes(ags, String(args.from_stop ?? ''), String(args.to_stop ?? ''), dayType, await routesAskedByCode({ ...args, routes: [r] }));
    if (!own.byRoute.size) missing.push(r);
  }
  if (!missing.length) return null;
  const a = await needAgency(args.agency), list = await data.routeList(a, dayType);
  const near = (await Promise.all(missing.filter(r => !data.findRoute(list, r)).map(r => data.closestRouteNames(a, r, dayType)))).flat();
  return MCP_ANSWER_NOTES.tripTimeNoRoute(await routesAskedNames(a, missing), [...read.byRoute.keys()], [...new Set(near)]);
}
const noTimetable = (list: string[]) => (list.length ? { noTimetable: `Atlas has no trip times yet for ${list.join(', ')}; say so rather than estimating.` } : {});

/** CIV-7481: routes nobody can board at the first stop, or get off at the second: the whole answer where nothing else goes, else a note beside the routes that do. */
function oneWayFields(t: { oneWayStops?: readonly OneWayStop[]; byRoute: ReadonlyMap<string, unknown> }, day: DayType, w: ReturnType<typeof window> = null) {
  const said = (['letOff', 'pickUp'] as const).flatMap(only => {
    const all = (t.oneWayStops ?? []).filter(r => r.only === only);
    // Asked about part of the day, the hours are named, for the buses that come in them; where none does then, it is said of the day.
    const inHours = w ? all.filter(r => r.starts.some(at => windowHas(clockFor(w)(at), w))) : [], rows = inHours.length ? inHours : all, hours = inHours.length ? w : null;
    if (!rows.length) return [];
    const what = [[...new Set(rows.map(r => r.route))], vehiclesWordForLabels(rows.map(r => r.mode)), [...new Set(rows.flatMap(r => r.stops))], day] as const;
    return [only === 'letOff' ? MCP_ANSWER_NOTES.letOffOnly(...what, rows.every(r => r.offRead), hours) : MCP_ANSWER_NOTES.pickUpOnly(...what, hours)];
  });
  return said.length ? { [t.byRoute.size ? 'oneWayStopNote' : 'answer']: said.join(' ') } : {};
}

type CardDiffers = { route: string; routeCard: string; here: string; note: string };

/**
 * #1679 (CIV-5368): where the two stops lie on a route card's Shared stretch and the card's line reads that stretch
 * differently from this tool's reading of the route alone (TTC 504 Spadina to Sumach: card "every 5 min", here "every
 * 3 min"), the window says so, with the card's figure and how far apart the trips really come. One agency, parts of the
 * day only (the card reads parts of the day); at most a few routes, so a hosted call stays within its reads.
 */
/**
 * CIV-5368 (Ryan, 2026-12-13, picked 1: "Both say \"every 3–5 min\""): a route whose own reading here is the short end of its
 * card stretch's uneven range (TTC 504 Spadina to Sumach, Midday: "every 3 min" beside the card's "about 3–5") reads that range,
 * through the one range formatter under the same settled rule, so the tool and the card agree. Null otherwise.
 */
export function unevenStretchEvery(here: string, range: { low: number; high: number } | undefined): string | null {
  return range && here === headwayEvery(range.low) ? frequencyText(range.low, range.high, 'every', { settledRule: UNEVEN_SHARED_RANGE_RULE }) : null;
}
const withStretchRange = <R extends { every: string; nightBreak?: string }>(r: R, range: string | undefined): R => (range && !r.nightBreak ? { ...r, every: range } : r);
/**
 * CIV-5368: the one part of the day a time window sits in, so a windowed call reads the card stretch as the parts-of-the-day reading does
 * (9:00 to 15:00 is Midday). None where it overlaps two or more: the card has a figure for each and none for the window (10:00 to 18:00
 * read Midday's as the whole window's). An early-morning window also reads the night's parts, as periodsIn does.
 */
export function cardPartOfWindow(start: number, end: number): Array<(typeof PERIOD_KEYS)[number]> {
  const overlaps = (k: (typeof PERIOD_KEYS)[number], s: number, e: number) => PERIOD_MINUTES[k].start < e && PERIOD_MINUTES[k].end > s;
  const shifted = start < PERIOD_MINUTES[PERIOD_KEYS[0]].start && end <= MINUTES_PER_DAY;
  const parts = PERIOD_KEYS.filter(k => overlaps(k, start, end) || (shifted && overlaps(k, start + MINUTES_PER_DAY, end + MINUTES_PER_DAY)));
  return parts.length === 1 ? parts : [];
}

/**
 * CIV-7437: hours that run past midnight take each trip on their own clock, however the timetable writes it: from 10 PM to 6 AM a bus written 4:00 AM is
 * 28:00, and from 4 AM to 1 AM one written 0:30 is 24:30, while the 4:00 AM one stays as it is.
 */
const clockFor = (w: { start: number; end: number }) => (t: number) => (w.end <= MINUTES_PER_DAY ? t : t < w.start ? t + MINUTES_PER_DAY : t >= w.end && t - MINUTES_PER_DAY >= w.start ? t - MINUTES_PER_DAY : t);

async function routeCardDiffers(
  a: Awaited<ReturnType<typeof needAgency>>, dayType: ReturnType<typeof data.parseDay>, c: Awaited<ReturnType<typeof trips.tripTimes>>,
  windows: Array<{ name: string; start: number; end: number; key: (typeof PERIOD_KEYS)[number] }>,
  reading: (runs: Array<{ start: number }>, win: { start: number; end: number }) => { departures: number; every: string },
  inWin: (starts: number[], win: { start: number; end: number }) => number[],
  /** CIV-5368: each window's routes whose own reading here is their stretch's uneven range, as the card gives it. */
  ranges = new Map<string, Map<string, string>>(),
): Promise<Map<string, CardDiffers[]>> {
  const out = new Map<string, CardDiffers[]>();
  const routes = cutList([...c.routeShortNames.entries()], CARD_COMPARE_MAX_ROUTES).rows;
  if (!routes.length) return out;
  const list = await data.routeList(a, dayType);
  for (const [label, short] of routes) {
    const found = data.findRoute(list, short);
    const runs = c.byRoute.get(label);
    if (!found || !runs?.length) continue;
    const r = await data.routeWithRows(a, dayType, found);
    const context = await data.cardDirectionContext(a, r);
    for (const win of windows) {
      const here = reading(runs, win);
      if (!here.departures) continue;
      const stretch = cardSharedStretches(r, win.key, context)
        .find(st => [...c.fromIds].some(id => st.stopIds.has(id)) && [...c.toIds].some(id => st.stopIds.has(id)));
      if (!stretch || stretch.every === here.every) continue;
      const range = unevenStretchEvery(here.every, stretch.unevenRange);
      if (range) { (ranges.get(win.name) ?? ranges.set(win.name, new Map()).get(win.name)!).set(label, range); continue; }
      const spread = trips.gapSpread(inWin(runs.map(x => x.start), win), win.start, win.end);
      const list = out.get(win.name) ?? out.set(win.name, []).get(win.name)!;
      list.push({ route: label, routeCard: stretch.every, here: here.every, note: MCP_ANSWER_NOTES.combinedVsCard(label, stretch.every, here.every, spread) });
    }
  }
  return out;
}

/** CIV-7404: with several `routes`, the ones no trip matches while others do, each read by the same matcher; said in tripTimeNoRoute's words. */
async function routesNotBetween(args: Args, ags: Awaited<ReturnType<typeof agenciesOf>>, dayType: ReturnType<typeof data.parseDay>, read: Awaited<ReturnType<typeof trips.tripTimes>>): Promise<string | null> {
  const asked = Array.isArray(args.routes) ? args.routes.map(String).filter(x => x.trim()) : [];
  if (asked.length < 2 || !read.byRoute.size || read.noTimetable.length) return null;
  const missing: string[] = [];
  // A route the answer already has isn't read again (the hosted server limits a call's reads).
  const listed = await data.routeList(await needAgency(args.agency), dayType), have = new Set([...read.routeIdsOf.values()].flatMap(v => (v.slug === ags[0].slug ? [...v.ids] : [])));
  for (const r of asked) {
    if (data.findRoute(listed, r)?.routeIds.some(id => have.has(id))) continue;
    const own = await trips.tripTimes(ags, String(args.from_stop ?? ''), String(args.to_stop ?? ''), dayType, await routesAskedByCode({ ...args, routes: [r] }));
    if (!own.byRoute.size) missing.push(r);
  }
  if (!missing.length) return null;
  const a = await needAgency(args.agency), list = await data.routeList(a, dayType);
  const near = (await Promise.all(missing.filter(r => !data.findRoute(list, r)).map(r => data.closestRouteNames(a, r, dayType)))).flat();
  return MCP_ANSWER_NOTES.tripTimeNoRoute(await routesAskedNames(a, missing), [...read.byRoute.keys()], [...new Set(near)]);
}

/**
 * CIV-5622: the opening fields trip_time and combined_frequency share: the agencies, the two stops, the day and the schedule read.
 * No older-file warning beside them: the zip reads that warning served retired in CIV-3633, and trip times now read the
 * published timetable; the end date shown is the catalog's (scheduleValidThrough), per agency when more than one is asked.
 */
export function tripHeader(ags: ReadonlyArray<{ slug?: string; label: string; scheduleEnds?: string | null }>, read: Parameters<typeof trips.stopsCut>[0] & { from: unknown; to: unknown; readOn: unknown; scheduleEnds?: string | null; routeIdsOf?: ReadonlyMap<string, { slug: string }>; noTimetable?: readonly string[] }, dayType: string, everyRoute = true) {
  // CIV-5488: an agency asked for that has no trip here is named; one with no trip times at all already is (noTimetable).
  // Not under a `routes` filter, which may be what left its trips out.
  const found = new Set([...(read.routeIdsOf?.values() ?? [])].map(r => r.slug));
  const none = everyRoute && found.size ? ags.filter(x => !found.has(x.slug ?? '') && !read.noTimetable?.includes(x.label)).map(x => x.label) : [];
  return {
    ...(none.length ? { agenciesWithNoTrip: MCP_ANSWER_NOTES.alsoAgencyNoTrip(none) } : {}),
    agency: ags.map(x => x.label).join(', '), from: read.from, to: read.to, ...trips.stopsCut(read), day: dayType, scheduleRead: read.readOn,
    scheduleValidThrough: read.scheduleEnds ?? ags.flatMap(x => x.scheduleEnds ?? []).sort()[0] ?? null,
    // CIV-5933 (#1759): with also_agencies, the one date above is the earliest; each agency's own end date is listed too,
    // so Big Blue Bus's isn't dropped beside LA Metro's.
    ...(ags.length > 1 ? { scheduleValidThroughByAgency: ags.map(x => ({ agency: x.label, scheduleValidThrough: x.scheduleEnds ?? null })) } : {}),
  };
}

/** When each trip leaves the stop asked about, where the hours don't say it: Atlas's minimum for a number (HEADLINE_MIN_DEPARTURES) or fewer run, or no hour has a figure (one bus an hour). */
export const leavesOf = (runs: ReadonlyArray<{ start: number }>, hourHasFigure: boolean): { leaves?: string[] } =>
  runs.length > 0 && (runs.length <= HEADLINE_MIN_DEPARTURES || !hourHasFigure) ? { leaves: [...runs].sort((a, b) => a.start - b.start).map(x => serviceClock(x.start)) } : {};

/** How many routes are each given a sentence of their own; more are listed together (Strategy, 2026-12-27). */
const PARTWAY_SENTENCES_MAX = 3;

/** Each route that stops or starts partway through the hours asked about, in words, timed at the first stop. */
export function partwayNotes(edges: ReturnType<typeof routesPartway>, win: { start: number; end: number }, stop: string): { routesPartway?: string[] } {
  if (!edges.length) return {};
  const clock = (minute: number) => clockTime(minute % MINUTES_PER_DAY), boundOf = (edge: 'first' | 'last') => clock(edge === 'last' ? win.end : win.start);
  const own = (e: (typeof edges)[number], countOthers = false) => MCP_ANSWER_NOTES.routeRunsPartway({ ...e, countOthers, stop, at: clock(e.at), until: e.until == null ? null : clock(e.until), bound: boundOf(e.edge) });
  if (edges.length <= PARTWAY_SENTENCES_MAX) return { routesPartway: edges.map(e => own(e)) };
  // A route's number alone, unless two of them share it: "86 at 7:40 PM", its full name being in routes.
  const names = [...new Set(edges.flatMap(e => [e.route, ...e.others]))], codeOf = (name: string) => name.split(' — ')[0];
  const short = (name: string) => (names.filter(n => codeOf(n) === codeOf(name)).length > 1 ? name : codeOf(name));
  const together = <T,>(of: typeof edges, make: (e: (typeof edges)[number], routes: string[]) => T, key: (e: (typeof edges)[number]) => string) =>
    [...Map.groupBy(of, key).values()].map(same => make(same[0], same.map(e => short(e.route))));
  const listed = (of: typeof edges, words: () => string) => (of.length > 1 ? [words()] : of.map(e => own({ ...e, route: short(e.route), others: e.others.map(short) }, true)));
  const ending = (edge: 'first' | 'last') => {
    const of = edges.filter(e => e.edge === edge && e.until == null);
    return listed(of, () => {
      const past = edge === 'last' ? of[of.length - 1] : of[0];
      return MCP_ANSWER_NOTES.routesRunPartway({ edge, stop, bound: boundOf(edge), times: together(of, (e, routes) => ({ routes, at: clock(e.at) }), e => clock(e.at)), left: { ...past, at: clock(past.at), others: past.others.map(short) } });
    });
  };
  const breaks = edges.filter(e => e.until != null);
  return { routesPartway: [
    ...ending('first'),
    ...listed(breaks, () => MCP_ANSWER_NOTES.routesStopAndComeBack(together(breaks, (e, routes) => ({ routes, at: clock(e.at), until: clock(e.until!) }), e => `${clock(e.at)} ${clock(e.until!)}`))),
    ...ending('last'),
  ] };
}

export const tripHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  trip_time: async (args) => {
    const dayType = data.parseDay(args.day);
    const w = window(args);
    const ags = await agenciesOf(args);
    const t = await trips.tripTimes(ags, String(args.from_stop ?? ''), String(args.to_stop ?? ''), dayType, await routesAskedByCode(args));
    const emptiedByRoutes = await noRouteBetween(args, ags, dayType, t), someMissing = await routesNotBetween(args, ags, dayType, t);
    const answered: Array<{ minutes: number; estimated?: true; flaggedLegs?: ReadonlyArray<{ minutes: number; km: number }> }> = [];
    const routes = [...t.byRoute.entries()].map(([route, runs]) => {
      const inWindow = w ? runs.filter(x => windowHas(clockFor(w)(x.start), w)) : runs;
      answered.push(...inWindow);
      const s = trips.runningTimeSummary(inWindow);
      return {
        route, trips: inWindow.length,
        ...(inWindow.some(x => x.flagged) ? { flaggedTrips: inWindow.filter(x => x.flagged).length } : {}),
        // CIV-7343 (Atlas-Internal#2312): GO's one weekday trip to Niagara Falls read "1 trip", with no hour and no time.
        ...leavesOf(inWindow, !!s && Object.keys(s.byHour).length > 0),
        ...trips.runsRange(inWindow.map(x => x.minutes)),
        byHour: s ? Object.entries(s.byHour).map(([h, m]) => ({ leaving: data.serviceHourRange(+h), minutes: m })) : [],
        ...outsidePeriodsNote(inWindow),
      };
    }).sort((x, y) => (x.typicalMinutes ?? 1e9) - (y.typicalMinutes ?? 1e9));
    return usingAgencies({
      ...tripHeader(ags, t, dayType, !(Array.isArray(args.routes) && args.routes.length)), ...(await todayLine(ags[0], dayType, { names: new Set(t.routeShortNames.values()) })),
      ...(w ? { window: w.label, windowNote: windowNote(w) } : {}), ...noTimetable(t.noTimetable),
      ...oneWayFields(t, dayType, w),
      ...(t.noDirectTrip && !t.noTimetable.length && !t.oneWayStops?.length ? { answer: emptiedByRoutes ?? NO_DIRECT } : {}),
      ...(someMissing ? { routesNotServing: someMissing } : {}),
      ...flaggedTripsWarning(answered),
      // CIV-6221: a trip whose time at either stop Atlas worked out (the agency times only some stops).
      ...estimatedTimesField(answered.some(x => x.estimated)),
      routes, ...(routes.some(x => x.leaves) ? { leavesNote: MCP_ANSWER_NOTES.tripLeaves } : {}), ...(answered.some(x => x.minutes === 0) ? { sameMinuteNote: MCP_ANSWER_NOTES.tripSameMinute } : {}), note: MCP_ANSWER_NOTES.tripTime(TRIP_TIME_ONE_WAY), source: SOURCE,
    }, trips.agenciesGiven(t, ags));
  },
  combined_frequency: async (args) => {
    const a = await needAgency(args.agency);
    // CIV-4736: no stops given asks for them, never 'No stop matching ""'.
    if (!String(args.from_stop ?? '').trim() || !String(args.to_stop ?? '').trim()) return { agency: a.name, combined: null, note: MCP_ANSWER_NOTES.giveTwoStops };
    // from_time "now" (#1627): the hour from the agency's current time, on today's day type.
    const { w, now } = await windowOrNow(a, args);
    const ags = await agenciesOf(args);
    // CIV-7507: what today's date runs at each agency, and which of them one "now" number can hold.
    const nows = new Map<string, NowService>(now ? await Promise.all(ags.map(async (x, i) => [x.slug, i ? await nowAt(x) : now] as const)) : []);
    const today = now && countedToday(nows, now, args.day == null ? {} : { read: data.parseDay(args.day), given: true });
    const dayType = today ? today.day : data.parseDay(args.day);
    const services = today?.today ? nows : new Map<string, NowService>();
    const out = today ? today.out : new Map(), head = today ? today.head : now;
    const counted = ags.filter(x => !out.has(x.slug)), alone = ags.length > 1 && counted.length === 1;
    const between = (day: DayType, routes: readonly string[]) => trips.tripTimes(ags, String(args.from_stop ?? ''), String(args.to_stop ?? ''), day, routes);
    // CIV-7404: with `routes`, only those are combined, and the others between the stops are named as not counted (Calgary 8 and 105, without the 82).
    const named = await routesAskedByCode(args);
    const read = await between(dayType, named);
    const noneServe = await noRouteBetween(args, ags, dayType, read), someMissing = await routesNotBetween(args, ags, dayType, read);
    // CIV-153: each route's mode, and with `mode` only that mode's routes are combined (the 505 without the Line 2 subway).
    const modes = await routeModes(args, read.routeIdsOf, dayType);
    const asked = String(args.mode ?? '').trim();
    const kept = asked ? new Map([...read.byRoute].filter(([route]) => modes.has(route) && modeMatches(modes.get(route)!, asked))) : read.byRoute;
    // CIV-7507: a route with no trips on today's date is named in the answer's first line, and its buses aren't counted in "now".
    const outOn = (on: 'service' | 'morning', route: string, of: typeof read.routeIdsOf, gone: ReadonlyMap<string, unknown>) => { const r = of.get(route), s = r && services.get(r.slug)?.[on]; return !!r && (gone.has(r.slug) || (!!s && outToday(s, [...r.ids]))); };
    // CIV-7404: the routes between the stops that weren't asked for; one with no trips on today's date doesn't go there today, so it isn't named (CIV-7507).
    const unasked = named.length ? await between(dayType, []) : null;
    const notAsked = unasked ? [...unasked.byRoute.keys()].filter(r => !read.byRoute.has(r) && !outOn('service', r, unasked.routeIdsOf, out)) : [];
    // An agency left out is named with why, by its own kind of vehicle.
    const goneSay = (gone: ReturnType<typeof countedToday>['out'], day: typeof dayType) => [...gone].map(([slug, s]) => notCounted(nows.get(slug)!.who, vehiclesWordForLabels([...modes].flatMap(([route, mode]) => (read.routeIdsOf.get(route)?.slug === slug ? [mode] : []))), s, day));
    // Each agency's own line is about its routes between these stops, by id: with several agencies a route's name here carries its agency's.
    const about = (slug: string) => ({ ids: new Set([...read.routeIdsOf.values()].filter(r => r.slug === slug).flatMap(r => [...r.ids])) });
    const elsewhere = ags.flatMap(x => { const n = nows.get(x.slug); if (!n || n === head || out.has(x.slug)) return []; const say = todaySay(n, dayType, about(x.slug)); return say ? [say.includes(n.who) ? say : `${n.who}: ${say}`] : []; });
    const c = { ...read, byRoute: new Map([...kept].filter(([route]) => !outOn('service', route, read.routeIdsOf, out))),
      // CIV-7481: a stop where a route's buses stop only one way is told for the mode asked about, never beside a train's.
      oneWayStops: asked ? read.oneWayStops.filter(r => modeMatches(r.mode, asked)) : read.oneWayStops };
    const leftOutByMode = asked ? [...read.byRoute.keys()].filter(r => !kept.has(r)) : [];
    const windows = w ? [{ name: w.label, start: w.start, end: w.end }] : PERIOD_KEYS.map(k => ({ name: periodWithHours(k), start: PERIOD_MINUTES[k].start, end: PERIOD_MINUTES[k].end }));
    const all = [...c.byRoute.values()].flat().map(x => x.start);
    // A window that starts after midnight (12 AM–3 AM) is also read as the late night of the service day (24:00–27:00).
    // CIV-7437: with no hours asked, each part of the day is read on the period clock, as a stop's are: AVTA 786's trips at 4:00 to 5:20 AM, written as
    // 4:00 and not 28:00, were in no part, and the answer was that no trip runs between its stops.
    const inWin = (starts: number[], win: { start: number; end: number }) => (w ? startsInWindow(starts.map(clockFor(win)), win) : starts.map(trips.onPeriodClock));
    // #2010: a route with no trip in a window isn't listed for it ("York Region Transit 098|099", late night only, read "no trips" at 7–9 AM).
    const reading = (runs: Array<{ start: number }>, win: { start: number; end: number }) => trips.combinedReading(inWin(runs.map(x => x.start), win), win.start, win.end);
    const shown = windows.filter(win => inWin(all, win).length);
    const listedRoutes = [...c.byRoute.entries()].filter(([, runs]) => !shown.length || shown.some(win => reading(runs, win).departures > 0)).map(([route]) => route);
    const pairs = pairsNote(listedRoutes, modes);
    const ranges = new Map<string, Map<string, string>>();
    // CIV-5368: a windowed call reads the card stretch too, where the window sits in one part of the day, so its range shows as it does with no window.
    const cardDiffers = await routeCardDiffers((await withAlso(a, args)).find(x => x.slug === counted[0]?.slug) ?? a, dayType, c, w ? cardPartOfWindow(w.start, w.end).map(key => ({ name: w.label, start: w.start, end: w.end, key })) : windows.map((win, i) => ({ ...win, key: PERIOD_KEYS[i] })), reading, inWin, ranges);
    // CIV-7335: each wait only for the hours it holds, with the first and last trip.
    const hoursOf = (starts: number[], win: { start: number; end: number }) => runHours(inWin(starts, win), starts, win.start, win.end);
    const byWindow = windows.flatMap(win => {
      const together = withRunHours(trips.combinedWithLongest(inWin(all, win), win.start, win.end, new Map([...c.byRoute].map(([route, runs]) => [route, inWin(runs.map(x => x.start), win)]))), hoursOf(all, win));
      return !together.departures ? [] : [{
        window: win.name,
        [alone ? 'oneAgency' : 'combined']: together,
        eachRoute: Object.fromEntries([...c.byRoute.entries()].map(([route, runs]) => [route, withRunHours(withStretchRange(trips.routeReading(inWin(runs.map(x => x.start), win), win.start, win.end), ranges.get(win.name)?.get(route)), hoursOf(runs.map(x => x.start), win))]).filter(([, r]) => (r as { departures: number }).departures > 0)),
        ...(cardDiffers.get(win.name)?.length ? { routeCardDiffers: cardDiffers.get(win.name) } : {}),
        // CIV-7404: in the hours asked about, a route that stops or starts while the others run is said, with the waits without it.
        ...(w ? partwayNotes(routesPartway(new Map([...c.byRoute].map(([route, runs]) => [route, { shown: inWin(runs.map(x => x.start), win), all: runs.map(x => x.start) }])), win), win, read.fromAll.length === 1 ? read.fromAll[0] : String(args.from_stop)) : {}),
      }];
    });
    // CIV-5509 (#1711 E2): a window with no trip says so, and where the nearest trip is, instead of an empty list.
    const after = all.filter(x => x >= (w?.end ?? 0)), nearest = after.length ? { word: 'next' as const, at: Math.min(...after) } : { word: 'last' as const, at: Math.max(...all, 0) };
    // CIV-5925 (#1789): before 6 AM "now" is the previous day's Overnight, while the new day's first trips (written 4:03 AM in
    // its own schedule) already run: the same clock hour read from the new day's trips, as its day starts (dayStartHas).
    const newDay = w && head?.newDay && args.day == null ? await (async () => {
      const day = head.newDay!, { out: gone } = countedToday(nows, head, { on: 'morning', read: day }), start = w.start - MINUTES_PER_DAY, end = w.end - MINUTES_PER_DAY;
      const nd = await between(day, named);
      const runs = [...nd.byRoute].filter(([route]) => !outOn('morning', route, nd.routeIdsOf, gone)).filter(([route]) => !asked || (modes.has(route) && modeMatches(modes.get(route)!, asked)))
        .map(([route, rs]) => [route, rs.map(x => x.start).filter(t => dayStartHas(t, { start, end })), rs.map(x => x.start)] as const);
      const starts = runs.flatMap(([, s]) => s), allStarts = runs.flatMap(([, , s]) => s);
      return starts.length ? { newDay: {
        day, window: timeRange(start, end),
        [ags.length > 1 && ags.length - gone.size === 1 ? 'oneAgency' : 'combined']: withRunHours(trips.combinedWithLongest(starts, start, end, new Map(runs.map(([route, s]) => [route, s]))), runHours(starts, allStarts, start, end)),
        eachRoute: Object.fromEntries(runs.filter(([, s]) => s.length).map(([route, s, dayStarts]) => [route, withRunHours(trips.routeReading(s, start, end), runHours(s, dayStarts, start, end))])),
        ...(gone.size ? { notCounted: goneSay(gone, day) } : {}), note: MCP_ANSWER_NOTES.newDay(day, 'newDay'),
      } } : {};
    })() : {};
    return usingAgencies({
      ...(out.size ? { notCounted: goneSay(out, dayType) } : {}), ...(alone ? { oneAgencyNote: MCP_ANSWER_NOTES.onlyOneAgency(head!.who) } : {}),
      ...(head ? { ...nowBlock(head, dayType, !inWin(all, w!).length && !('newDay' in newDay), about(counted[0]?.slug ?? ags[0].slug)), ...(elsewhere.length ? { todayElsewhere: elsewhere } : {}) } : {}),
      ...newDay,
      ...tripHeader(counted, out.size ? { ...c, scheduleEnds: null } : c, dayType),
      ...noTimetable(c.noTimetable), ...oneWayFields(c, dayType, w), ...(c.noDirectTrip && !c.noTimetable.length && !c.oneWayStops?.length ? { answer: noneServe ?? NO_DIRECT } : {}),
      routes: listedRoutes,
      ...(notAsked.length && read.byRoute.size ? { otherRoutesNotCounted: MCP_ANSWER_NOTES.otherRoutesNotCounted(notAsked) } : {}),
      ...(someMissing ? { routesNotServing: someMissing } : {}),
      ...(modes.size ? { modes: Object.fromEntries(listedRoutes.filter(r => modes.has(r)).map(r => [r, modes.get(r)!])) } : {}),
      ...(pairs ? { pairsNote: pairs } : {}),
      ...(asked ? { mode: asked, ...(leftOutByMode.length ? { leftOutOtherModes: leftOutByMode } : {}), ...(!kept.size && read.byRoute.size && !c.oneWayStops.length ? { answer: `No route of that mode goes between these stops; ${[...read.byRoute.keys()].join(', ')} ${read.byRoute.size === 1 ? 'does' : 'do'}.` } : {}) } : {}),
      byWindow,
      ...(w && !byWindow.length && all.length ? { answer: MCP_ANSWER_NOTES.combinedNoTripsInWindow(w.label, listedRoutes, { word: nearest.word, at: clockTime(nearest.at % MINUTES_PER_DAY) }) } : {}),
      ...(w ? { windowNote: windowNote(w) } : {}),
      // CIV-6221: the trips counted in the parts of the day listed (or the window asked) include a time Atlas worked out.
      ...estimatedTimesField(byWindow.length > 0 && [...c.byRoute.values()].flat().some(x => x.estimated && (!w || inWin([x.start], windows[0]).length > 0))),
      leaveTogether: windows.map(win => trips.leaveTogether(win.name, inWin(all, win), win.start, win.end)).filter(x => x.departuresCountedAsOne > 0),
      leaveTogetherNote: trips.LEAVE_TOGETHER_NOTE,
      note: MCP_ANSWER_NOTES.combinedDepartures, source: SOURCE,
    }, trips.agenciesGiven(c, ags));
  },
};
