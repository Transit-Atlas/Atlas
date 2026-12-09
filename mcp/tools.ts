/**
 * The Atlas Studio MCP tools that read only published data (CIV-1840): their handlers, with no file, process or pipeline
 * import, so the local stdio server and the hosted Worker serve the very same tools. The store they read is set with
 * useStore() in atlasData.ts. Definitions are in toolDefs.ts, shared helpers in toolHelpers.ts, the Live tools in
 * liveTools.ts, and trip times and combined frequency in tripTools.ts.
 */
import { PERIOD_KEYS, PERIOD_LABELS, periodWithHours } from '../shared/config';
import { clockTime } from '../shared/timeText';
import type { DayType } from '../shared/rules/days';
import type { PeriodKey } from '../shared/config';
import type { NightServiceFrequency } from '../shared/nightService';
import { countryForRegion } from '../shared/regionCountry';
import * as data from './atlasData';
import { cardLinesFor, directionSpansFor } from './atlasData/cardLines';
import { branchSharedFor } from './atlasData/branchShared';
import { headwayEvery, headwayEveryToSecond } from '../shared/headwayText';
import { AGENCIES_NEAR_DEFAULT_KM, FIND_ROUTE_SHOWN, NEARBY_SEARCH_METERS, RANK_AGENCIES_MAX, RANK_ROUTES_SHOWN, ENDED_SCHEDULE_HIDE_DAYS } from '../shared/rules/limits';
import { findRouteList } from './findRouteList';
import { DAY_TYPES } from '../shared/rules/days';
import { LIVE_TOOLS, liveHandlers } from './liveTools';
import { routeIsRecorded } from '../shared/liveCoverage';
import { LIVE_ARCHIVE_SLUGS } from '../shared/liveAccess';
import { historyAgencyList, liveAgencyList } from './agencyLists';
import { docsHandlers } from './docsTools';
import { speedHandlers } from './speedTools';
import { scheduleChangesHandlers } from './scheduleChangesTools';
import { tripHandlers } from './tripTools';
import { transferHandlers } from './transferTools';
import { onDemandOnlyAgencies } from './onDemandTools';
import * as trips from './tripData';
import { partialPeriodReadings } from './partialReadings';
import { agencyCount, agencyGroupName, groupAgencies, groupHome, type AgencyGroup } from '../shared/agencyGroups';
import { busesMapTier, withoutCredit, needAgency, needPublicAgency, needPeriod, mapLink, validThrough, SOURCE, windowNote, window, nowAt, nowBlock, periodOrNow, windowOrNow, type Args, FIGURE_LABELS, gradeFigure, scheduleEndsSoon, endedLongIso, endedLongEntry, scheduleEnds, pageOf, stopIdNameNote, endedRecentlyIso } from './toolHelpers';
import { isNow, timeZoneText } from './nowClock';
import { sameRegion } from './places';
import { redistributionExclusion } from '../shared/rules/redistribution';
import { totalDepartures } from '../shared/combinedService';
import { STUDIO_TARGETS, agencyFleet, fleetPartsByMode, groupVehiclesAt, groupsVehiclesAt, parseStudioTarget, type StudioBranchSplit, type StudioVehicleGroup } from '../shared/studioVehicles';
import { routeName } from './routeName';
import { rankEntries, countRankEntries, sharePercent } from './rankCounts';
import { vsRouteLists } from './compareVs';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { historyHandlers } from './historyTools';
import { vehiclesWord, vehiclesWordForLabels } from '../shared/modeVehicles';
import { MODE_DEFINITIONS, modeLabel } from '../shared/modes';
import { MCP_SERVER_TITLE, PAGE_NAMES } from '../shared/pageNames';
import { leftOutIn, unknownRegion, networkTotals } from './regionTotals';
import { inputError } from '../shared/mcpInputError';

/** CIV-3508: a route as the map and cards label it (mcp/routeName.ts). */

/** #2135, CIV-5440: agencies a list found but leaves out by their data terms, each with its reason; one wording for the name and the near search. */
const heldNote = (held: ReadonlyArray<{ slug: string; name: string }>, lead: string): { leftOutAgencies?: string } =>
  held.length ? { leftOutAgencies: `${lead}, but left out by their data terms, though the Atlas map shows them: ${held.slice(0, 8).map(a => `${a.name} (${redistributionExclusion(a.slug)?.reason ?? ''})`).join('; ')}.` } : {};
export const mapLabel = routeName;

export * from './toolDefs';
export * from './toolHelpers';
export { LIVE_TOOLS };

/** Days after which a schedule comparison may no longer be the agency's latest change (#1624: Hamilton's compared two spring 2026 schedules in November). */
/**
 * CIV-4464: a route's first and last trips with the timetable's first departure (withTimetableFirst, CIV-3571). The one
 * path route_frequency and routes_by_hours both read, so they give the same first trip.
 */
export async function routeServiceSpan<S extends { first: string | null; last?: string | null }>(slug: string, r: { span: S | null; routeIds: readonly string[]; night?: NightServiceFrequency | null }, day: DayType): Promise<S | null> {
  // Atlas-Internal#1658 (CIV-5385): a route that runs through the night has no first or last trip of the day (#1867), so the
  // timetable never fills one in. Durham's N1 read "first 1:15 AM" on Sunday from Saturday night's after-midnight trips.
  if (data.runsThroughNight(r.night)) return r.span;
  const [f, starts] = await Promise.all([trips.routeFirstDeparture(slug, r.routeIds, day), trips.routeTripStarts(slug, r.routeIds, day)]);
  const span = data.withTimetableFirst(r.span, f.first, f.mayBeNightTail, f.dayFirst);
  // CIV-5164 (#1595): the last trip from the timetable too, so the line's last is never earlier than a direction's.
  return span && typeof span.last === 'string' && starts?.length ? data.withTimetableLast(span as S & { last: string | null }, starts[starts.length - 1]) : span;
}

/**
 * CIV-4970 (Transit-Atlas/Atlas-Internal#1531): a year-by-year route_history answer where a schedule shows a range ("every
 * 8–16 min") gets historyRange, as the two-date comparison does, so TTC 29's range in 2024 and 2026 beside a single 8 in 2025
 * is not read as a change in service. The range itself is History's one range rule (frequencyWithLowText, as History shows it).
 */
export const historyShowsRange = (h: object): boolean =>
  'schedules' in h && Array.isArray(h.schedules) && h.schedules.some(r => Object.values(r as Record<string, unknown>).some(v => typeof v === 'string' && /^every \d+–\d+ min/.test(v)));

export { COMPARISON_STALE_DAYS, mapGradeOf, scheduleSideText, staleComparisonNote } from './scheduleChangesTools';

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
  // CIV-4445: the agencies (and their routes) a name that didn't settle may mean, closest first, read by the same matcher
  // every tool uses (findAgency): the one it settles on, the several it answers to, or the closest few when none.
  find_route: async ({ agency, route }) => {
    const q = String(agency ?? '').trim();
    let r = String(route ?? '').trim();
    if (!q) throw inputError('Give the agency name as asked (and the route, if one was named).');
    let found: Awaited<ReturnType<typeof data.closestAgencies>>, how: string;
    let guessed = false;
    try {
      const a = await data.findAgency(q);
      // #1192: an on-demand-only service (no fixed routes) is in Atlas too: name it rather than the closest other agencies.
      const onDemand = a ? [] : await onDemandOnlyAgencies(q);
      if (onDemand.length) return { asked: { agency: q, ...(r ? { route: r } : {}) }, result: `"${q}" ${MCP_ANSWER_NOTES.onDemandOnlyFound}`, matches: onDemand.slice(0, FIND_ROUTE_SHOWN).map(x => ({ agency: x.name, region: x.region, onDemandOnly: true })), note: MCP_ANSWER_NOTES.onDemandOnly };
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
    const matches = await Promise.all(found.slice(0, FIND_ROUTE_SHOWN).map(async a => {
      if (!r) return { agency: a.name, region: a.region ?? null };
      const seen = new Map<string, data.RouteSummary>();
      for (const day of DAY_TYPES) for (const x of await data.routeList(a, day).catch(() => [])) if (!seen.has(x.key)) seen.set(x.key, x);
      const all = [...seen.values()];
      return { agency: a.name, region: a.region ?? null, ...findRouteList(a, all, r) };
    }));
    // CIV-4987 (#1542): nothing close is said plainly, with how to ask for a route by its name, not as an empty closest list.
    if (!found.length) return { asked: { agency: q, ...(r ? { route: r } : {}) }, result: `"${q}" matches no agency here.`, matches, note: MCP_ANSWER_NOTES.findRouteNoAgency };
    // #1591: the closest names are guesses with none of their data given, so they carry no feed credit.
    const answer = {
      asked: { agency: q, ...(route ? { route: String(route).trim() } : {}) }, result: `"${q}" ${how}.`, matches,
      ...(found.length > FIND_ROUTE_SHOWN ? { more: found.length - FIND_ROUTE_SHOWN } : {}),
      note: MCP_ANSWER_NOTES.findRoute,
    };
    return guessed ? withoutCredit(answer) : answer;
  },
  list_agencies: async ({ query, region, country, near, km, include_parts, history, live }) => {
    if (near != null) {
      const res = await data.agenciesNear(String(near), km != null ? Number(km) : AGENCIES_NEAR_DEFAULT_KM);
      if (!res) throw inputError(`No agency or city matching "${near}".${MCP_ANSWER_NOTES.closestNames((await data.closestAgencies(String(near))).map(x => x.name))}`);
      const { serverHas, atlasHas, held, ...rest } = res;
      // #1687: a server with only some of Atlas's agencies (the hosted pilot) marks the ones it can't answer for.
      const partial = serverHas < atlasHas;
      const missing = res.agencies.slice(0, 40).filter(a => !a.here);
      const pilotNote = partial && missing.length ? await data.notOnThisServerNote(missing.length <= 3 ? missing.map(a => a.name) : ['The agencies marked "not on this server"']) : null;
      return {
        ...rest, ...(pilotNote ? { note: [rest.note, pilotNote].filter(Boolean).join(' ') } : {}),
        agencies: res.agencies.slice(0, 40).map(a => `${a.name} | ${a.region ?? ''} | ${a.km} km${partial && !a.here ? ' | not on this server' : ''}`),
        columns: `name | region | distance from ${res.centredOn} to each agency's nearest stop or route end (its area centre where Atlas has no stops for it)${partial ? ' | "not on this server" where this server has no schedules for it' : ''}`,
        // CIV-5440 (Atlas-Internal#1691): the agencies nearby left out by their data terms, in the name search's words (#2135).
        ...heldNote(held, 'Also nearby'),
      };
    }
    const q = String(query ?? '').trim().toLowerCase(), reg = String(region ?? '').trim().toLowerCase(), ctry = String(country ?? '').trim();
    const all = await data.availableAgencies();
    // CIV-5382, CIV-5274: History's and Live's lists narrow by query, region and country as the agency list does.
    const narrowed = (g: AgencyGroup<(typeof all)[number]>) =>
      (!q || g.members.some(a => [a.slug, a.name, ...(a.cities ?? [])].some(x => data.hasWordsAt(x, q))) || (!!g.parent && data.hasWordsAt(g.parent.name, q)))
      && (!reg || g.members.some(a => sameRegion(a.region, reg))) && (!ctry || data.sameCountry(countryForRegion(groupHome(g).region), ctry));
    if (live === true) return liveAgencyList(all.filter(a => LIVE_ARCHIVE_SLUGS.includes(a.slug)), narrowed);
    if (history === true) return historyAgencyList(all, narrowed);
    // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds are one row under its name.
    const entries = groupAgencies(all);
    if (!q && !reg && !ctry) {
      // #2070: the total is what the Agencies page counts (agencyCount), never only the ones this server answers for.
      const covered = agencyCount(await data.coveredAgencies());
      const byTerms = covered - agencyCount(await data.publicAgencies());
      const notHere = covered - byTerms - entries.length;
      // CIV-5280 (Atlas-Internal#1639): the agencies over 90 days ended are counted apart, as totals.answeredHere counts
      // them, so the two counts in one answer agree (626 here beside 619 in totals).
      const ends = await scheduleEnds();
      const endedLong = entries.filter(e => endedLongEntry(e.members, ends)).length;
      const answered = entries.length - endedLong;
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
    // #1681: an operator's name (Metrolinx) lists the agencies it runs, which Atlas lists under their own names.
    const operator = q ? data.operatorNamed(q, all) : null;
    // #1705: an agency's short name (HSR) finds it, as it does in the route tools.
    const short = q ? await data.shortNames() : new Map<string, string>();
    // #2049: a name the agency went by before ("Port Authority") finds it too.
    const former = q ? await data.formerNames() : new Map<string, string[]>();
    const aliases = q ? await data.searchAliases() : new Map<string, string[]>();
    const matches = (g: (typeof entries)[number]) => {
      const home = groupHome(g);
      // A name or place matches where a word starts ("GO Transit" is not inside "Chicago Transit", #1682).
      return (!q || (g.parent && [g.parent.slug, g.parent.name].some(x => data.hasWordsAt(x, q))) || g.members.some(a => [a.slug, a.name, short.get(a.slug) ?? '', ...(former.get(a.slug) ?? []), ...(aliases.get(a.slug) ?? []), ...(a.cities ?? [])].some(x => data.hasWordsAt(x, q))) || !!operator?.members.some(a => g.members.includes(a)))
        && (!reg || g.members.some(a => sameRegion(a.region, reg)))
        && (!ctry || data.sameCountry(countryForRegion(home.region), ctry));
    };
    const byWords = entries.filter(matches);
    // #2297 (CIV-4515), CIV-4523: a name the route tools resolve ("NJ Transit Bus" is NJ Transit) finds it here too, through
    // findAgency's own matcher; where that matcher would ask which agency is meant, each of them is listed.
    // A mode typed beyond the agency's names ("County Transit Rail") keeps only agencies that may run it, by their ranking rows.
    const rankRows = !byWords.length && q ? new Map(((await data.rankAgencies().catch(() => null)) ?? []).map(x => [x.slug, x])) : null;
    const tie = !byWords.length && q ? await data.agenciesMatching(String(query), all, slug => { const r = rankRows?.get(slug); return r ? data.modesMaybeRun(r) : null; }) : { agencies: [] };
    const resolved = tie.agencies;
    const hitGroups = resolved.length ? entries.filter(g => g.members.some(m => resolved.includes(m)) && (!reg || g.members.some(a => sameRegion(a.region, reg))) && (!ctry || data.sameCountry(countryForRegion(groupHome(g).region), ctry))) : byWords;
    const earliest = (xs: Array<string | null>) => xs.filter((x): x is string => !!x).sort()[0] ?? null;
    // CIV-2081: when its schedule runs out (the earliest of a parent's feeds). #1905: no "schedule added" date: Atlas records
    // when it last refreshed an agency, not when the schedule changed, so an old schedule read as new.
    // CIV-4523: a tie from findAgency's matcher is a short list, as find_route's closest matches are, with how many more.
    const tieMore = resolved.length ? Math.max(0, hitGroups.length - FIND_ROUTE_SHOWN) : 0;
    const hits = (resolved.length ? hitGroups.slice(0, FIND_ROUTE_SHOWN) : hitGroups).map(g => ({ name: agencyGroupName(g, a => a.name), slug: groupHome(g).slug, region: groupHome(g).region, end: earliest(g.members.map(m => validThrough(m))), parts: g.parent ? g.members : null }));
    // include_parts (#1625): a parent agency's feeds too, each with its own schedule end, as rank_agencies lists them.
    const parts = include_parts === true ? Object.fromEntries(hits.slice(0, 40).filter(h => h.parts).map(h => [h.name, h.parts!.map(m => `${m.name} | ${validThrough(m) ?? ''}`)])) : null;
    // #1192: on-demand-only services (no fixed-route schedule) the name or place matches, from the on-demand release.
    const onDemand = q ? (await onDemandOnlyAgencies(String(query))).filter(a => (!reg || sameRegion(a.region, reg)) && (!ctry || data.sameCountry(countryForRegion(a.region), ctry))) : [];
    const onDemandRows = onDemand.slice(0, 40).map(a => `${a.name} | ${a.region ?? ''} | on-demand only`);
    if (!hits.length && onDemand.length) return { matches: onDemand.length, agencies: onDemandRows, columns: 'name | region | on-demand only (no fixed-route schedule)', note: MCP_ANSWER_NOTES.onDemandOnly };
    if (!hits.length && tie.otherMode) {
      const near = tie.otherMode, kind = rankRows?.get(near.slug)?.kind;
      return { matches: 0, note: MCP_ANSWER_NOTES.noAgencyOfMode(query, near.name, kind) };
    }
    if (!hits.length && q) {
      const excluded = await data.excludedAgencyNote(q, false, x => (!reg || sameRegion(x.region, reg)) && (!ctry || data.sameCountry(countryForRegion(x.region), ctry)));
      if (excluded) return { matches: 0, note: excluded };
    }
    if (!hits.length) {
      // #1687: agencies Atlas has that this server carries no schedules for (the hosted pilot): say so instead of nothing.
      const haveSlugs = new Set(all.map(a => a.slug));
      const elsewhere = groupAgencies((await data.publicAgencies()).filter(a => !haveSlugs.has(a.slug))).filter(matches);
      if (elsewhere.length) return { matches: 0, note: await data.notOnThisServerNote(elsewhere.slice(0, 5).map(g => agencyGroupName(g, a => a.name)), Math.max(0, elsewhere.length - 5)) };
    }
    if (!hits.length && !q && (reg || ctry)) {
      const leftOut = await leftOutIn('list', reg, ctry);
      if (leftOut) return { matches: 0, leftOutAgencies: leftOut };
    }
    if (!hits.length && reg) {
      const unknown = await unknownRegion(String(region ?? '').trim());
      if (unknown) return { matches: 0, ...unknown };
    }
    if (!hits.length && q && !reg && !ctry) {
      // A service brand is not an agency name (Viva is part of York Region Transit): look for it in route names.
      const inRoutes = await data.agenciesWithRouteName(q);
      if (inRoutes.length) return { matches: 0, note: MCP_ANSWER_NOTES.agencyInRouteNames(query, inRoutes.slice(0, 8).map(x => x.agency)), inRouteNames: inRoutes.slice(0, 8) };
    }
    // #1702 (MCP Breaker): a partial server (the hosted pilot) says how many more agencies the filter finds in Atlas that it
    // has no schedules for ("ON" listed the pilot's 5 Ontario agencies and said nothing of the other 30).
    const haveAll = new Set(all.map(a => a.slug));
    const others = hits.length ? groupAgencies((await data.publicAgencies()).filter(a => !haveAll.has(a.slug))).filter(matches).length : 0;
    const othersNote = others ? { notOnThisServer: await data.notOnThisServerNote([`The ${others} other ${others === 1 ? 'agency' : 'agencies'} this filter finds`]) } : {};
    // #2135: a name search also says which agencies it finds that are left out by their data terms ("Lafayette" listed only
    // Lafayette Transit System, not CityBus of Greater Lafayette).
    const held = q && hits.length ? (await data.heldNamed(q)).filter(a => (!reg || sameRegion(a.region, reg)) && (!ctry || data.sameCountry(countryForRegion(a.region), ctry))) : [];
    const heldMatching = heldNote(held, 'Also matching');
    // CIV-4443 (Ryan picked 1): a listed agency whose schedule has been over 90 days ended says so; Atlas gives no figures for it.
    const endedLong = hits.filter(h => endedLongIso(h.end)).slice(0, 40);
    const endedNote = endedLong.length ? { endedSchedules: `${endedLong.map(h => `${h.name} (ended ${h.end})`).join(', ')}: schedule ended over ${ENDED_SCHEDULE_HIDE_DAYS} days ago; Atlas no longer shows figures for ${endedLong.length === 1 ? 'it' : 'them'} until a new schedule is published.` } : {};
    // CIV-5280 (Atlas-Internal#1639): one whose schedule ended under 90 days ago still has figures, and says it has ended.
    const endedRecently = hits.filter(h => endedRecentlyIso(h.end)).slice(0, 40);
    const endedRecentlyNote = endedRecently.length ? { endedRecently: `${endedRecently.map(h => `${h.name} (ended ${h.end})`).join(', ')}: ${MCP_ANSWER_NOTES.scheduleEndedRecently(endedRecently.length)}` } : {};
    const onDemandNote = onDemand.length ? { onDemandOnly: onDemandRows, onDemandOnlyNote: MCP_ANSWER_NOTES.onDemandOnly } : {};
    const totals = !q && (reg || ctry) ? await networkTotals(reg, ctry) : null;
    const ROUTE_NAME_AGENCIES_SHOWN = 8;
    // #1656 (CIV-5383): a name search also says which other agencies have it in route names ("Express": TTC's 900s, MiWay's 101).
    const inRouteNames = q && hits.length && !reg && !ctry ? (await data.agenciesWithRouteName(q).catch(() => [])).filter(x => !hits.some(h => h.name === x.agency)) : [];
    const inRoutesNote = inRouteNames.length ? { alsoInRouteNames: inRouteNames.slice(0, ROUTE_NAME_AGENCIES_SHOWN), alsoInRouteNamesNote: MCP_ANSWER_NOTES.alsoInRouteNames(query, inRouteNames.length, ROUTE_NAME_AGENCIES_SHOWN) } : {};
    return { matches: hits.length + tieMore, ...(totals ? { totals } : {}), ...inRoutesNote, ...(tieMore ? { moreMatching: `${tieMore} more ${tieMore === 1 ? 'agency also matches' : 'agencies also match'} "${query}". Ask which is meant, or call again with more of the name.` } : {}), ...onDemandNote, ...othersNote, ...heldMatching, ...endedNote, ...endedRecentlyNote, agencies: await Promise.all(hits.slice(0, 40).map(async a => [a.name, a.region ?? '', a.end ?? '', timeZoneText(await data.timeZoneOf(a.slug))].join(' | '))), columns: 'name | region | schedule valid through | time zone (UTC offset now)', ...(hits.length ? { timeZoneNote: MCP_ANSWER_NOTES.agencyTimeZone } : {}), ...(parts && Object.keys(parts).length ? { parts, partsColumns: 'feed | schedule valid through' } : {}), ...(operator ? { operatorNote: MCP_ANSWER_NOTES.operatorRuns(operator.name, operator.members.map(a => a.name)) } : {}), ...(hits.length > 40 ? { note: MCP_ANSWER_NOTES.firstAgenciesShown } : {}) };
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
      const self = entries.find(x => x.members.some(m => m.slug === a.slug));
      if (!self) throw new Error(`${a.name} is not in the index.`);
      kind ??= self.kind;
      like = `${self.name}: ${self.weekdayRoutes} weekday routes, ${kindText(self)}`;
      selfSlug = self.slug;
      lo = Math.ceil(self.weekdayRoutes / 2); hi = self.weekdayRoutes * 2;
    }
    // CIV-4790: an agency whose own place is wanted (Guelph among Ontario's), peers or not.
    if (args.agency != null && selfSlug == null) {
      const a = await needAgency(args.agency);
      const self = entries.find(x => x.members.some(m => m.slug === a.slug));
      if (!self) throw new Error(`${a.name} is not in the index.`);
      selfSlug = self.slug;
    }
    const byShare = args.rank_by === 'share';
    const reg = String(args.region ?? '').trim().toLowerCase(), ctry = String(args.country ?? '').trim();
    const pool = entries.filter(a => (!reg || sameRegion(a.region, reg)) && (!ctry || data.sameCountry(a.country, ctry)) && a.weekdayRoutes >= lo && a.weekdayRoutes <= hi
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
    const baseText = (n: number, base: number) => MCP_ANSWER_NOTES.shareBase(n, base, dayType, periodWithHours(key));
    const shareOf = (n: number, base: number) => ({ percent: sharePercent(n, base), of: baseText(n, base) });
    const selfAt = selfSlug ? counted.findIndex(c => c.a.slug === selfSlug) : -1;
    const selfEntry = selfSlug ? entries.find(x => x.slug === selfSlug) : null;
    // A peer asked about (similar_to) already in the rows has its place there; the agency asked about by name always gets its own block.
    const askedAgency = selfAt >= 0 && (selfAt >= limit || args.agency != null)
      ? { agency: counted[selfAt].a.name, ...placeOf(metric(counted[selfAt])), ofAgencies: counted.length, routesMeeting: counted[selfAt].meeting.length, routesOnDay: counted[selfAt].routesOnDay, routesRunningInPeriod: counted[selfAt].running, share: shareOf(counted[selfAt].meeting.length, counted[selfAt].running), ...(selfAt < limit ? { inRows: true } : {}) }
      : selfAt < 0 && selfEntry ? { agency: selfEntry.name, inRanking: false, whyNot: MCP_ANSWER_NOTES.askedAgencyOutside(selfEntry.name, endedLongOut.includes(selfEntry.name) ? `its schedule ended over ${ENDED_SCHEDULE_HIDE_DAYS} days ago` : noFigureInPeriod.includes(selfEntry.name) ? 'none of its routes has a frequency figure in that part of the day (a route with only a few trips has none), so it is not ranked fewest' : 'it falls outside the country, region, kind or size asked for') } : null;
    const shown = await Promise.all(counted.slice(0, limit).map(async ({ a, routesOnDay, running, meeting }) => {
      const labels = new Map(await Promise.all(a.members.map(async m => [m.slug, await data.rankLabels(m.slug, dayType)] as const)));
      const end = a.members.map(m => ends.get(m.slug)).filter((x): x is string => !!x).sort()[0] ?? null;
      return { ...placeOf(byShare ? (running ? meeting.length / running : 0) : meeting.length), ofAgencies: counted.length, agency: a.name, region: a.region, ...(a.partOf ? { partOf: a.partOf } : {}), kind: kindText(a),
        // #2238 (CIV-4376): each agency's schedule says when it has ended or ends soon, as a one-agency answer does (Red Deer
        // Transit ranked with a schedule that ended the day before).
        ...(scheduleEndsSoon({ scheduleValidThrough: end }) as { scheduleValidThrough: string | null }), weekdayRoutes: a.weekdayRoutes, routesOnDay, routesMeeting: meeting.length, routesRunningInPeriod: running, share: shareOf(meeting.length, running), ...(meeting.length > RANK_ROUTES_SHOWN ? { routesListed: MCP_ANSWER_NOTES.rankRoutesListed(RANK_ROUTES_SHOWN, meeting.length) } : {}), routes: meeting.slice(0, RANK_ROUTES_SHOWN).map(r => { const l = labels.get(r.slug)![r.i]; return `${mapLabel(a.members.find(m => m.slug === r.slug)!, l[0], l[1])} (${headwayEvery(r.wait)})`; }) };
    }));
    // #1700: a region or country with agencies left out by their data terms says so (Yukon's only agency is left out,
    // so its ranking was empty with no reason).
    const leftOutNote = await leftOutIn('ranking', reg, ctry);
    return {
      day: dayType, period: periodWithHours(key), every: minutes,
      ...(like ? { peersOf: like } : {}), ...(kind ? { kind: KIND_FILTER_TEXT[kind] } : {}), ...(parts ? { listed: 'each feed of a larger agency on its own' } : {}), sizeRange: `${lo}–${hi === Infinity ? 'any' : hi} weekday routes`,
      agenciesCompared: counted.length, ...(byShare ? { rankedBy: 'share of the routes running in that part of the day that meet the bar (not the count of routes)' } : {}), ...(fewest ? { order: MCP_ANSWER_NOTES.rankFewest } : {}), ...(noFigureInPeriod.length ? { noFigureInPeriod, noFigureInPeriodNote: MCP_ANSWER_NOTES.rankNoFigureInPeriod } : {}), ...(asked > limit && counted.length > limit ? { shownLimit: MCP_ANSWER_NOTES.rankShownLimit(asked, RANK_AGENCIES_MAX, counted.length) } : {}), ranking: shown, shareNote: MCP_ANSWER_NOTES.shareHowToRead, ownFiguresNote: MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureAgencies), ...(askedAgency ? { askedAgency } : {}), ...(leftOutNote ? { leftOutAgencies: leftOutNote } : {}), ...(endedLongOut.length ? { leftOutEndedSchedules: `${endedLongOut.join(', ')}: schedule ended over ${ENDED_SCHEDULE_HIDE_DAYS} days ago; Atlas no longer shows figures for ${endedLongOut.length === 1 ? 'it' : 'them'}, so ${endedLongOut.length === 1 ? 'it is' : 'they are'} left out of this ranking.` } : {}), ...(await unknownRegion(String(args.region ?? '').trim()) ?? {}), source: SOURCE,
    };
  },
  route_frequency: async (args) => {
    const a = await needAgency(args.agency, args.route);
    // from_time "now" (#1627): the hour from the agency's current time, on today's day type.
    const { w, now } = await windowOrNow(a, args);
    const dayType = now && args.day == null ? now.day : data.parseDay(args.day);
    const list = await data.routeList(a, dayType);
    const found = data.findRoute(list, String(args.route ?? ''));
    if (!found) throw inputError(await data.routeNotFoundNote(a, String(args.route ?? ''), dayType, validThrough(a)));
    const also = data.otherExactMatches(list, String(args.route ?? ''), found);
    // CIV-5481 (#1698, accuracy first): a name that is exactly two routes' (GO's bus 18 and the LW train, both "Lakeshore
    // West") answers for neither: the first in the list was a guess. Every mode alike (CIV-2025); the short name typed
    // ("18", "LW") still picks its route.
    if (also.length) return { agency: a.name, route: args.route, matches: [found, ...also].map(o => ({ route: o.name, name: mapLabel(a, o.name, o.longName), mode: o.mode })), note: MCP_ANSWER_NOTES.routeNameTie(args.route), scheduleValidThrough: validThrough(a) };
    const r = await data.routeWithRows(a, dayType, found);
    const sameRoutes = await data.sameNameRoutes(a, dayType, r);
    const othersAlong = await data.otherAgenciesAlong(a, found.routeIds);
    const variants = data.letterVariants(list, found).filter(v => !also.includes(v) && !sameRoutes.some(s => s.route === v.name));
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
      startsAt: async (stopId: string, name: string, headsigns: { own: ReadonlySet<string>; other: ReadonlySet<string> }) => {
        const clean = (set: ReadonlySet<string>) => new Set([...set].map(h => trips.towardsOfDeparture(h, r.shortName, r.longName)));
        const own = clean(headsigns.own), other = clean(headsigns.other);
        const deps = ((await trips.rawDeparturesAtStop(a.slug, name, dayType, stopId, found.routeIds)) ?? []).flat();
        return deps.filter(d => { const h = trips.towardsOfDeparture(d.headsign, d.route ?? r.shortName, r.longName); return own.has(h) || !other.has(h); }).map(d => d.start);
      },
      combinedReading: trips.combinedReading,
    };
    // The exact first trip service gives below (not "during the 5 AM hour"), for the Overnight words (Atlas-Internal#1581).
    const directionSpans = allNight ? [] : directionSpansFor(r, cardContext, stopName, await trips.routeStartsByHeadsign(a.slug, found.routeIds, dayType).catch(() => null));
    const serviceFirst = allNight ? null : data.exactFirstMinutes(await routeServiceSpan(a.slug, found, dayType));
    return {
      // CIV-3508: name is the route as the map labels it ("Viva Blue", not the feed's "VIVA BLUE"); route stays the code other tools take.
      agency: a.name, route: r.name, name: mapLabel(a, r.name, r.longName), mode: r.mode, day: dayType, figure: `waitMinutes is ${FIGURE_LABELS.typical}`,
      periodsRead: oneWay
        ? 'The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don\'t call this the slower direction. stop_frequency gives one stop\'s departures, so the two can differ (#2025).'
        : 'The whole route, not one stop: its slower direction\'s main stretch plus its consistent branches. stop_frequency gives one stop\'s departures, so the two can differ (#2025).',
      // The summary holds these, made by the same functions from the same rows: a hosted call doesn't work them out again.
      periods: await Promise.all(PERIOD_KEYS.map(async p => {
        // Atlas-Internal#1581: Overnight's words name the timetable's first trip (service.first) where it starts before the rows' hours.
        const figure = p === 'overnight' && serviceFirst != null ? data.periodFigure(r, p, serviceFirst) : found.figures[p];
        // CIV-4734: the route card's own direction and branch lines beside the grade (cardLinesNote says which measure is which).
        const cardLines = cardLinesFor(r, p, cardContext, stopName);
        // CIV-4789: where branches share a stretch, its stops, its combined frequency and each branch's own, with no stop asked for.
        const branchShared = await branchSharedFor(r, p, branchSource, cardContext);
        // CIV-5287: a grade slower than every direction's first card line, with nothing else saying why, names the line it comes from.
        const slower = figure.meaning || figure.warning ? null : data.gradeSlowerThanCardLines(figure.waitMinutes, cardLines);
        return { ...data.periodForAnswer(figure), ...(slower ? { meaning: slower } : {}), ...(cardLines.length ? { cardLines } : {}), ...(branchShared.length ? { branchShared } : {}) };
      })),
      branchSharedNote: MCP_ANSWER_NOTES.branchShared,
      cardLinesNote: MCP_ANSWER_NOTES.cardLines,
      ...(directionSpans.length ? { directionSpans, directionSpansNote: MCP_ANSWER_NOTES.directionSpans } : {}),
      runsAllNight: allNight,
      // CIV-4985: breaks read from the rows now, not the release's prebuilt summary, so a fix to them ships with the MCP.
      // Atlas-Internal#1653 (CIV-5380): the line's first is never later than a direction's own first (GO Barrie, Saturday).
      service: allNight ? await data.allNightServiceOf(a, found) : data.withDirectionFirsts(await routeServiceSpan(a.slug, { ...found, span: found.span && { ...found.span, breaks: data.serviceSpan(r)?.breaks ?? [] } }, dayType), directionSpans),
      branches: await data.branchesOf(a, dayType, r),
      branchesNote: MCP_ANSWER_NOTES.branches,
      ...(args.stops === true ? { stops: await data.stopsInOrderOf(a, dayType, r), stopsNote: MCP_ANSWER_NOTES.stopsInOrder } : {}),
      ownFiguresNote: MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureRoutes),
      // #1561 (CIV-5087): where Live records the agency but not this route (TTC 29), say so; an agency Live doesn't cover gets no note.
      ...(!LIVE_ARCHIVE_SLUGS.includes(a.slug) || routeIsRecorded(a.slug, found.routeIds) ? {} : { liveNote: MCP_ANSWER_NOTES.scheduleNotRecorded(r.name) }),
      ...(now ? nowBlock(now, found.figures[now.period]?.shown === 'no service') : {}),
      ...(othersAlong.length ? { otherAgenciesAlong: othersAlong, otherAgenciesAlongNote: MCP_ANSWER_NOTES.otherAgenciesAlong(a.name) } : {}),
      ...(variants.length ? { variantRoutes: variants.map(v => ({ route: v.name, name: mapLabel(a, v.name, v.longName), mode: v.mode })), variantRoutesNote: MCP_ANSWER_NOTES.variantRoutes(r.name) } : {}),
      ...(() => { const same = sameRoutes; return same.length ? { sameNameRoutes: same, sameNameNote: MCP_ANSWER_NOTES.sameName(a.name) } : {}; })(),
      ...(w ? { window: w.label, hourly: data.hourlyFrequency(r, w.start, w.end, await data.endOfRows(a, dayType, r), await data.stopNameOfRows(a, dayType, r)), windowNote: windowNote(w), hourlyNote: data.HOURLY_NOTE } : {}),
      mapLink: mapLink({ route: found.routeIds[0] != null ? { agency: a.slug, routeId: found.routeIds[0] } : undefined, day: dayType }),
      scheduleValidThrough: validThrough(a), source: SOURCE,
    };
  },
  routes_at_frequency: async ({ agency: q, period: p, every: n, day: d }) => {
    const a = await needAgency(q);
    const { key, dayType, now } = await periodOrNow(a, p, d);
    const minutes = Number(n);
    const all = await data.routesMeeting(a, dayType, key, minutes);
    // #1952 (CIV-4390): a route counts only where its shown figure (route_frequency's) also meets the figure asked; one the
    // map's filter passes while its shown says Irregular or slower (TTC 87 Sunday evening, YRT 004 weekday PM peak) is
    // listed apart, never as meeting.
    const shownSlower = all.meeting.filter(m => !data.shownMeets(m.shown, minutes));
    const res = { ...all, meeting: all.meeting.filter(m => data.shownMeets(m.shown, minutes)) };
    const SOME_TRIPS_SHOWN = 10;
    // CIV-5271 (Atlas-Internal#1630): routes with some trips but no regular frequency are counted and named beside
    // routesRunningInPeriod (routes with a frequency figure, the share's base), so 0 never reads as no service at all.
    const someTrips = res.someTripsOnly.length ? { routesWithSomeTripsOnly: res.someTripsOnly.length, someTripsOnly: res.someTripsOnly.slice(0, SOME_TRIPS_SHOWN).map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), shown: m.shown })), someTripsNote: MCP_ANSWER_NOTES.someTripsOnly(res.someTripsOnly.length > SOME_TRIPS_SHOWN) } : {};
    return { agency: a.name, ...(now ? nowBlock(now, res.routesRunningInPeriod === 0 && !res.someTripsOnly.length) : {}), day: dayType, period: periodWithHours(key), every: minutes, figure: `waitMinutes is ${FIGURE_LABELS.typical}`, routesOnDay: res.routesOnDay, routesRunningInPeriod: res.routesRunningInPeriod, ...someTrips, meeting: res.meeting.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), mode: m.mode, shown: m.shown, waitMinutes: m.waitMinutes })), ...(shownSlower.length ? { shownSlowerThanAsked: shownSlower.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), shown: m.shown, waitMinutes: m.waitMinutes })), shownSlowerNote: MCP_ANSWER_NOTES.shownSlower(minutes) } : {}), ...(!res.meeting.length && !res.leftOut.length && !shownSlower.length && res.best.length ? { mostFrequentRunning: res.best.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), mode: m.mode, shown: m.shown, waitMinutes: m.waitMinutes })), noneMeetingNote: MCP_ANSWER_NOTES.noneMeeting(minutes) } : {}), ...(res.leftOut.length ? { leftOutByRule: res.leftOut.map(m => ({ route: m.route, name: mapLabel(a, m.route, m.longName), shown: m.shown, waitMinutes: m.waitMinutes })), leftOutNote: MCP_ANSWER_NOTES.leftOutByRule(minutes) } : {}), mapLink: mapLink({ agencies: [a.slug], day: dayType, period: key, every: minutes }), scheduleValidThrough: validThrough(a), source: SOURCE };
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
    const { key, dayType, now } = first ? await periodOrNow(first.members[0], p, d) : { key: needPeriod(p), dayType: data.parseDay(d), now: null };
    const minutes = Number(n);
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
    const shareOf = (n: number, base: number, day: DayType, k: PeriodKey) => ({ percent: sharePercent(n, base), of: MCP_ANSWER_NOTES.shareBase(n, base, day, periodWithHours(k)) });
    const rows = await Promise.all([...byEntry.values()].map(async ({ e }) => {
      const res = await data.entryRoutesMeeting(e, dayType, key, minutes);
      const ends = e.members.map(m => validThrough(m)).filter((x): x is string => !!x).sort();
      const other = vs ? await data.entryRoutesMeeting(e, vs.dayType, vs.key, minutes) : null;
      const place = placeAmong(e.members.map(m => m.slug));
      return { slugs: e.members.map(m => m.slug), agency: e.name, routesOnDay: res.routesOnDay, routesRunningInPeriod: res.routesRunningInPeriod, ...(res.someTripsOnly.length ? { routesWithSomeTripsOnly: res.someTripsOnly.length } : {}), routesMeeting: res.meeting.length, share: shareOf(res.meeting.length, res.routesRunningInPeriod, dayType, key), ...(place ? { place } : {}), ...(other ? { vs: { routesOnDay: other.routesOnDay, routesRunningInPeriod: other.routesRunningInPeriod, routesMeeting: other.meeting.length, share: shareOf(other.meeting.length, other.routesRunningInPeriod, vs!.dayType, vs!.key), change: other.meeting.length - res.meeting.length,
        // #1409 (CIV-4538): which routes stay, so an answer never infers it from the two counts (Brampton: only 502).
        ...vsRouteLists(res.meeting, other.meeting, r => routeName(e, r.route, r.longName)) } } : {}), scheduleValidThrough: ends[0] ?? null };
    }));
    const zones = now ? [...new Set(await Promise.all(rows.map(async r => (await data.timeZoneOf(r.slugs[0])) ?? now.timeZone)))] : [];
    return { ...(now ? { ...nowBlock(now), ...(zones.length > 1 ? { nowZones: `These agencies keep different time zones (${zones.join(', ')}); "now" is ${rows[0].agency}'s.` } : {}) } : {}), day: dayType, period: periodWithHours(key), every: minutes, ...(vs ? { vs: { day: vs.dayType, period: periodWithHours(vs.key) }, vsNote: MCP_ANSWER_NOTES.vs } : {}), agencies: rows.map(({ slugs: _slugs, ...row }) => row), shareNote: MCP_ANSWER_NOTES.shareHowToRead, ownFiguresNote: MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureAgencies), ...(sameNotes.length ? { sameAgencyNote: sameNotes.join(' ') } : {}), ...(leftOut.length ? { leftOutAgencies: leftOut.join(' ') } : {}), mapLink: mapLink({ agencies: rows.flatMap(r => r.slugs), day: dayType, period: key, every: minutes }), source: SOURCE };
  },
  // CIV-4446: scheduled service amounts (trips, trip-hours, km, span) per route and for the agency, from the timetable.
  service_amounts: async (args) => {
    const a = await needAgency(args.agency);
    const dayType = data.parseDay(args.day);
    const amounts = await trips.serviceAmounts(a.slug, dayType);
    if (!amounts) return { agency: a.name, day: dayType, serviceAmounts: null, note: MCP_ANSWER_NOTES.serviceAmountsNotBuilt(a.name), source: SOURCE };
    const all = await data.routeList(a, dayType);
    const asked = args.route != null ? data.findRoute(all, String(args.route)) : null;
    if (args.route != null && !asked) throw inputError(await data.routeNotFoundNote(a, String(args.route), dayType, validThrough(a)));
    const hours = (minutes: number) => Math.round(minutes / 6) / 10;
    const addUp = (xs: number[]) => xs.reduce((n, x) => n + x, 0);
    const rows: Array<{ route: string; name: string; mode: string; trips: number; tripHours: number; km?: number; tripsWithoutKm?: number; first: string | null; last: string | null; runsAllNight?: true; firstMin: number | null; lastMin: number | null; minutes: number }> = [];
    const notCounted: string[] = [];
    for (const r of asked ? [asked] : all) {
      const parts = r.routeIds.map(id => amounts.byRoute.get(id)).filter(x => x != null);
      if (!parts.length) { notCounted.push(mapLabel(a, r.name, r.longName)); continue; }
      // A route's trips across its route ids go through combinedService's totalDepartures (CIV-3616 guard).
      const sum = { trips: totalDepartures(parts.map(p => p.trips)), tripMinutes: addUp(parts.map(p => p.tripMinutes)), km: addUp(parts.map(p => p.km)), tripsWithoutKm: totalDepartures(parts.map(p => p.tripsWithoutKm)) };
      const span = await routeServiceSpan(a.slug, r, dayType);
      // #1658: a route that runs all night has no first or last trip, so the network's span is read from the other routes.
      const allNight = data.runsThroughNight(r.night);
      rows.push({ route: r.name, name: mapLabel(a, r.name, r.longName), mode: r.mode, trips: sum.trips, tripHours: hours(sum.tripMinutes), ...(amounts.kmMeasured ? { km: Math.round(sum.km), ...(sum.tripsWithoutKm ? { tripsWithoutKm: sum.tripsWithoutKm } : {}) } : {}), first: span?.first ?? null, last: span?.last ?? null, ...(allNight ? { runsAllNight: true as const } : {}),
        firstMin: allNight ? null : (span?.first != null ? data.serviceClockMinutes(span.first) : null) ?? r.bounds?.first ?? null, lastMin: allNight ? null : (span?.last != null ? data.serviceClockMinutes(span.last) : null) ?? r.bounds?.last ?? null, minutes: sum.tripMinutes });
    }
    const total = (list: typeof rows) => ({ routes: list.length, trips: totalDepartures(list.map(x => x.trips)), tripHours: hours(addUp(list.map(x => x.minutes))), ...(amounts.kmMeasured ? { km: addUp(list.map(x => x.km ?? 0)) } : {}) });
    const firsts = rows.map(x => x.firstMin).filter((x): x is number => x != null), lasts = rows.map(x => x.lastMin).filter((x): x is number => x != null);
    const modes = [...new Set(rows.map(x => x.mode))];
    const { from, size } = pageOf(args);
    return {
      agency: a.name, day: dayType, readOn: amounts.date,
      figures: `Scheduled service on that date: trips (each departure once), trip-hours (each trip from its first departure to its last arrival, a train counting as one vehicle)${amounts.kmMeasured ? ' and km along each trip\'s shape' : ''}.`,
      inServiceNote: MCP_ANSWER_NOTES.inService,
      ...(asked ? {} : {
        agencyTotal: { ...total(rows), span: firsts.length && lasts.length ? { first: data.serviceClock(Math.min(...firsts)), last: data.serviceClock(Math.max(...lasts)) } : null, ...(modes.length > 1 ? { byMode: modes.map(m => ({ mode: m, ...total(rows.filter(x => x.mode === m)) })) } : {}) },
        totalNote: MCP_ANSWER_NOTES.total,
        ...(rows.some(x => x.runsAllNight) ? { allNightRoutes: rows.filter(x => x.runsAllNight).map(x => x.route), allNightNote: MCP_ANSWER_NOTES.spanWithoutAllNight } : {}),
        ...(notCounted.length ? { routesNotCounted: notCounted, notCountedNote: MCP_ANSWER_NOTES.notCounted } : {}),
      }),
      routes: rows.slice(from, from + size).map(({ firstMin: _f, lastMin: _l, minutes: _m, ...x }) => x),
      ...(!amounts.kmMeasured ? { kmNote: MCP_ANSWER_NOTES.kmNotBuilt(a.name) } : rows.some(x => x.tripsWithoutKm) ? { kmNote: MCP_ANSWER_NOTES.km } : {}),
      ...(from + size < rows.length ? { more: `Call again with offset ${from + size} for the next ${(n => (n === 1 ? 'route' : `${n} routes`))(Math.min(size, rows.length - from - size))}.` } : {}),
      scheduleValidThrough: validThrough(a), source: SOURCE,
    };
  },
  buses_needed: async (args) => {
    const a = await needAgency(args.agency, args.route);
    // period "now" (#1627): the agency's current part of the day and day type; CIV-5234: a day (Weekday, Saturday, Sunday) is asked for, or today's.
    const { key, dayType, now } = await periodOrNow(a, args.period, args.day);
    // #2302 (CIV-4497): the figures are Studio's Fleet page's, named by that page, not as "buses" for every mode.
    const figuresName = `${PAGE_NAMES.studioVehicles} figures`;
    const nowInfo = now ? nowBlock(now) : {};
    const route = String(args.route ?? '').trim();
    const every = args.every != null ? parseStudioTarget(args.every) : null; // CIV-5334: to the second, typed 7.5 or 7:30
    if (args.every != null && every == null) return { agency: a.name, period: periodWithHours(key), day: dayType, ...nowInfo, scheduleValidThrough: validThrough(a), answer: MCP_ANSWER_NOTES.busesEveryOutOfRange(args.every) };
    const list = await data.routeList(a, 'Weekday');
    const mapTier = busesMapTier(every); // CIV-5234: the map tier a typed target would be drawn in
    // CIV-4790 (B6: an assistant's hand-added 91 was wrong): the agency's own total, worked out by the same function Studio's
    // Fleet page reads (agencyFleet), for the period and, when asked, the one target.
    const totalFor = async (): Promise<Record<string, unknown> | null> => {
      const all = await data.agencyBusesNeeded(a.slug, key, dayType);
      if (!all.cached || !all.groups.length) return null;
      const fleet = agencyFleet({ slug: a.slug, feed: all.feed, referenceDate: all.referenceDate, periods: { [key]: all.groups } }, key)!;
      const names = all.groups.flatMap(g => g.routes);
      const modes = names.flatMap(n => list.find(r => r.shortName === n || r.name === n)?.mode ?? []);
      const word = vehiclesWordForLabels(modes);
      const wanted = every != null ? [every] : [...STUDIO_TARGETS];
      const neededAtAll = (groups: StudioVehicleGroup[]) => Object.fromEntries(wanted.flatMap(t => { const n = groupsVehiclesAt(groups, t); return n == null ? [] : [[headwayEveryToSecond(t), n]]; }));
      // CIV-5386 (#1659): the same total split by mode, each group in one part, so the parts add up to the total.
      const labelIds = (label: string) => MODE_DEFINITIONS.find(m => modeLabel(m.id) === label)?.id;
      const parts = fleetPartsByMode(all.groups, g => g.routes.flatMap(n => labelIds(list.find(r => r.shortName === n || r.name === n)?.mode ?? '') ?? []));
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
      if (!total) return { agency: a.name, period: periodWithHours(key), day: dayType, ...nowInfo, scheduleValidThrough: validThrough(a), answer: (await data.agencyBusesNeeded(a.slug, key, dayType) as { noDayFigure?: true }).noDayFigure ? MCP_ANSWER_NOTES.busesNoDayFigure(dayType, figuresName) : `${MCP_SERVER_TITLE} has no ${figuresName} for ${a.name} in the ${PERIOD_LABELS[key].replace(/^(?![AP]M)\w/, c => c.toLowerCase())} yet. Don't estimate a number yourself.` };
      return { agency: a.name, ...nowInfo, day: dayType, ...mapTier, scheduleValidThrough: validThrough(a), agencyTotal: total, source: `${MCP_SERVER_TITLE}'s ${figuresName}, worked out from the agency's own schedule.` };
    }
    // The file names routes by short name ("blue" for Viva Blue, #1632): resolve the name as the other tools do, then fall back to it as typed.
    const named = data.findRoute(list, route);
    const tried = named ? await data.busesNeeded(a.slug, named.shortName, key, dayType) : null;
    const res = tried?.cached && tried.groups.length ? tried : await data.busesNeeded(a.slug, route, key, dayType);
    const period = periodWithHours(key);
    if (!res.cached) return { agency: a.name, route, period, ...nowInfo, scheduleValidThrough: validThrough(a), answer: `${MCP_SERVER_TITLE} has no ${figuresName} for ${a.name} yet. They are worked out once per agency ahead of time, not while you wait. Don't estimate a number yourself.` };
    if (res.noDayFigure) return { agency: a.name, route, period, day: dayType, ...nowInfo, scheduleValidThrough: validThrough(a), answer: MCP_ANSWER_NOTES.busesNoDayFigure(dayType, figuresName) };
    if (!res.groups.length) return { agency: a.name, route, period, ...nowInfo, scheduleValidThrough: validThrough(a), answer: `Route ${route} isn't in ${a.name}'s ${figuresName} for the ${PERIOD_LABELS[key].replace(/^(?![AP]M)\w/, c => c.toLowerCase())}: it may not run then, or its number is written differently.` };
    const targets = every != null ? [every] : [...STUDIO_TARGETS], missing = every != null && res.groups.some(g => groupVehiclesAt(g, every) == null);
    // #2302: the routes' own vehicle word (shared/modeVehicles.ts): TTC Line 1 counts trains, not buses. The field names
    // keep "Buses" for every mode (they are the tool's API); 'vehicles' says what they count.
    const groupModes = res.groups.flatMap(g => g.routes).flatMap(n => list.find(r => r.shortName === n || r.name === n)?.mode ?? []);
    const vehicles = vehiclesWordForLabels(groupModes.length ? groupModes : named ? [named.mode] : []);
    const neededAt = (g: StudioVehicleGroup, split: StudioBranchSplit) => Object.fromEntries(targets.flatMap(t => { const n = groupVehiclesAt(g, t, split); return n == null ? [] : [[headwayEveryToSecond(t), n]]; }));
    return {
      // #1688: the schedule's end date, as every schedule tool gives it (and the ends-within-a-week warning reads).
      agency: a.name, route, period, ...nowInfo, scheduleValidThrough: validThrough(a),
      ...(res.olderSchedule ? { note: MCP_ANSWER_NOTES.olderSchedule(res.feed) } : {}),
      day: MCP_ANSWER_NOTES.busesDay(dayType, res.referenceDate), ...mapTier, vehicles,
      groups: res.groups.map(g => ({
        routesSharingBuses: g.routes,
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
      targetsNote: MCP_ANSWER_NOTES.targets(vehicles),
      ...(missing ? { warning: MCP_ANSWER_NOTES.busesNoEveryFigure(every!) } : {}),
      // CIV-4418 round 1 (B6): an assistant added Kingston's routes one by one and called the sum Atlas's.
      howToRead: MCP_ANSWER_NOTES.busesHowToRead(vehicles),
      source: `${MCP_SERVER_TITLE}'s ${figuresName}, worked out from the agency's own schedule.`,
    };
  },
  routes_near: async ({ agency: q, place, metres, when }) => {
    const a = await needAgency(q);
    const res = await data.routesNear(a, String(place ?? ''), metres != null ? Number(metres) : NEARBY_SEARCH_METERS);
    if (!res.matchedStops.length) {
      // CIV-5278 (Atlas-Internal#1637): the closest stop names, so "Downtown Brampton Terminal" offers "Downtown Terminal".
      const closest = await data.closestStopNames(a, String(place));
      return { agency: a.name, place, routes: [], ...(closest.length ? { closest } : {}), note: closest.length ? MCP_ANSWER_NOTES.noPlaceMatchClosest : MCP_ANSWER_NOTES.noPlaceMatch, scheduleValidThrough: validThrough(a) };
    }
    const ownFiguresNote = MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureNear);
    if (!isNow(when)) return { agency: a.name, place, ...res, ownFiguresNote, scheduleValidThrough: validThrough(a), source: SOURCE };
    // when "now" (#1627): each route's service in the current part of the day, on today's day type.
    const now = await nowAt(a);
    const today = new Map((await data.routeList(a, now.day)).map(r => [r.name, r.figures[now.period]?.shown ?? 'no service']));
    const routes = res.routes.map(r => ({ ...r, now: today.get(r.route) ?? 'no service' }));
    return { agency: a.name, place, ...nowBlock(now, routes.every(r => r.now === 'no service')), ...res, routes, ownFiguresNote, scheduleValidThrough: validThrough(a), source: SOURCE };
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
    const { routeIdsRead, stopIdsRead, ...shown } = res;
    const departures = await trips.departuresAtStop(a.slug, res.matched, dayType, stopId, routeIdsRead, stopIdsRead).catch(() => null);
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
    if (oneRoute && departures && 'servedWithoutDepartures' in shown) {
      const { servedWithoutDepartures: _without, servedWithoutDeparturesNote: _note, ...rest } = shown;
      return { agency: a.name, day: dayType, ...rest, noCardRowNote: MCP_ANSWER_NOTES.noCardRowHere(String(route).trim()), [trips.stopReadingKey(oneRoute)]: reading, ...noRowFields, mapLink: mapLink({ agencies: [a.slug], day: dayType }), scheduleValidThrough: validThrough(a), source: SOURCE };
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
    return { agency: a.name, day: dayType, ...kept, ...served, ...nameNote, [trips.stopReadingKey(oneRoute)]: reading, ...noRowFields, mapLink: mapLink({ agencies: [a.slug], day: dayType }), scheduleValidThrough: validThrough(a), source: SOURCE };
  },
  route_history: async ({ agency: q, route, day: d, from_date, to_date }) => {
    const a = await needPublicAgency(q);
    const dayType = data.parseDay(d);
    const h = await data.routeHistory(a, String(route ?? ''), dayType, { from_date, to_date });
    // CIV-4791: said plainly, with where today's figures are (OC Transpo, Calgary: no History at all).
    if (!h) return { agency: a.name, history: null, note: MCP_ANSWER_NOTES.noHistoryAgency(a.name), useInstead: { tool: 'route_frequency', agency: a.name, route: String(route ?? '') } };
    if ('routes' in h) {
      // Atlas-Internal#1650 (CIV-5377): a route the latest schedule comparison names (TTC 508, removed) is said to be there,
      // so route_history and schedule_changes never seem to disagree on whether it ran.
      const file = await data.scheduleComparison(a.slug).catch(() => null);
      const inComparison = file ? data.comparisonRoutes(file, String(route)).find((m): m is typeof m & { kind: 'added' | 'removed' } => m.kind === 'removed' || m.kind === 'added') : undefined;
      const ymd = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
      return { agency: a.name, history: null, note: MCP_ANSWER_NOTES.noHistoryRoute(h.routes, route) + (file && inComparison ? MCP_ANSWER_NOTES.historyRouteInComparison(inComparison.route, inComparison.kind, ymd(file.before.date), ymd(file.after.date)) : '') };
    }
    // CIV-4539 (HD2): today's first and last trips, read as route_frequency reads them, so the answer can end on them.
    const found = data.findRoute(await data.routeList(a, dayType), String(route ?? ''));
    const today = found && !data.runsThroughNight(found.night) ? await routeServiceSpan(a.slug, found, dayType) : null;
    return { agency: a.name, day: dayType, figure: `${gradeFigure('Each figure is', 'route_frequency')}${'olderReading' in h && h.olderReading ? ' Except the schedules olderReading names, which were read the older way.' : ''} The map's frequency filter can keep a route at a slower tier than its figure; today's row says so where it does, as route_frequency's filter.keptAt.`, ...h, ...('comparison' in h ? { comparisonNote: MCP_ANSWER_NOTES.historyTwoDates, historyRange: MCP_ANSWER_NOTES.historyRange } : historyShowsRange(h) ? { historyRange: MCP_ANSWER_NOTES.historyRange } : {}), ...(today ? { todaysService: today, todaysServiceNote: MCP_ANSWER_NOTES.historyToday } : {}), scheduleValidThrough: validThrough(a), note: MCP_ANSWER_NOTES.routeHistory, source: "Atlas's History data." };
  },
  // CIV-4787: each route's figure, first and last trip, and pass or fail against "every N" over a span, from routes_at_frequency's own reading.
  route_standards: async (args) => {
    const a = await needAgency(args.agency);
    const dayType = data.parseDay(args.day);
    const minutes = Number(args.every);
    if (!(minutes > 0)) throw inputError(MCP_ANSWER_NOTES.routeStandardsNeedSpan);
    const asked = (Array.isArray(args.periods) ? args.periods : args.periods != null ? [args.periods] : []).map(p => needPeriod(p));
    const clockWindow = args.from_time != null || args.to_time != null;
    if (!asked.length === !clockWindow) throw inputError(MCP_ANSWER_NOTES.routeStandardsNeedSpan);
    const midnight = (t: unknown) => (/^\s*midnight\s*$/i.test(String(t ?? '')) ? '24:00' : t);
    const w = clockWindow ? window({ from_time: midnight(args.from_time), to_time: midnight(args.to_time) }) : null;
    const split = w ? data.periodsForSpan(w) : null;
    const periods = split ? split.tested : PERIOD_KEYS.filter(k => asked.includes(k));
    if (!periods.length) throw inputError(MCP_ANSWER_NOTES.routeStandardsNeedSpan);
    // CIV-5419: the covered hours of a part of the day the span only partly covers, each direction at its measuring stop.
    const res = await data.routeStandards(a, dayType, periods, minutes, w, r => routeServiceSpan(a.slug, r, dayType), r => trips.routeTripStarts(a.slug, r.routeIds, dayType), { periods: split?.edge ?? [], readingsOf: r => partialPeriodReadings(a, dayType, r) });
    const names = (list: readonly { route: string }[]) => list.map(r => r.route);
    const pass = res.rows.filter(r => r.result === 'pass'), fail = res.rows.filter(r => r.result === 'fail');
    const spanText = `${clockTime(res.open)} to ${clockTime(res.close)}`;
    // #1511: the answer is totals and notes first, the failing routes a page at a time, passing routes by name.
    const { from, size } = pageOf(args);
    const page = fail.slice(from, from + size);
    const shown = fail.length ? `${Math.min(from + 1, fail.length)}–${Math.min(from + size, fail.length)} of ${fail.length}` : 'none';
    return {
      agency: a.name, day: dayType, every: minutes, span: spanText, periodsTested: periods.map(periodWithHours),
      ...(split?.edge.length ? { periodsPartlyInSpan: split.edge.map(periodWithHours) } : {}),
      figure: `waitMinutes is ${FIGURE_LABELS.typical}`,
      tested: res.rows.length, pass: pass.length, fail: fail.length, routesOnDay: res.routesOnDay, notRunningInSpan: res.notRunning.length,
      // CIV-4902 (round 5 AG6): each tested part of the day's missing routes, counted here, so "6 of 8 miss the evening" is read, not
      // counted from the failing rows (HSR: the answer said 6 and left out the 52). Span-edge misses (first and last trips) aren't a part of the day's.
      missesByPartOfDay: Object.fromEntries(periods.map(k => { const label = PERIOD_LABELS[k]; const miss = fail.filter(r => r.periods.some(t => t.period === label && !t.meets)).map(r => r.route); return [label, { count: miss.length, routes: miss }]; })),
      chosenNote: MCP_ANSWER_NOTES.routeStandardsChosen, ownCountNote: MCP_ANSWER_NOTES.ownCountRows,
      totalsNote: MCP_ANSWER_NOTES.routeStandardsTotals(res.rows.length, pass.length, fail.length, res.notRunning.length, res.routesOnDay),
      periodsNote: MCP_ANSWER_NOTES.routeStandardsPeriods(minutes, periods.map(periodWithHours).join(', '), w ? `the clock span ${w.label}` : 'the span of the periods asked for', res.edgesRead),
      ...(res.edgesUnread ? { edgeWaitsNote: MCP_ANSWER_NOTES.routeStandardsEdgeWaitsUnchecked(res.edgesUnread) } : {}),
      ...(res.partialUnread.length /* CIV-5419: never a silent skip */ ? { partlyCoveredNotGraded: res.partialUnread, partlyCoveredNotGradedNote: MCP_ANSWER_NOTES.routeStandardsPartUnread(res.partialUnread.length) } : {}),
      ...(split?.edge.length ? { partlyCoveredPeriodsNote: MCP_ANSWER_NOTES.routeStandardsPartPeriods(split.edge.map(periodWithHours)) } : {}),
      ...(split?.wholeOverlap ? { wholeOverlapNote: MCP_ANSWER_NOTES.routeStandardsWhole } : {}),
      edgeNote: split ? (split.edge.length ? MCP_ANSWER_NOTES.routeStandardsSpanEdge(split.edge.map(periodWithHours).join(', ')) : MCP_ANSWER_NOTES.routeStandardsPeriodsOnly) : MCP_ANSWER_NOTES.routeStandardsPeriodsOnly,
      afterMidnightNote: MCP_ANSWER_NOTES.afterMidnight,
      ...(res.someTripsOnly.length ? { someTripsOnlyNote: MCP_ANSWER_NOTES.routeStandardsSomeTripsOnly(res.someTripsOnly.length) } : {}),
      compactNote: MCP_ANSWER_NOTES.routeStandardsCompact(shown, fail.length, pass.length),
      failingRoutes: page.map(data.failingStandardRow), shown,
      ...(from + size < fail.length ? { more: MCP_ANSWER_NOTES.routeStandardsMore(from + size, Math.min(size, fail.length - from - size)) } : {}),
      passing: names(pass),
      failing: names(fail), startsAfterSpanOpens: names(res.rows.filter(r => 'startsAfterSpanOpens' in r)), endsBeforeSpanCloses: names(res.rows.filter(r => 'endsBeforeSpanCloses' in r)),
      ...(res.notRunning.length ? { notRunningRoutes: res.notRunning } : {}),
      ...(res.someTripsOnly.length ? { someTripsOnlyRoutes: res.someTripsOnly } : {}),
      mapLink: mapLink({ agencies: [a.slug], day: dayType, ...(periods.length === 1 ? { period: periods[0] } : {}), every: minutes }),
      scheduleValidThrough: validThrough(a), source: SOURCE,
    };
  },
  routes_by_hours: async (args) => {
    const a = await needAgency(args.agency);
    const dayType = data.parseDay(args.day);
    const endsBefore = args.ends_before != null ? data.serviceNightClock(data.parseClock(args.ends_before)) : null;
    const startsAfter = args.starts_after != null ? data.parseClock(args.starts_after) : null;
    if (endsBefore == null && startsAfter == null) throw inputError('Give ends_before or starts_after as a clock time, such as "22:00".');
    const routes = await data.routesByHours(a, dayType, endsBefore, startsAfter, r => routeServiceSpan(a.slug, r, dayType));
    return { agency: a.name, day: dayType, ...(endsBefore != null ? { endsBefore: data.serviceClock(endsBefore) } : {}), ...(startsAfter != null ? { startsAfter: clockTime(startsAfter) } : {}), routesOnDay: (await data.routeList(a, dayType)).length, count: routes.length, routes, note: MCP_ANSWER_NOTES.afterMidnight, scheduleValidThrough: validThrough(a), source: SOURCE };
  },
};
