/**
 * list_agencies' steps (CIV-5616): which agencies match, what it answers when nothing matched, and the notes beside a list.
 * Split out of tools.ts, which keeps the handler.
 */
import * as data from './atlasData';
import { ENDED_SCHEDULE_HIDE_DAYS } from '../shared/rules/limits';
import { onDemandOnlyAgencies } from './onDemandTools';
import { agencyGroupName, groupAgencies, groupHome, type AgencyGroup } from '../shared/agencyGroups';
import { cutList, endedLongIso, endedRecentlyIso, validThrough } from './toolHelpers';
import { agencyTodayIso } from './nowClock';
import { inRegionAndCountry } from './places';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { leftOutIn, unknownCountry, unknownRegion, networkTotals } from './regionTotals';
import { redistributionExclusion } from '../shared/rules/redistribution';
import { inputError } from '../shared/mcpInputError';
import { productLists, type Products } from './agencyLists';

/** #2135, CIV-5440: agencies a list found but leaves out by their data terms, each with its reason; one wording for the name and the near search. */
export const heldNote = (held: ReadonlyArray<{ slug: string; name: string }>, lead: string): { leftOutAgencies?: string } => { const cut = cutList(held, 8); return cut.shown ? { leftOutAgencies: `${lead}, but left out by their data terms, though the Atlas map shows them: ${cut.rows.map(a => `${a.name} (${redistributionExclusion(a.slug)?.reason ?? ''})`).join('; ')}.` } : {}; };

/** What the distance beside an agency near a place is measured to. */
export const distanceColumn = (centredOn: string) => `distance from ${centredOn} to each agency's nearest stop or route end (its area centre where Atlas has no stops for it)`;

/** CIV-5488: History's or Live's list near a place, so neither filter is dropped for the other. */
export async function productListsNear(near: string, km: number, products: Products) {
  const res = await agenciesNearOrThrow(near, km);
  const at = new Map(res.agencies.flatMap((x, order) => x.members.map(m => [m.slug, { km: x.km, order }] as const)));
  return {
    near: res.centredOn, within: `${res.km} km`, ...(res.note ? { nearNote: res.note } : {}),
    ...(await productLists(await data.availableAgencies(), g => g.members.some(m => at.has(m.slug)), products, { at, column: distanceColumn(res.centredOn) })),
    ...heldNote(res.held, 'Also nearby'),
  };
}

export async function agenciesNearOrThrow(near: string, km: number) {
  const res = await data.agenciesNear(near, km);
  if (!res) throw inputError(`No agency or city matching "${near}".${MCP_ANSWER_NOTES.closestNames((await data.closestAgencies(String(near))).map(x => x.name))}`);
  return res;
}

/** How many agencies with a name in their route names are listed beside the agencies found. */
const ROUTE_NAME_AGENCIES_SHOWN = 8;

type ListedAgency = Awaited<ReturnType<typeof data.availableAgencies>>[number];
type ListedGroup = AgencyGroup<ListedAgency>;

/** Which agencies a name, region or country finds (CIV-5616): by words, by operator, or by the route tools' own matcher, with what the later steps read. */
export async function matchAgencies(c: { q: string; query: unknown; all: ListedAgency[]; entries: ListedGroup[]; groupInPlace: (g: ListedGroup) => boolean }) {
  const { q, query, all, entries, groupInPlace } = c;
  // #1681: an operator's name (Metrolinx) lists the agencies it runs, which Atlas lists under their own names.
  const operator = q ? data.operatorNamed(q, all) : null;
  // An agency's short name (HSR, #1705), former names (#2049), full name (CIV-6268) and aliases find it too.
  const namesOf = q ? await data.otherNames() : new Map<string, string[]>();
  // A name or place matches where a word starts ("GO Transit" is not inside "Chicago Transit", #1682).
  const namedBy = (g: ListedGroup, t: string) => (g.parent && [g.parent.slug, g.parent.name].some(x => data.hasWordsAt(x, t))) || g.members.some(a => [a.slug, a.name, ...(namesOf.get(a.slug) ?? []), ...(a.cities ?? [])].some(x => data.hasWordsAt(data.withoutAccents(x), data.withoutAccents(t))));
  const matches = (g: ListedGroup) => {
    return (!q || namedBy(g, q) || !!operator?.members.some(a => g.members.includes(a))) && groupInPlace(g);
  };
  const byWords = entries.filter(matches);
  // #2297 (CIV-4515), CIV-4523: a name the route tools resolve ("NJ Transit Bus" is NJ Transit) finds it here too, through
  // findAgency's own matcher; where that matcher would ask which agency is meant, each of them is listed.
  // A mode typed beyond the agency's names ("County Transit Rail") keeps only agencies that may run it, by their ranking rows.
  const rankRows = !byWords.length && q ? new Map(((await data.rankAgencies().catch(() => null)) ?? []).map(x => [x.slug, x])) : null;
  const tie = !byWords.length && q ? await data.agenciesMatching(String(query), all, slug => { const r = rankRows?.get(slug); return r ? data.modesMaybeRun(r) : null; }) : { agencies: [] };
  const hitGroups = tie.agencies.length ? entries.filter(g => g.members.some(m => tie.agencies.includes(m)) && groupInPlace(g)) : q ? closestNamedFirst(byWords, q, namesOf) : byWords;
  return { operator, namedBy, matches, rankRows, tie, hitGroups };
}

/** What list_agencies has worked out by the time it knows nothing matched. */
interface NoHitContext {
  q: string; reg: string; ctry: string; query: unknown; region: unknown;
  all: ListedAgency[];
  entries: ListedGroup[];
  tie: Awaited<ReturnType<typeof data.agenciesMatching>>;
  rankRows: Map<string, NonNullable<Awaited<ReturnType<typeof data.rankAgencies>>>[number]> | null;
  onDemand: Awaited<ReturnType<typeof onDemandOnlyAgencies>>;
  onDemandRows: string[];
  matches: (g: ListedGroup) => boolean;
  namedBy: (g: ListedGroup, t: string) => boolean;
  earliest: (xs: Array<string | null>) => string | null;
}

/** What list_agencies answers when nothing it lists matches (CIV-5616): the first note that explains why, or null for an empty list. */
export async function noHitAnswer(c: NoHitContext) {
  const { q, reg, ctry, query, region, all, entries, tie, rankRows, onDemand, onDemandRows, matches, namedBy, earliest } = c;
  if (ctry) {
    const unknown = await unknownCountry(ctry);
    if (unknown) return { matches: 0, ...unknown };
  }
  if (onDemand.length) return { matches: onDemand.length, agencies: onDemandRows, columns: 'name | region | on-demand only (no fixed-route schedule)', note: MCP_ANSWER_NOTES.onDemandOnly };
  if (tie.otherMode) {
    const near = tie.otherMode, kind = rankRows?.get(near.slug)?.kind;
    return { matches: 0, note: MCP_ANSWER_NOTES.noAgencyOfMode(query, near.name, kind) };
  }
  if (q) {
    const excluded = await data.excludedAgencyNote(q, false, x => inRegionAndCountry(x.region, reg, ctry));
    // CIV-7460: a left-out agency's name can be other agencies' line too (MAX Transit in Birmingham, and Calgary's MAX lines).
    const inRoutes = excluded && !reg && !ctry ? await data.agenciesWithRouteName(q) : [], shown = cutList(inRoutes, ROUTE_NAME_AGENCIES_SHOWN);
    if (excluded) return { matches: 0, note: excluded, ...(inRoutes.length ? { alsoInRouteNames: shown.rows, alsoInRouteNamesNote: MCP_ANSWER_NOTES.alsoInRouteNames(query, inRoutes.length, ROUTE_NAME_AGENCIES_SHOWN) } : {}) };
  }
  {
    // #1687: agencies Atlas has that this server carries no schedules for (the hosted pilot): say so instead of nothing.
    const haveSlugs = new Set(all.map(a => a.slug));
    const elsewhere = groupAgencies((await data.publicAgencies()).filter(a => !haveSlugs.has(a.slug))).filter(matches);
    if (elsewhere.length) { const elsewhereCut = cutList(elsewhere, 5); return { matches: 0, note: await data.notOnThisServerNote(elsewhereCut.rows.map(g => agencyGroupName(g, a => a.name)), elsewhereCut.leftOut) }; }
  }
  if (!q && (reg || ctry)) {
    const leftOut = await leftOutIn('list', reg, ctry);
    if (leftOut) return { matches: 0, leftOutAgencies: leftOut };
  }
  if (reg) {
    const unknown = await unknownRegion(String(region ?? '').trim());
    if (unknown) return { matches: 0, ...unknown };
  }
  if (q && !reg && !ctry) {
    // Atlas-Internal#1806: an agency named with one of its routes ("RFTA BRT") found nothing. Where the leading words name
    // exactly one agency and the rest is one of its route names, that agency is the match, with the route named.
    const words = q.split(/\s+/), typed = String(query).trim().split(/\s+/);
    for (let k = words.length - 1; k >= 1; k--) {
      const head = words.slice(0, k).join(' '), rest = words.slice(k).join(' ');
      const named = entries.filter(g => namedBy(g, head));
      if (named.length !== 1) continue;
      const own = (await data.agenciesWithRouteName(rest)).find(x => named[0].members.some(m => m.name === x.agency));
      if (!own) continue;
      const g = named[0], home = groupHome(g);
      return { matches: 1, agencies: [`${agencyGroupName(g, a => a.name)} | ${home.region ?? ''} | ${earliest(g.members.map(m => validThrough(m))) ?? ''}`], columns: 'name | region | schedule valid through', routesNamed: own.routes, ...(own.routesMore ? { routesNamedMore: own.routesMore } : {}), routesNamedNote: MCP_ANSWER_NOTES.agencyWithRouteWords(typed.slice(0, k).join(' '), typed.slice(k).join(' '), own.routes) };
    }
    // A service brand is not an agency name (Viva is part of York Region Transit): look for it in route names.
    const inRoutes = await data.agenciesWithRouteName(q);
    if (inRoutes.length) { const inRouteCut = cutList(inRoutes, 8); return { matches: 0, note: MCP_ANSWER_NOTES.agencyInRouteNames(query, inRouteCut.rows.map(x => x.agency)), inRouteNames: inRouteCut.rows, ...(inRouteCut.truncated ? { inRouteNamesMore: MCP_ANSWER_NOTES.agenciesInRouteNamesMore(inRouteCut.leftOut) } : {}) }; }
  }
  return null;
}

/** The notes on listed agencies whose schedule has ended, for a name search and a near search alike (Atlas-Internal#1639). */
export function endedNotes(hits: ReadonlyArray<{ name: string; slug: string; end: string | null; timezone?: string | null }>): { endedNote: { endedSchedules?: string }; endedRecentlyNote: { endedRecently?: string } } {
  // CIV-4443 (Ryan picked 1): a listed agency whose schedule has been over 90 days ended says so; Atlas gives no figures for it.
  const endedLong = cutList(hits.filter(h => endedLongIso(h.end, agencyTodayIso(h.slug, h.timezone))), 40).rows;
  const endedNote = endedLong.length ? { endedSchedules: `${endedLong.map(h => `${h.name} (ended ${h.end})`).join(', ')}: schedule ended over ${ENDED_SCHEDULE_HIDE_DAYS} days ago; Atlas no longer shows figures for ${endedLong.length === 1 ? 'it' : 'them'} until a new schedule is published.` } : {};
  // CIV-5280 (Atlas-Internal#1639): one whose schedule ended under 90 days ago still has figures, and says it has ended.
  const endedRecently = cutList(hits.filter(h => endedRecentlyIso(h.end, agencyTodayIso(h.slug, h.timezone))), 40).rows;
  const endedRecentlyNote = endedRecently.length ? { endedRecently: `${endedRecently.map(h => `${h.name} (ended ${h.end})`).join(', ')}: ${MCP_ANSWER_NOTES.scheduleEndedRecently(endedRecently.length)}` } : {};
  return { endedNote, endedRecentlyNote };
}

/** The notes list_agencies adds beside the agencies it lists (CIV-5616): other servers, held, ended, on-demand, totals and route names. */
export async function listNotes(c: { q: string; reg: string; ctry: string; query: unknown; all: ListedAgency[]; hits: Array<{ name: string; slug: string; end: string | null; timezone?: string | null }>; matches: (g: ListedGroup) => boolean; onDemand: unknown[]; onDemandRows: string[] }) {
  const { q, reg, ctry, query, all, hits, matches, onDemand, onDemandRows } = c;
  // #1702 (MCP Breaker): a partial server (the hosted pilot) says how many more agencies the filter finds in Atlas that it
  // has no schedules for ("ON" listed the pilot's 5 Ontario agencies and said nothing of the other 30).
  const haveAll = new Set(all.map(a => a.slug));
  const others = hits.length ? groupAgencies((await data.publicAgencies()).filter(a => !haveAll.has(a.slug))).filter(matches).length : 0;
  const othersNote = others ? { notOnThisServer: await data.notOnThisServerNote([`The ${others} other ${others === 1 ? 'agency' : 'agencies'} this filter finds`]) } : {};
  // #2135: a name search also says which agencies it finds that are left out by their data terms ("Lafayette" listed only
  // Lafayette Transit System, not CityBus of Greater Lafayette).
  const held = q && hits.length ? (await data.heldNamed(q)).filter(a => inRegionAndCountry(a.region, reg, ctry)) : [];
  const heldMatching = heldNote(held, 'Also matching');
  const { endedNote, endedRecentlyNote } = endedNotes(hits);
  const onDemandNote = onDemand.length ? { onDemandOnly: onDemandRows, onDemandOnlyNote: MCP_ANSWER_NOTES.onDemandOnly } : {};
  const totals = !q && (reg || ctry) ? await networkTotals(reg, ctry) : null;
  // #1656 (CIV-5383): a name search also says which other agencies have it in route names ("Express": TTC's 900s, MiWay's 101).
  const inRouteNames = q && hits.length && !reg && !ctry ? (await data.agenciesWithRouteName(q).catch(() => [])).filter(x => !hits.some(h => h.name === x.agency)) : [];
  const inRouteNamesCut = inRouteNames.length ? cutList(inRouteNames, ROUTE_NAME_AGENCIES_SHOWN) : null;
  const inRoutesNote = inRouteNamesCut ? { alsoInRouteNames: inRouteNamesCut.rows, alsoInRouteNamesNote: MCP_ANSWER_NOTES.alsoInRouteNames(query, inRouteNames.length, ROUTE_NAME_AGENCIES_SHOWN) } : {};
  return { othersNote, heldMatching, endedNote, endedRecentlyNote, onDemandNote, totals, inRoutesNote };
}

/**
 * CIV-5279: a name search's rows, closest first, so the agency meant isn't far down a list of others that serve the place
 * ("Richmond" had Richmond, Virginia's agency 16th of 18): one named exactly so, then one with the words in its own name, then one
 * whose main place it is, then the rest; among equals, a parent of more feeds first (New York for "MTA").
 */
function closestNamedFirst(groups: readonly ListedGroup[], q: string, namesOf: ReadonlyMap<string, string[]>): ListedGroup[] {
  const query = data.withoutAccents(q);
  const place = (g: ListedGroup) => {
    const own = [...(g.parent ? [g.parent.slug, g.parent.name] : []), ...g.members.flatMap(a => [a.slug, a.name, ...(namesOf.get(a.slug) ?? [])])].map(data.withoutAccents);
    if (own.some(n => n.toLowerCase() === query)) return 0;
    if (own.some(n => data.hasWordsAt(n, query))) return 1;
    return g.members.some(a => data.hasWordsAt(data.withoutAccents(a.cities?.[0] ?? ''), query)) ? 2 : 3;
  };
  return groups.map(g => ({ g, place: place(g) })).sort((x, y) => x.place - y.place || y.g.members.length - x.g.members.length).map(x => x.g);
}
