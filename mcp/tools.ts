/**
 * The Atlas Studio MCP tools that read only published data (CIV-1840): their handlers, with no file, process or pipeline
 * import, so the local stdio server and the hosted Worker serve the very same tools. The store they read is set with
 * useStore() in atlasData.ts. Definitions are in toolDefs.ts, shared helpers in toolHelpers.ts, the Live tools in
 * liveTools.ts, and trip times and combined frequency in tripTools.ts.
 */
import { PERIOD_KEYS, periodWithHours, type PeriodKey } from '../shared/config';
import { PERIOD_WORD } from '../shared/periodWords';
import { DAY_TYPES, routeWeekdayDays, type DayType } from '../shared/rules/days';
import { MINUTES_PER_DAY } from '../shared/rules/periods';
import { timeRange } from '../shared/timeText';
import * as data from './atlasData';
import type { ShorterTrip } from '../shared/mcpStore';
import { timetableStopsFor } from './timetableStops';
import { directionTripsIn } from './atlasData/cardLines';
import { breaksInEveryDirection, timetableBreaks } from './atlasData/serviceBreaks';
import { routePeriods } from './routePeriods';
import { headwayEvery, headwayEveryToSecond, headwayOrBetter } from '../shared/headwayText';
import { AGENCIES_NEAR_DEFAULT_KM, FIND_ROUTE_SHOWN, FIND_ROUTE_NUMBER_SHOWN, NEARBY_SEARCH_METERS, RANK_AGENCIES_MAX, RANK_ROUTES_SHOWN, ENDED_SCHEDULE_HIDE_DAYS } from '../shared/rules/limits';
import { findRouteListRead } from './findRouteList';
import { LIVE_TOOLS, liveHandlers } from './liveTools';
import { routeIsRecorded } from '../shared/liveCoverage';
import { liveArchiveSlugsNow } from '../shared/liveAccess';
import { historyAgencyList, liveAgencyList } from './agencyLists';
import { docsHandlers } from './docsTools';
import { speedHandlers } from './speedTools';
import { scheduleChangesHandlers } from './scheduleChangesTools';
import { tripHandlers } from './tripTools';
import { transferHandlers } from './transferTools';
import { onDemandOnlyAgencies } from './onDemandTools';
import * as trips from './tripData';
import { routesMeetingWithTimetable } from './timetableOnly';
import { stopOwnTrips } from './stopOwnTrips';
import { withStopLongestWaits } from './stopLongestWaits';
import { agencyGroupName, groupAgencies, groupHome, type AgencyGroup } from '../shared/agencyGroups';
import { withShorterTripsNote, busesMapTier, withoutCredit, needAgency, needPeriod, mapLink, validThrough, SOURCE, windowNote, nowAt, nowBlock, nearSchedule, periodOrNow, windowOrNow, type Args, FIGURE_LABELS, scheduleEndsSoon, endedLongEntry, scheduleEnds, pageOf, cutList, stopIdNameNote, noExactRouteNameNote, estimatedTimesField, estimatedLinesShown } from './toolHelpers';
import { countedToday, figuresAreTodays, notCounted, outToday, todayLine, todaySay, unsureToday, type NowService } from './todayService';
import { isNow, timeZoneText } from './nowClock';
import { inRegionAndCountry, sameRegion } from './places';
import { endedNotes, heldNote, listNotes, matchAgencies, noHitAnswer } from './listAgenciesSteps';
import { totalDepartures } from '../shared/combinedService';
import { STUDIO_TARGETS, agencyFleet, fleetPartsByMode, groupVehiclesAt, groupsVehiclesAt, parseStudioTarget, type StudioBranchSplit, type StudioVehicleGroup } from '../shared/studioVehicles';
import { routeName } from './routeName';
import { rankEntries, countRankEntries, placesPastRows, tieAtCutoff, withoutEndDateNote, sharePercent } from './rankCounts';
import { vsRouteLists } from './compareVs';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { historyHandlers } from './historyTools';
import { vehiclesWord, vehiclesWordForLabels } from '../shared/modeVehicles';
import { MODE_DEFINITIONS, modeLabel } from '../shared/modes';
import { MCP_SERVER_TITLE, PAGE_NAMES } from '../shared/pageNames';
import { leftOutIn, unknownRegion, networkTotals } from './regionTotals';
import { inputError } from '../shared/mcpInputError';
import { historyShowsRange, readServiceSpan, routeServiceSpan, routeSpanHandlers } from './routeSpanTools';
import { lastLater, lineHours } from './lineHours';
import { sixtiethsToTenth } from '../shared/liveFormat';

/** CIV-3508: a route as the map and cards label it (mcp/routeName.ts). */

/** CIV-5618: a share of routes, with the words saying what it is a share of; rank_agencies and compare_agencies both give it. */
const shareOfDay = (n: number, base: number, day: DayType, k: PeriodKey) => ({ percent: sharePercent(n, base), of: MCP_ANSWER_NOTES.shareBase(n, base, day, periodWithHours(k)) });
/** CIV-5618: the ranking entry an agency belongs to, or an error naming it. */
function entryOf<E extends { members: ReadonlyArray<{ slug: string }> }>(entries: readonly E[], a: { slug: string; name: string }): E {
  const self = entries.find(x => x.members.some(m => m.slug === a.slug));
  if (!self) throw new Error(`${a.name} is not in the index.`);
  return self;
}

export const mapLabel = routeName;

export * from './toolDefs';
export * from './toolHelpers';
export { LIVE_TOOLS };
export { historyShowsRange, routeServiceSpan };

/** Days after which a schedule comparison may no longer be the agency's latest change (#1624: Hamilton's compared two spring 2026 schedules in November). */


export { COMPARISON_STALE_DAYS, mapGradeOf, scheduleSideText, staleComparisonNote } from './scheduleChangesTools';

/** CIV-5616: list_agencies near a place: the agencies by distance, with the ones this server can't answer for and the ones held. */
async function agenciesNearAnswer(near: string, km: number) {
  const res = await data.agenciesNear(near, km);
  if (!res) throw inputError(`No agency or city matching "${near}".${MCP_ANSWER_NOTES.closestNames((await data.closestAgencies(String(near))).map(x => x.name))}`);
  const { serverHas, atlasHas, held, ...rest } = res;
  // #1687: a server with only some of Atlas's agencies (the hosted pilot) marks the ones it can't answer for.
  const partial = serverHas < atlasHas; const nearCut = cutList(res.agencies, 40, a => a.km);
  const missing = nearCut.rows.filter(a => !a.here);
  const pilotNote = partial && missing.length ? await data.notOnThisServerNote(missing.length <= 3 ? missing.map(a => a.name) : ['The agencies marked "not on this server"']) : null;
  return {
    ...rest, ...(pilotNote ? { note: [rest.note, pilotNote].filter(Boolean).join(' ') } : {}),
    agencies: nearCut.rows.map(a => `${a.name} | ${a.region ?? ''} | ${a.km} km${partial && !a.here ? ' | not on this server' : ''}`),
    columns: `name | region | distance from ${res.centredOn} to each agency's nearest stop or route end (its area centre where Atlas has no stops for it)${partial ? ' | "not on this server" where this server has no schedules for it' : ''}`,
    // CIV-5440 (Atlas-Internal#1691): the agencies nearby left out by their data terms, in the name search's words (#2135).
    ...heldNote(held, 'Also nearby'),
    ...((n: ReturnType<typeof endedNotes>) => ({ ...n.endedNote, ...n.endedRecentlyNote }))(endedNotes(nearCut.rows.filter(a => a.here).map(a => ({ name: a.name, slug: a.members[0].slug, timezone: a.members[0].timezone, end: a.members.map(m => validThrough(m)).filter((x): x is string => !!x).sort()[0] ?? null })))),
  };
}

/** CIV-5616: list_agencies with no filter: the total Atlas covers and why this server answers for fewer. */
async function allAgenciesAnswer(entries: ReadonlyArray<AgencyGroup<Awaited<ReturnType<typeof data.availableAgencies>>[number]>>) {
  // #2070 + CIV-5843: the total is what the Agencies page counts, never only the ones this server answers for: the
  // listed agencies (a parent once, long-ended feeds left out as the index leaves them out) on the covered catalog.
  // A parent counts while any of its feeds is still listed (endedLongEntry needs every feed over).
  const coveredAll = await data.coveredAgencies();
  const ends = new Map(coveredAll.map((x): [string, string | null] => [x.slug, validThrough(x)]));
  const listedCount = (xs: typeof coveredAll) => groupAgencies(xs).filter(g => !endedLongEntry(g.members, ends)).length;
  const covered = listedCount(coveredAll);
  const byTerms = covered - listedCount(await data.publicAgencies());
  // CIV-5280 (Atlas-Internal#1639): the agencies over 90 days ended are counted apart from answeredHere, as
  // totals.answeredHere counts them, so the two counts in one answer agree; they are not in `covered` (CIV-5843).
  const endedLong = entries.filter(e => endedLongEntry(e.members, ends)).length;
  const answered = entries.length - endedLong;
  const notHere = covered - byTerms - answered;
  const why = [
    byTerms ? `${byTerms} left out because their data terms don't allow Atlas to serve their data to other tools (the Atlas map still shows them)` : '',
    notHere ? `${notHere} with no schedules on this server` : '',
    endedLong ? `${endedLong} whose schedule ended over ${ENDED_SCHEDULE_HIDE_DAYS} days ago, with no figures until a new one is published` : '',
  ].filter(Boolean);
  return {
    agencies: covered,
    ...(why.length ? { answeredHere: answered, notAnsweredHere: `This server answers for ${answered} of them: ${why.join('; ')}.` } : {}),
    ...(await networkTotals('', '').then(t => (t ? { totals: t } : {}))),
    note: MCP_ANSWER_NOTES.filterAgencies,
  };
}

/**
 * CIV-5925 (Atlas-Internal#1789: TTC 504 at Monday 5:47 AM read Sunday's Overnight with no hours at all, though Monday's
 * 504 runs from 4:03 AM): the same clock hour read on the new day's own rows, as its day starts, beside "now"'s hourly.
 */
async function newDayHourly(a: Awaited<ReturnType<typeof needAgency>>, found: NonNullable<ReturnType<typeof data.findRoute>>, day: DayType, w: { start: number; end: number }) {
  const same = await data.findRouteOn(a, found.name, day);
  if (!same) return {};
  const r = await data.routeWithRows(a, day, same);
  const start = w.start - MINUTES_PER_DAY, end = w.end - MINUTES_PER_DAY;
  return { newDayHourly: { day, window: timeRange(start, end), hourly: data.hourlyFrequency(r, start, end, await data.endOfRows(a, day, r), await data.stopNameOfRows(a, day, r), true), note: MCP_ANSWER_NOTES.newDay(day, 'newDayHourly') } };
}

/**
 * Atlas-Internal#1852 (CIV-5957): every is required. Left out, it read as NaN, so no route met it and every route was
 * listed as shown slower than asked (Spokane Route 1, every 10). An error asks for it instead.
 */
function everyMinutes(n: unknown): number {
  const minutes = Number(n);
  if (n == null || n === '' || !(minutes > 0)) throw inputError(MCP_ANSWER_NOTES.badArgument('every', n ?? null, 'a frequency in minutes, such as 10 or 15', false));
  return minutes;
}

export const handlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  ...liveHandlers,
  // CIV-4073: route_speed and network_slow_spots, from Live's Speed files.
  ...speedHandlers,
  ...scheduleChangesHandlers,
  ...docsHandlers,
  // CIV-3205: trip_time and combined_frequency from the published timetable, on both servers.
  ...tripHandlers,
  // CIV-4433: transfer_waits, the scheduled waits between two routes at one stop.
  ...transferHandlers,
  ...historyHandlers,
  ...routeSpanHandlers,
  // CIV-4445: the agencies (and their routes) a name that didn't settle may mean, closest first, read by the same matcher
  // every tool uses (findAgency): the one it settles on, the several it answers to, or the closest few when none.
  find_route: async ({ agency, route }) => {
    const q = String(agency ?? '').trim();
    let r = String(route ?? '').trim();
    if (!q && !r) throw inputError('Give the agency name as asked (and the route, if one was named), or the route alone to list the agencies that run it.');
    // CIV-5764 (after CIV-5695: never answer for a guessed agency): a route asked with no agency lists every agency that
    // runs a weekday route of exactly that name, biggest first, so the person can say which one they meant.
    if (!q) {
      const { running, name, asked, near, numbered, number, unsure, nickname } = await data.agenciesRunningRoute(r), stopped = await data.agenciesWithStoppedRoute(number ?? r, asked); const cut = cutList(running, FIND_ROUTE_NUMBER_SHOWN);
      // CIV-5279: an agency's own name asked as a route ("UP Express") finds the agency.
      const called = running.length || stopped.length ? [] : await data.agenciesCalled(r);
      if (called.length) {
        const calledCut = cutList(called, FIND_ROUTE_SHOWN);
        return withoutCredit({ asked: { route: r }, result: MCP_ANSWER_NOTES.routeNameIsAgency(r, called.length), matches: calledCut.rows.map(a => ({ agency: a.name, region: a.region ?? null })), ...(calledCut.truncated ? { more: calledCut.leftOut } : {}), note: MCP_ANSWER_NOTES.findRoute });
      }
      // One agency can have several routes of the name, running or on a break: then the question is which route, never which agency.
      const agencies = new Set([...running, ...stopped].map(x => x.agency)).size, several = running.length + stopped.length > 1 || !!running[0]?.routes;
      return withoutCredit({
        asked: { route: r }, result: nickname ? MCP_ANSWER_NOTES.routeNickname(r, nickname.agency, nickname.number) : MCP_ANSWER_NOTES.routeNumberAgencies(name ?? (running.length ? numbered?.n : null) ?? number ?? r, running.length, name != null, stopped.length > 0, near) + (numbered?.others ? MCP_ANSWER_NOTES.routeNumberOthers(numbered.n, numbered.others) : ''),
        matches: cut.rows,
        ...(cut.truncated ? { more: cut.leftOut } : {}),
        ...(stopped.length ? { notRunningNow: stopped, notRunningNote: MCP_ANSWER_NOTES.notRunningNow } : {}),
        note: agencies > 1 || numbered?.others ? MCP_ANSWER_NOTES.routeNumberAsk : !agencies ? MCP_ANSWER_NOTES.findRouteNoAgency : unsure && !several ? MCP_ANSWER_NOTES.routeNameUnsure : name != null && several ? MCP_ANSWER_NOTES.routeNameSeveral : several ? MCP_ANSWER_NOTES.routeNumberAsk : MCP_ANSWER_NOTES.routeNumberOne,
      });
    }
    let found: Awaited<ReturnType<typeof data.closestAgencies>>, how: string;
    let guessed = false;
    try {
      const a = await data.findAgency(q);
      // #1192: an on-demand-only service (no fixed routes) is in Atlas too: name it rather than the closest other agencies.
      const onDemand = a ? [] : await onDemandOnlyAgencies(q);
      if (onDemand.length) return { asked: { agency: q, ...(r ? { route: r } : {}) }, result: `"${q}" ${MCP_ANSWER_NOTES.onDemandOnlyFound}`, matches: cutList(onDemand, FIND_ROUTE_SHOWN).rows.map(x => ({ agency: x.name, region: x.region, onDemandOnly: true })), note: MCP_ANSWER_NOTES.onDemandOnly };
      // #1591: a service's name given as the agency ("West Coast Express", TransLink's WCE) is looked for in route names, as
      // list_agencies does, before the closest agency names.
      const inRoutes = a || r ? [] : await data.agenciesWithRouteName(q);
      const byRoute = (await Promise.all(inRoutes.map(x => data.findAgency(x.agency).catch(() => null)))).filter((x): x is NonNullable<typeof x> => x != null);
      if (a) [found, how] = [[a], 'matches one agency'];
      else if (byRoute.length) { [found, how] = [byRoute, byRoute.length === 1 ? "is no agency's name, but one agency runs a route by that name" : "is no agency's name, but these agencies run a route by that name"]; r = q; }
      else { [found, how] = [await data.closestAgencies(q), 'matches no agency here; these are the closest']; guessed = true; }
    } catch (e) {
      if (!(e instanceof data.AgencyChoiceError)) throw e;
      [found, how] = [e.candidates, 'matches several agencies'];
    }
    if (r && found.length > 1) {
      const running = (await Promise.all(found.map(async a => (await data.runsRouteNamed(a, r)) ? a : null))).filter(a => a !== null);
      if (running.length) [found, how] = [running, running.length === 1 ? `matches one agency that runs a route named "${r}"` : how];
    }
    const foundCut = cutList(found, FIND_ROUTE_SHOWN); const matches = await Promise.all(foundCut.rows.map(async a => {
      if (!r) return { agency: a.name, region: a.region ?? null };
      const seen = new Map<string, data.RouteSummary>();
      for (const day of DAY_TYPES) for (const x of await data.routeList(a, day).catch(() => [])) if (!seen.has(x.key)) seen.set(x.key, x);
      const all = [...seen.values()];
      return { agency: a.name, region: a.region ?? null, ...(await findRouteListRead(a, all, r, await data.stoppedRouteMatches(a, r))) };
    }));
    // CIV-4987 (#1542): nothing close is said plainly, with how to ask for a route by its name, not as an empty closest list.
    if (!found.length) return { asked: { agency: q, ...(r ? { route: r } : {}) }, result: `"${q}" matches no agency here.`, matches, note: MCP_ANSWER_NOTES.findRouteNoAgency };
    // #1591: the closest names are guesses with none of their data given, so they carry no feed credit.
    const answer = {
      asked: { agency: q, ...(route ? { route: String(route).trim() } : {}) }, result: `"${q}" ${how}.`, matches,
      ...(foundCut.truncated ? { more: foundCut.leftOut } : {}),
      note: MCP_ANSWER_NOTES.findRoute,
    };
    return guessed ? withoutCredit(answer) : answer;
  },
  list_agencies: async ({ query, region, country, near, km, include_parts, history, live }) => {
    if (near != null) return agenciesNearAnswer(String(near), km != null ? Number(km) : AGENCIES_NEAR_DEFAULT_KM);
    const q = String(query ?? '').trim().toLowerCase(), reg = String(region ?? '').trim().toLowerCase(), ctry = String(country ?? '').trim();
    const all = await data.availableAgencies();
    // CIV-5612: a group is in the region asked for when any of its feeds is, and in the country of its home feed.
    const groupInPlace = (g: AgencyGroup<(typeof all)[number]>) =>
      (!reg || g.members.some(a => sameRegion(a.region, reg))) && inRegionAndCountry(groupHome(g).region, '', ctry);
    // CIV-5382, CIV-5274: History's and Live's lists narrow by query, region and country as the agency list does.
    const narrowed = (g: AgencyGroup<(typeof all)[number]>) =>
      (!q || g.members.some(a => [a.slug, a.name, ...(a.cities ?? [])].some(x => data.hasWordsAt(x, q))) || (!!g.parent && data.hasWordsAt(g.parent.name, q)))
      && groupInPlace(g);
    if (live === true) return liveAgencyList(all.filter(a => liveArchiveSlugsNow().includes(a.slug)), narrowed);
    if (history === true) return historyAgencyList(all, narrowed);
    // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds are one row under its name.
    const entries = groupAgencies(all);
    if (!q && !reg && !ctry) return allAgenciesAnswer(entries);
    const { operator, namedBy, matches, rankRows, tie, hitGroups } = await matchAgencies({ q, query, all, entries, groupInPlace });
    // CIV-5279: a stop and its city typed as the name ("Union Station, Toronto") lists the agencies near that stop.
    if (!hitGroups.length && !reg && !ctry && (await data.stopInCity(String(query ?? '')))) return agenciesNearAnswer(String(query), km != null ? Number(km) : AGENCIES_NEAR_DEFAULT_KM);
    const resolved = tie.agencies;
    const earliest = (xs: Array<string | null>) => xs.filter((x): x is string => !!x).sort()[0] ?? null;
    // CIV-2081: when its schedule runs out (the earliest of a parent's feeds). #1905: no "schedule added" date: Atlas records
    // when it last refreshed an agency, not when the schedule changed, so an old schedule read as new.
    // CIV-4523: a tie from findAgency's matcher is a short list, as find_route's closest matches are, with how many more.
    const tieCut = cutList(hitGroups, FIND_ROUTE_SHOWN); const tieMore = resolved.length ? tieCut.leftOut : 0; const hits = (resolved.length ? tieCut.rows : hitGroups).map(g => ({ name: agencyGroupName(g, a => a.name), slug: groupHome(g).slug, region: groupHome(g).region, timezone: groupHome(g).timezone, end: earliest(g.members.map(m => validThrough(m))), parts: g.parent ? g.members : null }));
    // include_parts (#1625): a parent agency's feeds too, each with its own schedule end, as rank_agencies lists them.
    const parts = include_parts === true ? Object.fromEntries(cutList(hits, 40).rows.filter(h => h.parts).map(h => [h.name, h.parts!.map(m => `${m.name} | ${validThrough(m) ?? ''}`)])) : null;
    // #1192: on-demand-only services (no fixed-route schedule) the name or place matches, from the on-demand release.
    const onDemand = q ? (await onDemandOnlyAgencies(String(query))).filter(a => inRegionAndCountry(a.region, reg, ctry)) : [];
    const onDemandRows = cutList(onDemand, 40).rows.map(a => `${a.name} | ${a.region ?? ''} | on-demand only`);
    if (!hits.length) {
      const none = await noHitAnswer({ q, reg, ctry, query, region, all, entries, tie, rankRows, onDemand, onDemandRows, matches, namedBy, earliest });
      if (none) return none;
    }
    const { othersNote, heldMatching, endedNote, endedRecentlyNote, onDemandNote, totals, inRoutesNote } = await listNotes({ q, reg, ctry, query, all, hits, matches, onDemand, onDemandRows });
    const agencyCut = cutList(hits, 40);
    return { matches: hits.length + tieMore, ...(totals ? { totals } : {}), ...inRoutesNote, ...(tieMore ? { moreMatching: `${tieMore} more ${tieMore === 1 ? 'agency also matches' : 'agencies also match'} "${query}". Ask which is meant, or call again with more of the name.` } : {}), ...onDemandNote, ...othersNote, ...heldMatching, ...endedNote, ...endedRecentlyNote, agencies: await Promise.all(agencyCut.rows.map(async a => [a.name, a.region ?? '', a.end ?? '', timeZoneText(await data.timeZoneOf(a.slug))].join(' | '))), columns: 'name | region | schedule valid through | time zone (UTC offset now)', ...(hits.length ? { timeZoneNote: MCP_ANSWER_NOTES.agencyTimeZone } : {}), ...(parts && Object.keys(parts).length ? { parts, partsColumns: 'feed | schedule valid through' } : {}), ...(operator ? { operatorNote: MCP_ANSWER_NOTES.operatorRuns(operator.name, operator.members.map(a => a.name)) } : {}), ...(agencyCut.truncated ? { note: MCP_ANSWER_NOTES.firstAgenciesShown } : {}) };
  },
  rank_agencies: async (args) => {
    const feeds = await data.rankAgencies();
    if (!feeds) throw new Error('The agency index has not been built for the current data. Run: nice -n 15 npx tsx mcp/buildIndex.ts');
    if (isNow(args.period)) throw inputError('A ranking spans agencies with their own clocks, so it takes a part of the day, not "now". Use routes_at_frequency with period "now" for one agency.');
    const dayType = data.parseDay(args.day), key = needPeriod(args.period), minutes = Number(args.every);
    let lo = args.min_routes != null ? Number(args.min_routes) : 0, hi = args.max_routes != null ? Number(args.max_routes) : Infinity;
    let like: string | null = null;
    let selfSlug: string | null = null;
    let kind: 'bus' | 'rail' | 'ferry' | null = args.kind === 'bus' || args.kind === 'rail' || args.kind === 'ferry' ? args.kind : null;
    // #1949: kind follows kindOfAgency (CIV-2025: rail and ferry only when every weekday route is), so a "bus" agency can
    // run some rail; its label says so instead of "buses only".
    const KIND_TEXT = { bus: 'buses only', rail: 'rail only', ferry: 'ferries only' };
    const kindText = (x: { kind: 'bus' | 'rail' | 'ferry'; hasRail: boolean }) => x.kind === 'bus' && x.hasRail ? 'buses and some rail' : KIND_TEXT[x.kind];
    const KIND_FILTER_TEXT = { bus: 'agencies that run buses (some also run rail)', rail: 'agencies whose every route is rail', ferry: 'agencies whose every route is a ferry' };
    const ends = await scheduleEnds();
    const waits = await data.rankWaits(dayType);
    const at = PERIOD_KEYS.indexOf(key);
    // One entry per agency or region, counted from the waits alone (mcp/rankCounts.ts, shared with compare_agencies).
    const parts = args.include_parts === true;
    const entries = await rankEntries(feeds, parts);
    if (args.similar_to != null) {
      const a = await needAgency(args.similar_to);
      const self = entryOf(entries, a);
      kind ??= self.kind;
      like = `${self.name}: ${self.size} weekday routes${!self.occasionalRoutes ? '' : self.size < self.weekdayRoutes ? `, leaving out ${self.occasionalRoutes} occasional` : `, counting all of them (${self.occasionalRoutes} occasional)`}, ${kindText(self)}`;
      selfSlug = self.slug;
      lo = Math.ceil(self.size / 2); hi = self.size * 2;
    }
    // CIV-4790: an agency whose own place is wanted (Guelph among Ontario's), peers or not.
    if (args.agency != null && selfSlug == null) {
      const a = await needAgency(args.agency);
      const self = entryOf(entries, a);
      selfSlug = self.slug;
    }
    const byShare = args.rank_by === 'share';
    const reg = String(args.region ?? '').trim().toLowerCase(), ctry = String(args.country ?? '').trim();
    const pool = entries.filter(a => inRegionAndCountry(a.region, reg, ctry, a.country) && (like ? a.size : a.weekdayRoutes) >= lo && (like ? a.size : a.weekdayRoutes) <= hi
      && (!kind || a.kind === kind));
    const countedAll = await countRankEntries(pool, waits, dayType, at, minutes);
    // CIV-4443 (Ryan picked 1): an agency whose every schedule has been over 90 days ended is left out of the ranking, with a note.
    const endedLongOut = countedAll.filter(c => endedLongEntry(c.a.members, ends)).map(c => c.a.name).sort();
    const kept = countedAll.filter(c => !endedLongOut.includes(c.a.name));
    // CIV-4971 (Transit-Atlas/Atlas-Internal#1532): order fewest reads the same counts the other way up. An agency with no
    // route with a frequency figure in the part of the day is not ranked fewest (Ontario Northland at weekday midday: 0 of 0,
    // its coaches a few trips each, #1564); it is named in noFigureInPeriod instead.
    const fewest = args.order === 'fewest';
    const noFigureInPeriod = fewest ? kept.filter(c => !c.running).map(c => c.a.name).sort() : [];
    const counted = fewest ? kept.filter(c => c.running) : kept;
    // CIV-4790: by count (the default) or, on request, by share of the routes running in the part of the day.
    const metric = (c: (typeof counted)[number]) => (byShare ? (c.running ? c.meeting.length / c.running : 0) : c.meeting.length);
    counted.sort((x, y) => (fewest ? metric(x) - metric(y) || x.meeting.length - y.meeting.length : metric(y) - metric(x) || y.meeting.length - x.meeting.length) || x.a.name.localeCompare(y.a.name));
    // Each agency shown reads its route names file; the hosted server's plan allows 50 reads a call, so a ranking shows
    // RANK_AGENCIES_MAX at most (CIV chain test, 2026-11-21: limit 100 failed with "Too many subrequests").
    const asked = args.limit != null ? Number(args.limit) : 15;
    const limit = Math.min(asked, RANK_AGENCIES_MAX);
    // #2333 (CIV-4556): each agency's own place, ties sharing it ("3rd, tied with 2 others"), read from the counts alone so
    // no extra file is read; an agency asked about (similar_to) that falls past the cap gets its place too.
    const placeOf = (m: number) => ({ rank: 1 + counted.filter(c => (fewest ? metric(c) < m : metric(c) > m)).length, tiedWith: counted.filter(c => metric(c) === m).length - 1 });
    // CIV-5869: when the limit stops in the middle of a tie group, the last row shown reads as alone at its rank
    // (Brampton at rank 14, tiedWith 2, at limit 20): name the agencies past the rows that share that rank.
    const past = placesPastRows(counted, limit, asked, metric), given = limit + past.length;
    const cutoff = counted.length > given ? counted[given - 1] : null;
    const cut = cutList(counted, limit); const tiedAtCutoff = cutoff ? cutList(counted, given, metric).tiedAtCut : []; const tiedAtCutoffRank = cutoff ? placeOf(metric(cutoff)).rank : 0;
    const shareOf = (n: number, base: number) => shareOfDay(n, base, dayType, key);
    const selfAt = selfSlug ? counted.findIndex(c => c.a.slug === selfSlug) : -1;
    const selfEntry = selfSlug ? entries.find(x => x.slug === selfSlug) : null;
    // Atlas-Internal#2129: an agency with no route that has a figure then (Ontario Northland's coaches) read as 0 routes running.
    const runningOf = (running: number) => (running ? { routesRunningInPeriod: running } : { noFigureInPeriod: true as const });
    // A peer asked about (similar_to) already in the rows has its place there; the agency asked about by name always gets its own block.
    const askedAgency = selfAt >= 0 && (selfAt >= limit || args.agency != null)
      ? { agency: counted[selfAt].a.name, ...placeOf(metric(counted[selfAt])), ofAgencies: counted.length, routesMeeting: counted[selfAt].meeting.length, routesOnDay: counted[selfAt].routesOnDay, ...runningOf(counted[selfAt].running), share: shareOf(counted[selfAt].meeting.length, counted[selfAt].running), ...(selfAt < limit ? { inRows: true } : {}) }
      : selfAt < 0 && selfEntry ? { agency: selfEntry.name, inRanking: false, whyNot: MCP_ANSWER_NOTES.askedAgencyOutside(selfEntry.name, endedLongOut.includes(selfEntry.name) ? `its schedule ended over ${ENDED_SCHEDULE_HIDE_DAYS} days ago` : noFigureInPeriod.includes(selfEntry.name) ? 'none of its routes has a frequency figure in that part of the day (a route with only a few trips has none), so it is not ranked fewest' : 'it falls outside the country, region, kind or size asked for') } : null;
    const someWithout = [...cut.rows, ...past, ...(selfAt >= 0 ? [counted[selfAt]] : [])].some(c => !c.running);
    const endOf = (a: (typeof entries)[number]) => scheduleEndsSoon({ scheduleValidThrough: a.members.map(m => ends.get(m.slug)).filter((x): x is string => !!x).sort()[0] ?? null }) as { scheduleValidThrough: string | null };
    const shown = await Promise.all(cut.rows.map(async ({ a, routesOnDay, running, meeting }) => {
      const labels = new Map(await Promise.all(a.members.map(async m => [m.slug, await data.rankLabels(m.slug, dayType)] as const)));
      return { ...placeOf(byShare ? (running ? meeting.length / running : 0) : meeting.length), ofAgencies: counted.length, agency: a.name, region: a.region, ...(a.partOf ? { partOf: a.partOf } : {}), kind: kindText(a),
        // #2238 (CIV-4376): each agency's schedule says when it has ended or ends soon, as a one-agency answer does (Red Deer
        // Transit ranked with a schedule that ended the day before).
        ...endOf(a), weekdayRoutes: a.weekdayRoutes, ...(like && a.occasionalRoutes ? { ofThoseOccasional: a.occasionalRoutes } : {}), routesOnDay, routesMeeting: meeting.length, ...runningOf(running), share: shareOf(meeting.length, running), ...(meeting.length > RANK_ROUTES_SHOWN ? { routesListedNote: MCP_ANSWER_NOTES.rankRoutesListed(RANK_ROUTES_SHOWN, meeting.length) } : {}), routes: cutList(meeting, RANK_ROUTES_SHOWN).rows.map(r => { const l = labels.get(r.slug)![r.i]; return `${mapLabel(a.members.find(m => m.slug === r.slug)!, l[0], l[1])} (${headwayEvery(r.wait)})`; }) };
    }));
    // #1700: a region or country with agencies left out by their data terms says so (Yukon's only agency is left out,
    // so its ranking was empty with no reason).
    const leftOutNote = await leftOutIn('ranking', reg, ctry);
    return {
      day: dayType, period: periodWithHours(key), every: minutes,
      ...(like ? { peersOf: like, peersNote: MCP_ANSWER_NOTES.rankPeers } : {}), ...(kind ? { kind: KIND_FILTER_TEXT[kind] } : {}), ...(parts ? { listed: 'each feed of a larger agency on its own' } : {}), sizeRange: `${lo}–${hi === Infinity ? 'any' : hi} weekday routes${like ? `, leaving out ${selfEntry?.occasionalRoutes && selfEntry.size === selfEntry.weekdayRoutes ? "other agencies' " : ''}occasional ones` : ''}`,
      agenciesCompared: counted.length, ...(byShare ? { rankedBy: 'share of the routes running in that part of the day that meet the bar (not the count of routes)' } : {}), ...(fewest ? { order: MCP_ANSWER_NOTES.rankFewest } : {}), ...(noFigureInPeriod.length ? { noFigureInPeriod, noFigureInPeriodNote: MCP_ANSWER_NOTES.rankNoFigureInPeriod } : {}), ...(past.length ? { shownLimit: MCP_ANSWER_NOTES.rankPlacesPast(asked, limit, past.length, counted.length, tiedAtCutoff.length ? null : placeOf(metric(past.at(-1)!)).rank) } : {}), ...(cutoff ? tieAtCutoff(tiedAtCutoff, { rank: tiedAtCutoffRank, given, minutes }) : {}), ranking: shown, ...(past.length ? { rankingContinued: past.map(c => ({ ...placeOf(metric(c)), agency: c.a.name, ...withoutEndDateNote(endOf(c.a)), routesOnDay: c.routesOnDay, routesMeeting: c.meeting.length, ...runningOf(c.running) })) } : {}), ...(someWithout && !fewest ? { noFigureInPeriodNote: MCP_ANSWER_NOTES.rankRowNoFigure } : {}), countNote: MCP_ANSWER_NOTES.countedAsMap, shareNote: MCP_ANSWER_NOTES.shareHowToRead, ownFiguresNote: MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureAgencies), ...(askedAgency ? { askedAgency } : {}), ...(leftOutNote ? { leftOutAgencies: leftOutNote } : {}), ...(endedLongOut.length ? { leftOutEndedSchedules: `${endedLongOut.join(', ')}: schedule ended over ${ENDED_SCHEDULE_HIDE_DAYS} days ago; Atlas no longer shows figures for ${endedLongOut.length === 1 ? 'it' : 'them'}, so ${endedLongOut.length === 1 ? 'it is' : 'they are'} left out of this ranking.` } : {}), ...(await unknownRegion(String(args.region ?? '').trim()) ?? {}), source: SOURCE,
    };
  },
  route_frequency: async (args) => {
    const a = await needAgency(args.agency, args.route);
    // from_time "now" (#1627): the hour from the agency's current time, on today's day type.
    const { w, now } = await windowOrNow(a, args);
    const dayType = now && args.day == null ? now.day : data.parseDay(args.day);
    const list = await data.routeList(a, dayType);
    const found = await data.findRouteOn(a, String(args.route ?? ''), dayType);
    if (!found) throw inputError(await data.routeNotFoundNote(a, String(args.route ?? ''), dayType, validThrough(a)));
    // CIV-6292: a name that is a stopped route's own is never answered with another route it only resembles (126 and 126A).
    const stopped = await data.stoppedRouteNote(a, String(args.route ?? ''), found);
    if (stopped) throw inputError(stopped);
    const r = await data.routeWithRows(a, dayType, found);
    const sameRoutes = await data.sameNameRoutes(a, dayType, r, o => routeServiceSpan(a.slug, o, dayType));
    const othersAlong = await data.otherAgenciesAlong(a, found.routeIds);
    const variants = data.letterVariants(list, found).filter(v => !sameRoutes.some(s => s.route === v.name));
    // #1867: a route that runs all night says so, with its Overnight figure, in place of a first or last time.
    const allNight = data.runsThroughNight(found.night);
    // #2095: a feed that gives every trip of a route one direction (STL's 12: both ways as direction 0) has no slower
    // direction to read, so the answer says what it read instead.
    const oneWay = data.runsOneDirection(r);
    const stopName = await data.stopNameOfRows(a, dayType, r);
    // CIV-4792: what the card names the route's directions by (the agency's own words; each direction's line from its stops).
    const cardContext = await data.cardDirectionContext(a, r);
    // CIV-4789: a stop's departures by the same read stop_frequency makes, and the one stop-combining rule combined_frequency uses.
    const branchSource = {
      nameOf: stopName,
      parentOf: await data.stopParentOfRows(a, dayType, r),
      startsAt: async (stopId: string, name: string, headsigns: { own: ReadonlySet<string>; other: ReadonlySet<string> }) => {
        const clean = (set: ReadonlySet<string>) => new Set([...set].map(h => trips.towardsOfDeparture(h, r.shortName, r.longName)));
        const own = clean(headsigns.own), other = clean(headsigns.other);
        const deps = ((await trips.rawDeparturesAtStop(a.slug, name, dayType, stopId, found.routeIds)) ?? []).flat();
        return deps.filter(d => { const h = trips.towardsOfDeparture(d.headsign, d.route ?? r.shortName, r.longName); return own.has(h) || !other.has(h); }).map(d => trips.onPeriodClock(d.start));
      },
      visitsAt: trips.routeVisitsReader(a.slug, dayType, found.routeIds),
      combinedReading: trips.combinedReading,
    };
    const ownStops = await timetableStopsFor(a.slug, found.routeIds, dayType, r.rows).catch(() => null); // CIV-7322
    // CIV-7740: the line's first and last, and its directions', from the one function the lists' hours are made with.
    const { span: hours, directionSpans, oneStopSpans, fullFirsts, startsByDirection, dayStarts } = await lineHours(a, r, found, dayType, { nameOf: stopName, context: cardContext, ownStops });
    // The exact first trip service gives below (not "during the 5 AM hour"), for the Overnight words (Atlas-Internal#1581).
    const serviceFirst = allNight ? null : data.exactFirstMinutes(await readServiceSpan(a.slug, found, dayType)), tripStarts = await trips.routeTripStarts(a.slug, found.routeIds, dayType).catch(() => null);
    // CIV-6937: the Overnight words count every bus, so a shorter one before the first full-route bus is still the morning's first (Fresno 26's 5:55 AM).
    // CIV-7752: none before the first service gives, which is the night before's (NJ Transit 139 on Sunday: 2:07 AM, and the day's first at 3:39).
    const own = dayStarts && [...dayStarts.values()].flat(), at = new Set(own?.map(Math.floor)), lastNights = (t: number) => own != null && !at.has(Math.floor(t)) && !!tripStarts?.some(s => Math.floor(s) === Math.floor(t));
    const firstOfAny = serviceFirst == null ? null : Math.min(...data.startsOfDay([serviceFirst, ...(fullFirsts?.shortBefore ?? []).map(t => t.start)].filter(t => !lastNights(t)), hours), data.exactFirstMinutes(hours) ?? Infinity);
    // The directions list the shorter trips before their firsts; the line says only where its own first or last is one.
    const span = hours && directionSpans.length ? data.withoutListedTrips(hours, oneStopSpans) : hours;
    const later = lastLater(oneStopSpans, hours?.last);
    // CIV-7012: the line's breaks from the timetable's starts, as a direction's are; CIV-4985: else from the rows now, not the release's prebuilt summary.
    const service = span && { ...span, breaks: breaksInEveryDirection(timetableBreaks([...(startsByDirection?.values() ?? [])], data.exactFirstMinutes(span)) ?? data.serviceSpan(r)?.breaks ?? [], directionSpans) };
    const firstStops = (fullFirsts?.shortBefore.find(t => t.start === firstOfAny && t.start !== serviceFirst) ?? [fullFirsts?.stuckLine].find(t => t?.start === firstOfAny))?.stops ?? null;
    const { periods, linesByPeriod } = await routePeriods(r, { serviceFirst: firstOfAny, serviceLast: data.serviceClockMinutes(hours?.last ?? ''), firstStops, tripStarts: own ?? (tripStarts && data.startsOfDay(tripStarts, hours)), cardContext, stopName, branchSource, directionTrips: directionTripsIn(r, cardContext, dayStarts) });
    return {
      // CIV-3508: name is the route as the map labels it ("Viva Blue", not the feed's "VIVA BLUE"); route stays the code other tools take.
      agency: a.name, route: r.name, name: mapLabel(a, r.name, r.longName), mode: r.mode, day: dayType, ...(now ? nowBlock(now, dayType, found.figures[now.period]?.shown === 'no service', { routeIds: found.routeIds }) : await todayLine(a, dayType, { routeIds: found.routeIds }, { onlyWhenSure: true })), scheduleNote: MCP_ANSWER_NOTES.scheduleFirst,
      // #710: on Weekday, the weekdays it runs on where fewer than five (its figures are unchanged).
      ...(dayType === 'Weekday' ? (() => { const weekdayDays = routeWeekdayDays(r.rows); return weekdayDays ? { weekdayDays } : {}; })() : {}),
      periodsRead: oneWay
        ? 'The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don\'t call this the slower direction. stop_frequency gives the typical wait inside the part of the day at one stop, so the two can differ (#2025, CIV-5849).'
        : 'The whole route, not one stop: its slower direction\'s main stretch plus its consistent branches, read at that direction\'s measuring stop. Where no trip is counted there in a part of the day, the figure falls back to the slower direction\'s wait across the part\'s edge, so it can be slower than departures at a terminal. stop_frequency gives the typical wait inside the part of the day at one stop, so the two can differ (#2025, CIV-5849).',
      periods,
      branchSharedNote: MCP_ANSWER_NOTES.branchShared,
      ...(periods.some(p => (p as { branchShared?: ReadonlyArray<{ oneStopOnly?: unknown }> }).branchShared?.some(b => b.oneStopOnly)) ? { oneStopOnlyNote: MCP_ANSWER_NOTES.branchSharedOneStop } : {}),
      cardLinesNote: MCP_ANSWER_NOTES.cardLines,
      // CIV-6221: the note only where a clock time in the card lines, or a direction's last at its line stop, is one Atlas worked out.
      ...estimatedTimesField(!allNight && estimatedLinesShown(await data.routeEstimatedTimes(a, r.rows), linesByPeriod, directionSpans)),
      ...(directionSpans.length ? { directionSpans: oneStopSpans, directionSpansNote: MCP_ANSWER_NOTES.directionSpans + (later ? MCP_ANSWER_NOTES.directionLastLater(later) : '') } : {}),
      // CIV-6956: a route with no directions listed names them in service, and a route of the same name can carry its own (TTC 386 quotes the 86's).
      ...(oneStopSpans.some(d => d.shorterTripsFirst) ? { shorterTripsFirstNote: MCP_ANSWER_NOTES.shorterTripsFirst }
        : (!directionSpans.length && fullFirsts?.shortBefore.length) || JSON.stringify(sameRoutes).includes('"shorterTripsFirst":') ? { shorterTripsFirstNote: MCP_ANSWER_NOTES.shorterTripsFirstRow } : {}),
      runsAllNight: allNight,
      service: allNight ? await data.allNightServiceOf(a, found) : service,
      branches: await data.branchesOf(a, dayType, r, trips.branchStartsReader(a.slug, found.routeIds, dayType, stopName)),
      branchesNote: MCP_ANSWER_NOTES.branches,
      ...(args.stops === true ? { stops: await data.stopsInOrderOf(a, dayType, r, ownStops), stopsNote: MCP_ANSWER_NOTES.stopsInOrder } : {}),
      ownFiguresNote: MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureRoutes),
      // #1561 (CIV-5087): where Live records the agency but not this route (TTC 29), say so; an agency Live doesn't cover gets no note.
      ...(!liveArchiveSlugsNow().includes(a.slug) || routeIsRecorded(a.slug, found.routeIds) ? {} : { liveNote: MCP_ANSWER_NOTES.scheduleNotRecorded(r.name) }),
      ...noExactRouteNameNote(found, args.route, mapLabel(a, r.name, r.longName)),
      ...(othersAlong.length ? { otherAgenciesAlong: othersAlong, otherAgenciesAlongNote: MCP_ANSWER_NOTES.otherAgenciesAlong(a.name) } : {}),
      ...(variants.length ? { variantRoutes: variants.map(v => ({ route: v.name, name: mapLabel(a, v.name, v.longName), mode: v.mode })), variantRoutesNote: MCP_ANSWER_NOTES.variantRoutes(r.name) } : {}),
      ...(() => { const same = sameRoutes; return same.length ? { sameNameRoutes: same, sameNameNote: MCP_ANSWER_NOTES.sameName(a.name) } : {}; })(),
      ...(w ? { window: w.label, hourly: data.hourlyFrequency(r, w.start, w.end, await data.endOfRows(a, dayType, r), await data.stopNameOfRows(a, dayType, r)), windowNote: windowNote(w), hourlyNote: data.HOURLY_NOTE } : {}),
      // CIV-5925 (#1789): before 6 AM "now" is the previous day's Overnight, whose file has little or nothing left, while the new
      // day's first trips (written 4:03 AM in its own file) already run: those hours are read from the new day's rows too.
      ...(w && now?.newDay && args.day == null && !(now.morning && outToday(now.morning, found.routeIds)) ? await newDayHourly(a, found, now.newDay, w) : {}),
      mapLink: mapLink({ route: found.routeIds[0] != null ? { agency: a.slug, routeId: found.routeIds[0] } : undefined, day: dayType }),
      scheduleValidThrough: validThrough(a), source: SOURCE,
    };
  },
  routes_at_frequency: async ({ agency: q, period: p, every: n, day: d }) => {
    const a = await needAgency(q);
    const { key, dayType, now } = await periodOrNow(a, p, d);
    const minutes = everyMinutes(n);
    const all = await routesMeetingWithTimetable(a, dayType, key, minutes);
    // #1952 (CIV-4390): a route counts only where its shown figure (route_frequency's) also meets the figure asked; one the
    // map's filter passes while its shown says Irregular or slower (TTC 87 Sunday evening, YRT 004 weekday PM peak) is
    // listed apart, never as meeting.
    const shownSlower = all.meeting.filter(m => !data.shownMeets(m.shown, minutes));
    const res = { ...all, meeting: all.meeting.filter(m => data.shownMeets(m.shown, minutes)) };
    // CIV-5271 (Atlas-Internal#1630): routes with some trips but no regular frequency are counted and named beside
    // routesRunningInPeriod (routes with a frequency figure, the share's base), so 0 never reads as no service at all. Every one with its
    // name and trips (CIV-6725): a model given a bare number (TTC 996) could give neither.
    const someTrips = res.someTripsOnly.length ? { routesWithSomeTripsOnly: res.someTripsOnly.length, someTripsOnly: res.someTripsOnly.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), schedule: data.scheduleRow(m, key).schedule })), someTripsNote: MCP_ANSWER_NOTES.someTripsOnly } : {};
    // Atlas-Internal#2065: Late ends at 2 AM, so a question about "at night" gets Overnight's counts in the same answer.
    const night = key === 'late' ? await routesMeetingWithTimetable(a, dayType, 'overnight', minutes) : null;
    const overnightToo = night ? { overnightToo: MCP_ANSWER_NOTES.overnightToo(minutes, night.meeting.filter(m => data.shownMeets(m.shown, minutes)).length, night.someTripsOnly.length, night.partOfPeriod.length) } : {};
    const noneNote = res.routesOnDay === 0 ? await data.agencyNoServiceNote(a, dayType) : null;
    return { agency: a.name, ...(now ? nowBlock(now, dayType, res.routesRunningInPeriod === 0 && !res.someTripsOnly.length) : {}), day: dayType, period: periodWithHours(key), ...overnightToo, every: minutes, ...(noneNote ? { answer: noneNote } : { answerMustCover: MCP_ANSWER_NOTES.mustCover([{ count: res.meeting.length, what: `meeting ${headwayOrBetter(minutes)}` }, ...(res.leftOut.length ? [{ count: res.leftOut.length, what: "left out by the map's rule" }] : []), ...(res.partOfPeriod.length ? [{ count: res.partOfPeriod.length, what: 'running only part of this period' }] : []), ...(shownSlower.length ? [{ count: shownSlower.length, what: 'whose schedule reads slower than asked' }] : []), ...(res.someTripsOnly.length ? [{ count: res.someTripsOnly.length, what: 'with some trips but no regular frequency' }] : [])]) }), figureNote: MCP_ANSWER_NOTES.routesAtFrequencyFigure(FIGURE_LABELS.typical), routesOnDay: res.routesOnDay, routesRunningInPeriod: res.routesRunningInPeriod, ...someTrips, meetingCount: res.meeting.length, meeting: res.meeting.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), mode: m.mode, ...data.scheduleRow(m, key) })), ...(shownSlower.length ? { shownSlowerThanAsked: shownSlower.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), ...data.scheduleRow(m, key) })), routesMeetingOnMap: all.meeting.length, shownSlowerNote: MCP_ANSWER_NOTES.shownSlower(minutes, all.meeting.length) } : {}), ...(!res.meeting.length && !res.leftOut.length && !shownSlower.length && res.best.length ? { mostFrequentRunning: res.best.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), mode: m.mode, ...data.scheduleRow(m, key) })), noneMeetingNote: MCP_ANSWER_NOTES.noneMeeting(minutes) } : {}), ...(res.leftOut.length ? { leftOutByRule: res.leftOut.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), ...data.scheduleRow(m, key) })), leftOutNote: MCP_ANSWER_NOTES.leftOutByRule(minutes) } : {}), ...(res.partOfPeriod.length ? { onlyPartOfPeriod: res.partOfPeriod.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), ...data.scheduleRow(m, key) })), onlyPartOfPeriodNote: MCP_ANSWER_NOTES.partOfPeriod(minutes) } : {}), ...(res.slower.length ? { runningLessOften: MCP_ANSWER_NOTES.runningLessOften(minutes, res.slower.map(m => m.route)) } : {}), mapLink: mapLink({ agencies: [a.slug], day: dayType, period: key, every: minutes }), scheduleValidThrough: validThrough(a), source: SOURCE };
  },
  compare_agencies: async ({ agencies, period: p, every: n, day: d, vs_day: vd, vs_period: vp }) => {
    // #1700: an agency left out by its data terms is a note beside the others' rows, not the whole answer.
    const asked = Array.isArray(agencies) ? agencies.map(q => String(q ?? '')) : [];
    const leftOut: string[] = [];
    const lookup = async (q: string) => {
      try {
        const e = await data.findAgencyEntry(q);
        if (e) return e;
      } catch (err) {
        const note = await data.excludedAgencyNote(q);
        if (!note) throw err;
        leftOut.push(note);
        return 'left out' as const;
      }
      const note = await data.excludedAgencyNote(q);
      if (note) { leftOut.push(note); return 'left out' as const; }
      return null;
    };
    const looked = await Promise.all(asked.map(async q => ({ q, e: await lookup(q) })));
    const missing = looked.find(f => !f.e);
    if (missing) {
      const elsewhere = await data.agencyNotOnThisServer(missing.q);
      throw elsewhere ? inputError(await data.notOnThisServerNote([elsewhere.name])) : await data.noAgencyMatching(missing.q);
    }
    const found = looked.flatMap(f => (f.e && f.e !== 'left out' ? [{ q: f.q, e: f.e }] : []));
    if (!found.length && leftOut.length) throw inputError(leftOut.join(' '));
    // "now" reads the first agency's clock (#1627); the answer says so when the others keep another time zone.
    const first = found[0]?.e ?? null;
    if (isNow(p) && !first) throw inputError('Name the agencies to compare.');
    const { key, dayType: firstDay, now } = first ? await periodOrNow(first.members[0], p, d) : { key: needPeriod(p), dayType: data.parseDay(d), now: null };
    // CIV-7507: one day type is compared, so where the agencies' dates don't all run the same one, it is the ordinary day, and each says what it runs.
    const rest = now ? await Promise.all([...new Map(found.flatMap(f => f.e.members).map(m => [m.slug, m])).values()].filter(m => m.slug !== first!.members[0].slug).map(async m => [m.slug, await nowAt(m)] as const)) : [];
    const dayType = now && d == null && rest.some(([, n]) => n.day !== firstDay) ? now.service.own : firstDay;
    // One entry can be several agencies' feeds added together: only the ones that run the day counted are in its number.
    const nowOfSlug = new Map<string, NowService>(now ? [[first!.members[0].slug, now], ...rest] : []);
    const goneSlugs = new Set<string>();
    const minutes = everyMinutes(n);
    // CIV-3208: a second day and part of the day to set against the first ("weekday to Sunday"), counted the same way.
    const vs = vd != null || vp != null ? { dayType: vd != null ? data.parseDay(vd) : dayType, key: vp != null ? needPeriod(vp) : key } : null;
    // One entry per agency or region (shared/agencyGroups.ts): "MTA New York" is its feeds together, a route in two of
    // them counted once.
    // #1683: the same agency named twice ("TTC" and "Toronto Transit Commission") is one row, with a note.
    const byEntry = new Map<string, { e: data.AgencyEntry; names: string[] }>();
    for (const { q, e } of found) { const k = e.members.map(m => m.slug).sort().join(','); (byEntry.get(k) ?? byEntry.set(k, { e, names: [] }).get(k)!).names.push(q); }
    const sameNotes = [...byEntry.values()].filter(x => x.names.length > 1).map(x => MCP_ANSWER_NOTES.sameAgency(x.names, x.e.name));
    // CIV-4790: each agency's own place among every agency Atlas ranks (the count rank_agencies uses), and its share of the
    // routes running in the part of the day; a ranking that can't be read leaves the places out.
    const ranked = await (async () => {
      try {
        const feeds = await data.rankAgencies();
        if (!feeds) return null;
        const ends = await scheduleEnds();
        const counted = (await countRankEntries(await rankEntries(feeds, false), await data.rankWaits(dayType), dayType, PERIOD_KEYS.indexOf(key), minutes)).filter(c => !endedLongEntry(c.a.members, ends));
        return counted;
      } catch { return null; }
    })();
    const placeAmong = (slugs: string[]) => {
      const self = ranked?.find(c => c.a.members.some(m => slugs.includes(m.slug)));
      if (!ranked || !self) return null;
      const by = (m: (c: NonNullable<typeof ranked>[number]) => number) => ({ rank: 1 + ranked.filter(c => m(c) > m(self)).length, tiedWith: ranked.filter(c => m(c) === m(self)).length - 1, ofAgencies: ranked.length });
      return { byRoutesMeeting: by(c => c.meeting.length), byShare: by(c => (c.running ? c.meeting.length / c.running : 0)), note: MCP_ANSWER_NOTES.rankHowToRead(ranked.length) };
    };
    const shareOf = shareOfDay;
    const rows = await Promise.all([...byEntry.values()].map(async ({ e: whole }) => {
      const mine = new Map(whole.members.flatMap(m => { const n = nowOfSlug.get(m.slug); return n && whole.members.length > 1 ? [[m.slug, n] as const] : []; }));
      const { out } = mine.size ? countedToday(mine, [...mine.values()][0], { read: dayType, given: d != null }) : { out: new Map() };
      const e = out.size ? { ...whole, members: whole.members.filter(m => !out.has(m.slug)) } : whole;
      for (const slug of out.keys()) goneSlugs.add(slug);
      const gone = [...out].map(([slug, s]) => notCounted(mine.get(slug)!.who, 'trips', s, dayType));
      const res = await data.entryRoutesMeeting(e, dayType, key, minutes);
      const ends = e.members.map(m => validThrough(m)).filter((x): x is string => !!x).sort();
      const other = vs ? await data.entryRoutesMeeting(e, vs.dayType, vs.key, minutes) : null;
      const place = out.size ? null : placeAmong(e.members.map(m => m.slug));
      // Routes with no frequency for the whole part of the day, counted together: this answer has no list of its own for the part-period ones (#2077).
      const fewTrips = res.someTripsOnly.length + res.partOfPeriod.filter(f => !data.hasPeriodWait(f)).length;
      return { slugs: e.members.map(m => m.slug), agency: e.name, ...(gone.length ? { notCounted: gone } : {}), routesOnDay: res.routesOnDay, routesRunningInPeriod: res.routesRunningInPeriod, ...(fewTrips ? { routesWithSomeTripsOnly: fewTrips } : {}), routesMeeting: res.meeting.length, share: shareOf(res.meeting.length, res.routesRunningInPeriod, dayType, key), ...(place ? { place } : {}), ...(other ? { vs: { routesOnDay: other.routesOnDay, routesRunningInPeriod: other.routesRunningInPeriod, routesMeeting: other.meeting.length, share: shareOf(other.meeting.length, other.routesRunningInPeriod, vs!.dayType, vs!.key), change: other.meeting.length - res.meeting.length,
        // #1409 (CIV-4538): which routes stay, so an answer never infers it from the two counts (Brampton: only 502).
        ...vsRouteLists(res.meeting, other.meeting, r => routeName(e, r.route, r.longName)) } } : {}), scheduleValidThrough: ends[0] ?? null };
    }));
    // A feed left out says why on its row; the lines about today are the others', whose figures are here.
    const [head, ...others] = [...nowOfSlug].filter(([slug]) => !goneSlugs.has(slug)).map(([, n]) => n), elsewhere = others.flatMap(n => todaySay(n, dayType) ?? []);
    const zones = now ? [...new Set(await Promise.all(rows.map(async r => (await data.timeZoneOf(r.slugs[0])) ?? now.timeZone)))] : [];
    return { ...(now ? { ...nowBlock(head ?? now, dayType), ...(elsewhere.length ? { todayElsewhere: elsewhere } : {}), ...(zones.length > 1 ? { nowZones: `These agencies keep different time zones (${zones.join(', ')}); "now" is ${rows[0].agency}'s.` } : {}) } : {}), day: dayType, period: periodWithHours(key), every: minutes, ...(vs ? { vs: { day: vs.dayType, period: periodWithHours(vs.key) }, vsNote: MCP_ANSWER_NOTES.vs } : {}), agencies: rows.map(({ slugs: _slugs, ...row }) => row), countNote: MCP_ANSWER_NOTES.countedAsMap, shareNote: MCP_ANSWER_NOTES.shareHowToRead, ownFiguresNote: MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureAgencies), ...(sameNotes.length ? { sameAgencyNote: sameNotes.join(' ') } : {}), ...(leftOut.length ? { leftOutAgencies: leftOut.join(' ') } : {}), mapLink: mapLink({ agencies: rows.flatMap(r => r.slugs), day: dayType, period: key, every: minutes }), source: SOURCE };
  },
  // CIV-4446: scheduled service amounts (trips, trip-hours, km, span) per route and for the agency, from the timetable.
  service_amounts: async (args) => {
    const a = await needAgency(args.agency);
    const dayType = data.parseDay(args.day);
    const amounts = await trips.serviceAmounts(a.slug, dayType);
    if (!amounts) return { agency: a.name, day: dayType, serviceAmounts: null, note: MCP_ANSWER_NOTES.serviceAmountsNotBuilt(a.name), source: SOURCE };
    const all = await data.routeList(a, dayType);
    const asked = args.route != null ? await data.findRouteOn(a, String(args.route), dayType) : null;
    if (args.route != null && !asked) throw inputError(await data.routeNotFoundNote(a, String(args.route), dayType, validThrough(a)));
    const hours = sixtiethsToTenth;
    const addUp = (xs: number[]) => xs.reduce((n, x) => n + x, 0);
    const rows: Array<{ route: string; name: string; mode: string; trips: number; tripHours: number; km?: number; tripsWithoutKm?: number; first: string | null; last: string | null; shorterTripsFirst?: ShorterTrip[]; runsAllNight?: true; firstMin: number | null; lastMin: number | null; minutes: number }> = [];
    // CIV-7293: an agency with no route that day read as 0 trips with no word of why (Belleville, Saturday, December 26).
    const noneNote = !asked && !all.length ? await data.agencyNoServiceNote(a, dayType) : null;
    const notCounted: string[] = [];
    for (const r of asked ? [asked] : all) {
      const parts = r.routeIds.map(id => amounts.byRoute.get(id)).filter(x => x != null);
      if (!parts.length) { notCounted.push(mapLabel(a, r.name, r.longName)); continue; }
      // A route's trips across its route ids go through combinedService's totalDepartures (CIV-3616 guard).
      const sum = { trips: totalDepartures(parts.map(p => p.trips)), tripMinutes: addUp(parts.map(p => p.tripMinutes)), km: addUp(parts.map(p => p.km)), tripsWithoutKm: totalDepartures(parts.map(p => p.tripsWithoutKm)) };
      const span = await routeServiceSpan(a.slug, r, dayType);
      // #1658: a route that runs all night has no first or last trip, so the network's span is read from the other routes.
      const allNight = data.runsThroughNight(r.night);
      rows.push({ route: r.name, name: mapLabel(a, r.name, r.longName), mode: r.mode, trips: sum.trips, tripHours: hours(sum.tripMinutes), ...(amounts.kmMeasured ? { km: Math.round(sum.km), ...(sum.tripsWithoutKm ? { tripsWithoutKm: sum.tripsWithoutKm } : {}) } : {}), first: span?.first ?? null, last: span?.last ?? null, ...data.shorterTripsOf(span), ...(allNight ? { runsAllNight: true as const } : {}),
        firstMin: allNight ? null : (span?.first != null ? data.serviceClockMinutes(span.first) : null) ?? r.bounds?.first ?? null, lastMin: allNight ? null : (span?.last != null ? data.serviceClockMinutes(span.last) : null) ?? r.bounds?.last ?? null, minutes: sum.tripMinutes });
    }
    const total = (list: typeof rows) => ({ routes: list.length, trips: totalDepartures(list.map(x => x.trips)), tripHours: hours(addUp(list.map(x => x.minutes))), ...(amounts.kmMeasured ? { km: addUp(list.map(x => x.km ?? 0)) } : {}) });
    const firsts = rows.map(x => x.firstMin).filter((x): x is number => x != null), lasts = rows.map(x => x.lastMin).filter((x): x is number => x != null);
    const modes = [...new Set(rows.map(x => x.mode))];
    const { from, size } = pageOf(args); const page = cutList(rows, size, undefined, from);
    return {
      agency: a.name, day: dayType, readOn: amounts.date,
      figures: `Scheduled service on that date: trips (each departure once), trip-hours (each trip from its first departure to its last arrival, a train counting as one vehicle)${amounts.kmMeasured ? ' and km along each trip\'s shape' : ''}.`,
      inServiceNote: MCP_ANSWER_NOTES.inService,
      ...(noneNote ? { answer: noneNote } : {}),
      ...(asked ? {} : {
        agencyTotal: { ...total(rows), span: firsts.length && lasts.length ? { first: data.serviceClock(Math.min(...firsts)), last: data.serviceClock(Math.max(...lasts)) } : null, ...(modes.length > 1 ? { byMode: modes.map(m => ({ mode: m, ...total(rows.filter(x => x.mode === m)) })) } : {}) },
        totalNote: MCP_ANSWER_NOTES.total,
        ...(rows.some(x => x.runsAllNight) ? { allNightRoutes: rows.filter(x => x.runsAllNight).map(x => x.route), allNightNote: MCP_ANSWER_NOTES.spanWithoutAllNight } : {}),
        ...(notCounted.length ? { routesNotCounted: notCounted, notCountedNote: MCP_ANSWER_NOTES.notCounted } : {}),
      }),
      // CIV-5509 (#1711 E3): a route asked for that has no trips says so, as the no-route path does.
      ...(asked && notCounted.length ? { routesNotCounted: notCounted, notCountedNote: MCP_ANSWER_NOTES.notCounted, answer: MCP_ANSWER_NOTES.serviceAmountsNoTrips(notCounted[0], dayType) } : {}),
      ...noExactRouteNameNote(asked, args.route, asked ? mapLabel(a, asked.name, asked.longName) : ''),
      routes: page.rows.map(({ firstMin: _f, lastMin: _l, minutes: _m, ...x }) => x),
      ...(!amounts.kmMeasured ? { kmNote: MCP_ANSWER_NOTES.kmNotBuilt(a.name) } : rows.some(x => x.tripsWithoutKm) ? { kmNote: MCP_ANSWER_NOTES.km } : {}),
      ...(page.truncated ? { more: `Call again with offset ${from + size} for the next ${(n => (n === 1 ? 'route' : `${n} routes`))(Math.min(size, rows.length - from - size))}.` } : {}),
      scheduleValidThrough: validThrough(a), source: SOURCE,
    };
  },
  buses_needed: async (args) => {
    const a = await needAgency(args.agency, args.route);
    // period "now" (#1627): the agency's current part of the day and day type; CIV-5234: a day (Weekday, Saturday, Sunday) is asked for, or today's.
    const { key, dayType, now } = await periodOrNow(a, args.period, args.day);
    // #2302 (CIV-4497): the figures are Studio's Fleet page's, named by that page, not as "buses" for every mode.
    const figuresName = `${PAGE_NAMES.studioVehicles} figures`;
    const route = String(args.route ?? '').trim();
    const every = args.every != null ? parseStudioTarget(args.every) : null; // CIV-5334: to the second, typed 7.5 or 7:30
    const list = await data.routeList(a, 'Weekday');
    const nowInfo = now ? nowBlock(now, dayType, false, route ? { routeIds: data.findRoute(list, route)?.routeIds } : {}) : {};
    if (args.every != null && every == null) return { agency: a.name, period: periodWithHours(key), day: dayType, ...nowInfo, scheduleValidThrough: validThrough(a), answer: MCP_ANSWER_NOTES.busesEveryOutOfRange(args.every) };
    const mapTier = busesMapTier(every); // CIV-5234: the map tier a typed target would be drawn in
    // CIV-4790 (B6: an assistant's hand-added 91 was wrong): the agency's own total, worked out by the same function Studio's
    // Fleet page reads (agencyFleet), for the period and, when asked, the one target.
    // CIV-5620: a route name's mode label, and the period's label inside a sentence ("the AM peak", "the midday").
    const modeOf = (n: string) => list.find(r => r.shortName === n || r.name === n)?.mode;
    const periodInSentence = PERIOD_WORD[key]; // CIV-5848: the shared in-sentence name, not hand-cased here
    const totalFor = async (): Promise<Record<string, unknown> | null> => {
      const all = await data.agencyBusesNeeded(a.slug, key, dayType);
      if (!all.cached || !all.groups.length) return null;
      const fleet = agencyFleet({ slug: a.slug, feed: all.feed, referenceDate: all.referenceDate, periods: { [key]: all.groups } }, key)!;
      const names = all.groups.flatMap(g => g.routes);
      const modes = names.flatMap(n => modeOf(n) ?? []);
      const word = vehiclesWordForLabels(modes);
      const wanted = every != null ? [every] : [...STUDIO_TARGETS];
      const neededAtAll = (groups: StudioVehicleGroup[]) => Object.fromEntries(wanted.flatMap(t => { const n = groupsVehiclesAt(groups, t); return n == null ? [] : [[headwayEveryToSecond(t), n]]; }));
      // CIV-5386 (#1659): the same total split by mode, each group in one part, so the parts add up to the total.
      const labelIds = (label: string) => MODE_DEFINITIONS.find(m => modeLabel(m.id) === label)?.id;
      const parts = fleetPartsByMode(all.groups, g => g.routes.flatMap(n => labelIds(modeOf(n) ?? '') ?? []));
      const byMode = parts.length > 1 ? parts.map(p => ({
        modes: p.modes.map(modeLabel), vehicles: vehiclesWord(p.modes), groups: p.groups.length, routes: p.groups.reduce((n, g) => n + g.routes.length, 0),
        scheduledNow: p.groups.reduce((n, g) => n + g.scheduled, 0), neededAtCurrentFrequency: p.groups.reduce((n, g) => n + g.implied, 0), neededAt: neededAtAll(p.groups),
      })) : null;
      return {
        period: periodWithHours(key), vehicles: word, groups: all.groups.length, routes: names.length,
        scheduledNow: fleet.scheduled, neededAtCurrentFrequency: fleet.implied,
        neededAt: Object.fromEntries(wanted.filter(t => groupsVehiclesAt(all.groups, t) != null).map(t => [headwayEveryToSecond(t), groupsVehiclesAt(all.groups, t)])),
        ...(wanted.some(t => groupsVehiclesAt(all.groups, t) == null) ? { noTotalFor: wanted.filter(t => groupsVehiclesAt(all.groups, t) == null).map(t => headwayEveryToSecond(t)), noTotalNote: MCP_ANSWER_NOTES.busesTotalMissing(wanted.find(t => groupsVehiclesAt(all.groups, t) == null)!) } : {}),
        formedBy: MCP_ANSWER_NOTES.busesTotalFormedBy(word, all.groups.length, names.length),
        ...(byMode ? { byMode, byModeNote: MCP_ANSWER_NOTES.busesByMode } : {}),
      };
    };
    if (!route) {
      const total = await totalFor();
      if (!total) return { agency: a.name, period: periodWithHours(key), day: dayType, ...nowInfo, scheduleValidThrough: validThrough(a), answer: (await data.agencyBusesNeeded(a.slug, key, dayType) as { noDayFigure?: true }).noDayFigure ? MCP_ANSWER_NOTES.busesNoDayFigure(dayType, figuresName) : `${MCP_SERVER_TITLE} has no ${figuresName} for ${a.name} in the ${periodInSentence} yet. Don't estimate a number yourself.` };
      return { agency: a.name, ...nowInfo, day: dayType, ...mapTier, scheduleValidThrough: validThrough(a), agencyTotal: total, source: `${MCP_SERVER_TITLE}'s ${figuresName}, worked out from the agency's own schedule.` };
    }
    // The file names routes by short name ("blue" for Viva Blue, #1632): resolve the name as the other tools do, then fall back to it as typed.
    const named = await data.findRouteOn(a, route, dayType);
    // CIV-7331: a route with figures on other days only is said so. The file's own matcher would take another route its name fits (Galveston 1: 1-3-4-2).
    if (!named && (await Promise.all(DAY_TYPES.map(d => data.findRouteOn(a, route, d)))).some(Boolean)) return { agency: a.name, route, period: periodWithHours(key), day: dayType, ...nowInfo, scheduleValidThrough: validThrough(a), answer: await data.routeNotFoundNote(a, route, dayType, validThrough(a)) };
    const nameInFile = named ? named.shortName || named.name : '';
    // CIV-7103: the file names routes only, so two routes it would call the same (Eau Claire's two "DRC Express") have no figure of their own.
    if (named && list.some(r => r.key !== named.key && (r.shortName || r.name) === nameInFile)) return { agency: a.name, route: nameInFile, period: periodWithHours(key), day: dayType, ...nowInfo, scheduleValidThrough: validThrough(a), answer: MCP_ANSWER_NOTES.busesSameNameInFile(nameInFile, figuresName) };
    const tried = named ? await data.busesNeeded(a.slug, nameInFile, key, dayType) : null;
    const res = tried?.cached && tried.groups.length ? tried : await data.busesNeeded(a.slug, route, key, dayType);
    const period = periodWithHours(key);
    if (!res.cached) return { agency: a.name, route, period, ...nowInfo, scheduleValidThrough: validThrough(a), answer: `${MCP_SERVER_TITLE} has no ${figuresName} for ${a.name} yet. They are worked out once per agency ahead of time, not while you wait. Don't estimate a number yourself.` };
    if (res.noDayFigure) return { agency: a.name, route, period, day: dayType, ...nowInfo, scheduleValidThrough: validThrough(a), answer: MCP_ANSWER_NOTES.busesNoDayFigure(dayType, figuresName) };
    // CIV-5509 (#1711 E5): a route Atlas doesn't have is named so, with the closest names, as the other route tools do.
    if (!res.groups.length && !named) return { agency: a.name, route, period, ...nowInfo, scheduleValidThrough: validThrough(a), answer: await data.routeNotFoundNote(a, route, dayType, validThrough(a)) };
    if (!res.groups.length) {
      // CIV-7293: a route the schedule shows has no trip that day says so here as in route_frequency (YRT 303 on a Saturday); one that runs in another part of the day doesn't.
      const days = await data.daysOfRoute(a, named!.routeIds);
      const off = await data.routeNoServiceNote(a, route, [...new Set([...days.values()].flat())], dayType, [...days.keys()].filter(d => d !== dayType));
      if (off) return { agency: a.name, route, period, day: dayType, ...nowInfo, scheduleValidThrough: validThrough(a), answer: off };
    }
    if (!res.groups.length) return { agency: a.name, route, period, ...nowInfo, scheduleValidThrough: validThrough(a), answer: res.notInFile && (!tried?.cached || tried.notInFile) ? MCP_ANSWER_NOTES.busesRouteNotInFile(route, figuresName) : MCP_ANSWER_NOTES.busesRouteNotThen(route, figuresName, periodInSentence, dayType) };
    const targets = every != null ? [every] : [...STUDIO_TARGETS], missing = every != null && res.groups.some(g => groupVehiclesAt(g, every) == null);
    // #2302: the routes' own vehicle word (shared/modeVehicles.ts): TTC Line 1 counts trains, not buses. The field names
    // keep "Buses" for every mode (they are the tool's API); 'vehicles' says what they count.
    const groupModes = res.groups.flatMap(g => g.routes).flatMap(n => modeOf(n) ?? []);
    const vehicles = vehiclesWordForLabels(groupModes.length ? groupModes : named ? [named.mode] : []);
    const neededAt = (g: StudioVehicleGroup, split: StudioBranchSplit) => Object.fromEntries(targets.flatMap(t => { const n = groupVehiclesAt(g, t, split); return n == null ? [] : [[headwayEveryToSecond(t), n]]; }));
    return {
      // #1688: the schedule's end date, as every schedule tool gives it (and the ends-within-a-week warning reads).
      agency: a.name, route, period, ...nowInfo, scheduleValidThrough: validThrough(a),
      ...noExactRouteNameNote(named, route, named ? mapLabel(a, named.name, named.longName) : ''),
      ...(res.olderSchedule ? { note: MCP_ANSWER_NOTES.olderSchedule(res.feed) } : {}),
      day: MCP_ANSWER_NOTES.busesDay(dayType, res.referenceDate), ...mapTier, vehicles,
      groups: res.groups.map(g => ({
        routesSharingBuses: g.routes, formedBy: MCP_ANSWER_NOTES.busesGroupFormedBy(g.routes, vehicles),
        scheduledNow: g.scheduled,
        neededAtCurrentFrequency: g.implied,
        // Summed over every direction and branch of the group (#1618), not one round trip.
        runningMinutesAllPatterns: g.runningMin,
        layoverMinutesAllPatterns: g.layoverMin,
        // The same figures Studio's buses-needed page shows for each branch split; any target from the group's vehicle-minutes (CIV-5334).
        neededAt: neededAt(g, 'current'),
        ...(g.atTargetEven ? { neededAtWithBranchesEven: neededAt(g, 'even'), neededAtNote: MCP_ANSWER_NOTES.busesTargetOnSharedStretch } : {}),
      })),
      ...(await totalFor().then(t => (t ? { agencyTotal: t } : {}))),
      // Atlas-Internal#1787 (CIV-5927): an agency whose figures are only the presets says so, not "any frequency".
      targetsNote: res.groups.every(g => g.vehicleMinutes != null) ? MCP_ANSWER_NOTES.targets(vehicles) : MCP_ANSWER_NOTES.targetsPresetsOnly(vehicles),
      ...(missing ? { warning: MCP_ANSWER_NOTES.busesNoEveryFigure(every!, res.groups.filter(g => groupVehiclesAt(g, every!) == null).flatMap(g => g.routes)) } : {}),
      // CIV-4418 round 1 (B6): an assistant added Kingston's routes one by one and called the sum Atlas's.
      howToRead: MCP_ANSWER_NOTES.busesHowToRead(vehicles),
      source: `${MCP_SERVER_TITLE}'s ${figuresName}, worked out from the agency's own schedule.`,
    };
  },
  routes_near: async ({ agency: q, place, metres, when, period: p, day: d }) => {
    const a = await needAgency(q);
    // #1750: with "now", the first and last trips and each route's now figure read one service day, the one now falls in
    // (4:42 AM Monday is Sunday's service); without it, Weekday.
    const now = isNow(when) ? await nowAt(a) : null;
    // CIV-6644 (#1757, #1826): a part of the day asked gives each route's schedule here, so no second list is joined.
    const asked = !now && p != null ? { key: needPeriod(p), day: data.parseDay(d) } : null;
    const res = now
      ? await data.routesNear(a, String(place ?? ''), metres != null ? Number(metres) : NEARBY_SEARCH_METERS, w => routeServiceSpan(a.slug, w, now.day), now.day)
      : asked ? await data.routesNear(a, String(place ?? ''), metres != null ? Number(metres) : NEARBY_SEARCH_METERS, w => routeServiceSpan(a.slug, w, asked.day), asked.day)
      : await data.routesNear(a, String(place ?? ''), metres != null ? Number(metres) : NEARBY_SEARCH_METERS, w => routeServiceSpan(a.slug, w, 'Weekday'));
    // Atlas-Internal#1849 (CIV-5954): the closest stop names sit at separate sites; each is offered, none is answered for.
    if ('sites' in res && res.sites) return { agency: a.name, place, routes: [], places: res.sites.map(names => cutList(names, 3).rows), note: MCP_ANSWER_NOTES.severalPlaces(res.sites.length), scheduleValidThrough: validThrough(a) };
    if (!res.matchedStops.length) {
      // CIV-5278 (Atlas-Internal#1637): the closest stop names, so "Downtown Brampton Terminal" offers "Downtown Terminal".
      const closest = await data.closestStopNames(a, String(place));
      return { agency: a.name, place, routes: [], ...(closest.length ? { closest } : {}), note: closest.length ? MCP_ANSWER_NOTES.noPlaceMatchClosest : MCP_ANSWER_NOTES.noPlaceMatch, scheduleValidThrough: validThrough(a) };
    }
    const ownFiguresNote = MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureNear);
    // Atlas-Internal#1823, #1826 (round b3): answers named one or a few of the routes listed here, as if they were all.
    const everyRowNote = res.routes.length > 1 ? { everyRowNote: MCP_ANSWER_NOTES.giveEveryRow(res.routes.length, 'routes') } : {};
    const inPeriod = asked && new Map((await data.routeList(a, asked.day)).map(r => [r.name, r.figures[asked.key] && { shown: r.figures[asked.key].shown, schedule: data.scheduleRow(r.figures[asked.key], asked.key).schedule }] as const));
    if (asked && inPeriod) return { agency: a.name, place, day: asked.day, period: periodWithHours(asked.key), ...res, routes: res.routes.map(r => ({ ...r, schedule: nearSchedule(r, asked.day, inPeriod.get(r.route)?.schedule) })), scheduleNote: MCP_ANSWER_NOTES.nearScheduleWholeRoute, ownFiguresNote, ...everyRowNote, scheduleValidThrough: validThrough(a), source: SOURCE };
    if (!now) return { agency: a.name, place, ...res, ownFiguresNote, ...everyRowNote, scheduleValidThrough: validThrough(a), source: SOURCE };
    // when "now" (#1627): each route's service in the current part of the day, on that same service day.
    const today = new Map((await data.routeList(a, now.day)).map(r => [r.name, { shown: r.figures[now.period]?.shown, ids: r.routeIds }]));
    const noFigures = MCP_ANSWER_NOTES.nearNoFigures(now.day), todays = figuresAreTodays(now.service);
    const listed = res.routes.map(r => ({ ...r, now: outToday(now.service, today.get(r.route)?.ids ?? []) ? 'no service' : nearSchedule(r, now.day, today.get(r.route)?.shown) }));
    // CIV-7507: where today's date doesn't run that day's timetable, its figures are never called now's.
    const routes = listed.map(({ now: schedule, ...r }) => {
      const unsure = todays ? unsureToday(now.service, today.get(r.route)?.ids ?? []) : null;
      return todays && !unsure ? { ...r, now: schedule } : { ...r, ...(unsure ? { today: unsure } : {}), ordinarySchedule: schedule };
    });
    return { agency: a.name, place, ...nowBlock(now, now.day, listed.every(r => r.now === 'no service'), { names: new Set(res.routes.map(r => r.route)) }), ...(todays && listed.some(r => r.now === noFigures) && listed.every(r => r.now === 'no service' || r.now === noFigures) ? { nowNote: MCP_ANSWER_NOTES.nowNoneShown(now) } : {}), day: now.day, ...res, routes, scheduleNote: MCP_ANSWER_NOTES.nearScheduleWholeRoute, ownFiguresNote, ...everyRowNote, scheduleValidThrough: validThrough(a), source: SOURCE };
  },
  stop_frequency: async ({ agency: q, stop, stop_id, route, day: d }) => {
    const a = await needAgency(q, route);
    const dayType = data.parseDay(d);
    const stopId = stop_id != null && String(stop_id).trim() ? String(stop_id).trim() : null;
    if (!stopId && !String(stop ?? '').trim()) return { agency: a.name, matched: null, note: MCP_ANSWER_NOTES.giveStop };
    const res = await data.stopFrequency(a, String(stop ?? ''), dayType, route != null ? String(route) : null, stopId);
    if ('stopIdNotFound' in res) return { agency: a.name, stop_id: stopId, matched: null, note: MCP_ANSWER_NOTES.stopIdNotFound(a.name, stopId), scheduleValidThrough: validThrough(a) };
    if (res.matched === null) return res.choices?.length
      ? { agency: a.name, stop, matched: null, choices: res.choices, ...(res.more ? { more: res.more } : {}), note: MCP_ANSWER_NOTES.severalStops }
      : await data.noStopAnswer(a, String(stop ?? ''), { scheduleValidThrough: validThrough(a) });
    // CIV-5361 (#1672): a route the agency doesn't have is an error with route_frequency's note (another day, another
    // agency's name, the closest names), never a silent routeNotFound beside every route at the stop.
    if ('routeNotFound' in res) throw inputError(await data.routeNotFoundNote(a, String(route), dayType, validThrough(a)));
    // CIV-2089, CIV-3264 (#1971): how often any route leaves the stop, from the published timetable on both servers.
    // #2228: with a route asked for, the every-route reading is that route's alone; it's kept out of the answer itself.
    const { routeIdsRead, stopIdsRead, noNumber, ...card } = res;
    // CIV-7507: apps read this tool for today's buses, so it says when today isn't the ordinary day.
    const today = await todayLine(a, dayType, route != null && String(route).trim() ? { routeIds: routeIdsRead } : {});
    const departures = await trips.departuresAtStop(a.slug, res.matched, dayType, stopId, routeIdsRead, stopIdsRead).catch(() => null);
    // CIV-6045 (Atlas-Internal#1868): a part of the day with no number counts the trips that leave this stop, not the route's.
    const timetableNames = await trips.timetableRouteNames(a.slug).catch(() => null);
    const shown = withStopLongestWaits(stopOwnTrips(card, noNumber, departures, noNumber.length ? timetableNames : null, stopIdsRead.length === 1), departures, timetableNames);
    const oneRoute = route != null && String(route).trim() !== '';
    // #2300 (CIV-4486): a one-route reading goes out as thisRoute, never under the every-route key.
    // #1558: with the card's own row for the route here, the reading gives counts only (the card's figure is the frequency).
    const reading = departures ? trips.allRoutesReading(departures, oneRoute, oneRoute && !('servedWithoutDepartures' in shown) && !('routeNotHereNote' in res && res.routeNotHereNote))
      : 'routeNotHereNote' in res && res.routeNotHereNote ? res.routeNotHereNote
      : oneRoute ? 'Atlas has no departure times yet for this route at this stop. Give the route\'s figures above.'
      : 'Atlas has no departure times yet for this stop, so no combined figure for every route. Give each route\'s own figure and don\'t add them up.';
    // CIV-4449 (Atlas-Internal#1366): destinations the one-route reading counts but no row names, so its faster figure can be checked.
    const noRow = oneRoute && departures ? trips.destinationsWithoutRow(shown.routes ?? [], departures) : [];
    const noRowFields = noRow.length ? { destinationsWithoutRow: noRow, destinationsWithoutRowNote: MCP_ANSWER_NOTES.destinationsWithoutRow(noRow) } : {};
    // #1405 (CIV-4512): a route asked for that the timetable has leaving here is never also "no trip leaves from this stop"
    // (TTC 63 at stop 5916, whose card has no row because the feed splits its trips at Ossington).
    // CIV-7155: a route Atlas has only on other days isn't one whose trips end here (GO's RH train at Union on a Saturday). Told by
    // route ID, as a route with no number goes by its ID here (CTA's Green Line, "G"); the words are route_frequency's own.
    if (oneRoute && !departures && 'servedWithoutDepartures' in shown) {
      const days = await data.daysOfRoute(a, routeIdsRead), dayIds = days.get(dayType);
      // Its trips end here only where Atlas has the day's figures under an ID that stops here; else the note says what Atlas has at this stop.
      const endsHere = dayIds?.some(id => routeIdsRead.includes(id)) && (await data.routeList(a, dayType)).some(r => r.bounds != null && r.routeIds.some(id => dayIds.includes(id)));
      if (!endsHere) {
        const timetable = await trips.timetableRouteNames(a.slug).catch(() => null);
        const here = new Set<DayType>();
        for (const [d, ids] of days) if (d !== dayType && (!timetable || await trips.departuresAtStop(a.slug, res.matched, d, stopId, ids, stopIdsRead).catch(() => null))) here.add(d);
        const asked = String(route).trim();
        const { servedWithoutDepartures: _without, servedWithoutDeparturesNote: _guess, ...rest } = shown;
        // CIV-7331: another route its name also fits, or its version under the day's own name, is named as its own, as route_frequency does.
        const other = dayIds ? null : await data.similarRouteOn(a, asked, dayType) ?? await data.dayNamedRoute(a, [asked], dayType);
        const noFiguresNote = ((!dayIds && (await data.routeNoServiceNote(a, asked, [...new Set([...routeIdsRead, ...[...days.values()].flat()])], dayType, [...days.keys()]) ?? await data.otherDaysNote(a, asked, dayType, d => here.has(d)))) || MCP_ANSWER_NOTES.stopNoDepartures(asked, dayType, [...here])) + MCP_ANSWER_NOTES.similarRoute(asked, dayType, other);
        return { agency: a.name, day: dayType, ...today, ...rest, ...stopIdNameNote(stopId, String(res.matched), stop), noFiguresNote, mapLink: mapLink({ agencies: [a.slug], day: dayType }), scheduleValidThrough: validThrough(a), source: SOURCE };
      }
    }
    if (oneRoute && departures && 'servedWithoutDepartures' in shown) {
      const { servedWithoutDepartures: _without, servedWithoutDeparturesNote: _note, ...rest } = shown;
      return { agency: a.name, day: dayType, ...today, ...estimatedTimesField(!!departures.some(d => d.estimated)), ...rest, noCardRowNote: MCP_ANSWER_NOTES.noCardRowHere(String(route).trim()), [trips.stopReadingKey(oneRoute)]: reading, ...noRowFields, mapLink: mapLink({ agencies: [a.slug], day: dayType }), scheduleValidThrough: validThrough(a), source: SOURCE };
    }
    // CIV-4719: with no route asked, a route the card has no row for but the timetable has leaving here is named as such,
    // never as "no trip leaves from this stop" beside an every-route reading that counts its departures.
    let served: Record<string, unknown> = {}, kept: Record<string, unknown> = shown;
    if (!oneRoute && departures && 'servedWithoutDepartures' in shown && shown.servedWithoutDepartures?.length) {
      const { servedWithoutDepartures: _w, servedWithoutDeparturesNote: _n, ...rest } = shown;
      kept = rest;
      const names = await data.routeIdNames(a);
      const leaving: string[] = [], none: string[] = [];
      for (const r of shown.servedWithoutDepartures) {
        const ids = routeIdsRead.filter(id => names.get(id)?.name === r);
        (ids.length && await trips.departuresAtStop(a.slug, res.matched, dayType, stopId, ids).catch(() => null) ? leaving : none).push(r);
      }
      served = {
        ...(none.length ? { servedWithoutDepartures: none, servedWithoutDeparturesNote: MCP_ANSWER_NOTES.servedWithoutDepartures(none) } : {}),
        ...(leaving.length ? { noCardRow: leaving, noCardRowNote: MCP_ANSWER_NOTES.noCardRowsHere(leaving) } : {}),
      };
    }
    // CIV-4720: a stop name that names a different stop from stop_id's is said, never silently dropped.
    const nameNote = stopIdNameNote(stopId, String(res.matched), stop);
    return { agency: a.name, day: dayType, ...today, ...estimatedTimesField(!!departures?.some(d => d.estimated)), ...kept, ...served, ...nameNote, [trips.stopReadingKey(oneRoute)]: reading, ...noRowFields, mapLink: mapLink({ agencies: [a.slug], day: dayType }), scheduleValidThrough: validThrough(a), source: SOURCE };
  },
};

// CIV-6783: every other tool that gives a route's first bus says what its shorterTripsFirst is; route_frequency's note names its directions.
for (const tool of ['route_history', 'route_standards', 'routes_by_hours', 'service_amounts', 'routes_near']) {
  const answer = handlers[tool];
  handlers[tool] = async args => withShorterTripsNote(await answer(args));
}
