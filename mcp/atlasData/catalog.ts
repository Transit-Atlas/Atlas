import { routeDirectionOverrides, type RouteDirectionOverrides } from '../../shared/routeCardDirectionGroups';
import { escapeRegExp } from '../../shared/escapeRegExp';
import { groupAgencies } from '../../shared/agencyGroups';
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { closestByName, hasAllNameWords, hasSameInitials, isAbbreviation, modesLeftOver, nameWords } from '../../shared/agencyNameMatch';
import type { McpAgency } from '../../shared/mcpStore';
import { andOthers, joinList } from '../../shared/overflowText';
import { PARENT_AGENCIES } from '../../shared/parentAgencyList';
import { mayRedistribute, redistributionExclusion } from '../../shared/rules/redistribution';
import { agencyCredit } from '../../shared/agencyCredits';
import { modesByAgency } from './agencyModes';
import { store } from './state';
import { McpInputError, inputError } from '../../shared/mcpInputError';
import { cutList } from '../listCut.js';
/** CIV-4328 (#2220): a decline the model passed on without the map pointer. Said as an instruction, in both declines. */
export const MAP_STILL_SHOWS = 'The Atlas map still shows it: tell the person so and point them to the map.';

type CatalogAgency = McpAgency;

/**
 * #1675: the catalog with each feed's parent agency, so every tool groups "MTA New York" the same way. The split
 * release's slim catalog has no parentAgency; its meta file names the parent, which is mapped back to its slug here.
 */
async function wholeCatalogWithParents(): Promise<CatalogAgency[]> {
  const meta = await store.meta();
  return (await store.catalog()).map(a => {
    // The agency's own time zone rides along from its meta, so end-date wording can read its local date.
    const zoned = a.timezone ?? meta.get(a.slug)?.timezone;
    const based = zoned ? { ...a, timezone: zoned } : a;
    if (based.parentAgency) return based;
    const name = meta.get(based.slug)?.parentAgency;
    const parent = name ? PARENT_AGENCIES.find(p => p.name === name || p.slug === name) : undefined;
    return parent ? { ...based, parentAgency: parent.slug } : based;
  });
}

/**
 * #2070: every agency the public site shows, those left out by their data terms included. Only for saying how many
 * agencies Atlas covers (counted with agencyCount, as the Agencies page counts them); never answered for.
 */
export const coveredAgencies = (): Promise<CatalogAgency[]> => wholeCatalogWithParents();

/** #1693: an agency whose terms bar serving its data to other tools is never answered for (shared/rules/redistribution.ts). */
async function catalogWithParents(): Promise<CatalogAgency[]> {
  return (await wholeCatalogWithParents()).filter(a => mayRedistribute(a.slug));
}

/** The public catalog, less the agencies left out by their data terms. */
export const publicAgencies = (): Promise<CatalogAgency[]> => catalogWithParents();

/** The public agencies Atlas can answer for here. */
export async function availableAgencies(): Promise<CatalogAgency[]> {
  const have = await store.available();
  return (await catalogWithParents()).filter(a => have.has(a.slug));
}

/** Every other name each agency is listed by, by slug: its short name (HSR, #1705), names it went by before (#2049), the full
 * name behind its letters (CIV-6268) and its search aliases (CIV-5279). */
export async function otherNames(): Promise<Map<string, string[]>> {
  return new Map([...await store.meta()].map(([slug, m]) =>
    [slug, [m.shortName ?? '', ...(m.formerNames ?? []), ...(m.fullNames ?? []), ...(m.searchAliases ?? [])].filter(Boolean)]));
}
/** The text without its accents, so "societe" is in "Société" (CIV-6268). */
export const withoutAccents = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** CIV-5279 (Atlas-Internal#1638): the other names an agency is searched by (config searchAliases, as the site's search reads them), by slug. */
export async function searchAliases(): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const [slug, m] of await store.meta()) if (m.searchAliases?.length) out.set(slug, m.searchAliases);
  return out;
}
/** An agency's own time zone from its config, or null (#1627). */
export async function timeZoneOf(slug: string): Promise<string | null> { return (await store.meta()).get(slug)?.timezone ?? null; }

/** CIV-4792: an agency's own direction words (config directionLabels) and destinations (directionHeadsigns, CIV-6277) for a route, by direction_id: the route card's own lookup. */
export async function directionOverridesOf(slug: string, routeShortName: string): Promise<RouteDirectionOverrides> {
  const meta = (await store.meta()).get(slug);
  return routeDirectionOverrides([{ slug, directionLabels: meta?.directionLabels, directionHeadsigns: meta?.directionHeadsigns }], slug, routeShortName);
}

/** The text with every character a regular expression reads as syntax escaped, so it matches itself (CIV-5339: the one escape the MCP's word matchers share). */
export { escapeRegExp } from '../../shared/escapeRegExp';
/** True when the text has the words asked at the start of one of its words ("go transit" is not in "Chicago Transit", #1682). */
export function hasWordsAt(text: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  // CIV-5279: a letter on its own is a whole word, never the start of one ("the T" is not "The Transit ...").
  const end = /(^|[^a-z0-9])[a-z]$/.test(q) ? '($|[^a-z0-9])' : '';
  return !!q && new RegExp(`(^|[^a-z0-9])${escapeRegExp(q)}${end}`).test(text.toLowerCase());
}
/** True when the text has the words asked as whole words ("go transit" is not in "Largo Transit Center"). */
export function hasWholeWords(text: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !!q && new RegExp(`(^|[^a-z0-9])${escapeRegExp(q)}($|[^a-z0-9])`).test(text.toLowerCase());
}

/** True when every word asked starts a word in the text, in any order ("CityBus Lafayette" in "CityBus of Greater Lafayette", #2135). */
export function hasEveryWord(text: string, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every(w => hasWordsAt(text, w));
}

/**
 * #1681: an operator whose services Atlas lists as agencies of their own, not under one parent agency. Asked by the
 * operator's name, the tools point to those agencies (Metrolinx runs GO Transit and UP Express).
 */
export const SERVICE_OPERATORS: ReadonlyArray<{ name: string; slugs: readonly string[] }> = [{ name: 'Metrolinx', slugs: ['go', 'upexpress'] }];

/**
 * #1806: the parent agency named (its name or slug, any case: "MTA New York", "exo") and its feeds in the list, or null.
 * Every tool resolves a parent's name through this, so none answers for one feed as if it were the whole agency.
 */
export function parentNamed(query: string, list: CatalogAgency[]): { name: string; slug: string; members: CatalogAgency[] } | null {
  const q = query.trim().toLowerCase();
  const g = groupAgencies(list).find(x => x.parent && (x.parent.slug === q || x.parent.name.toLowerCase() === q));
  if (g?.parent) return { name: g.parent.name, slug: g.parent.slug, members: g.members };
  const p = PARENT_AGENCIES.find(x => x.slug === q || x.name.toLowerCase() === q);
  return p ? { name: p.name, slug: p.slug, members: [] } : null;
}

/** The operator named (its full name, any case) and its agencies that have data here, or null. */
export function operatorNamed(query: string, list: CatalogAgency[]): { name: string; members: CatalogAgency[] } | null {
  const q = query.trim().toLowerCase();
  const op = SERVICE_OPERATORS.find(o => o.name.toLowerCase() === q);
  const members = op ? list.filter(a => op.slugs.includes(a.slug)) : [];
  return op && members.length ? { name: op.name, members } : null;
}

/**
 * #1693: asked about an agency Atlas may not serve to other tools, say so instead of "no agency matches". Exact names
 * first (before other agencies are matched); then, when nothing else matched, names that start with the words asked.
 */
export async function excludedAgencyNote(query: string, exact = false, within?: (a: CatalogAgency) => boolean): Promise<string | null> {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const meta = await store.meta();
  for (const a of await store.catalog()) {
    const x = redistributionExclusion(a.slug);
    // CIV-5279 (Atlas-Internal#1638): only one in the place asked ("ferry" in Ontario never names NYC Ferry).
    if (!x || (within && !within(a))) continue;
    const names = [a.slug, a.name, meta.get(a.slug)?.shortName ?? ''].filter(Boolean);
    if (exact ? names.some(n => n.toLowerCase() === q) : heldNames(a, meta).some(n => hasEveryWord(n, q))) return `Atlas can't serve ${a.name} here: ${x.reason} ${MAP_STILL_SHOWS}`;
  }
  return null;
}
/** The names and places a left-out agency answers to when asked loosely: slug, name, short name and cities. */
function heldNames(a: CatalogAgency, meta: Awaited<ReturnType<typeof store.meta>>): string[] {
  return [a.slug, a.name, meta.get(a.slug)?.shortName ?? '', ...(a.cities ?? [])].filter(Boolean);
}
/**
 * #2135: the agencies left out by their data terms whose names or places have every word asked, so a looser match never
 * answers for another agency silently ("CityBus" was Santa Rosa CityBus while CityBus of Greater Lafayette is held).
 */
export async function heldNamed(query: string): Promise<CatalogAgency[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const meta = await store.meta();
  return (await excludedCatalog()).filter(a => heldNames(a, meta).some(n => hasEveryWord(n, q)));
}
/** The catalog's agencies left out by their data terms (shared/rules/redistribution.ts). */
export const excludedCatalog = async (): Promise<CatalogAgency[]> => (await store.catalog()).filter(a => redistributionExclusion(a.slug) !== undefined);
/**
 * #1700: the agencies left out by their data terms that a filter keeps (a region or country asked of rank_agencies), each
 * with its reason, so a list they would have been in says why they're missing instead of coming back silently short.
 */
export async function excludedAgencies(keep: (a: CatalogAgency) => boolean): Promise<Array<{ name: string; reason: string }>> {
  return (await store.catalog()).flatMap(a => { const x = redistributionExclusion(a.slug); return x && keep(a) ? [{ name: a.name, reason: x.reason }] : []; });
}
async function refuseExcluded(q: string, exact: boolean): Promise<void> {
  const note = await excludedAgencyNote(q, exact);
  if (note) throw new Error(note);
}

/**
 * CIV-4786: of an exact tie, the one name typed letter for letter wins over one that differs only in case ("Metra" is
 * Metra (Chicago); Muscogee County's agency is named "METRA"). Any other tie has no winner.
 * Only where every hit answers to the name as its own short name or name (never through an id or a bracketed name), so
 * "RTC" stays asked about (#1869: RTC Québec's id and RTC Southern Nevada's bracketed name).
 * An agency's own names: its short name, its name, and its name before a bracketed place ("Metra" of "Metra (Chicago)").
 */
export function caseExactOwnNameWinner(query: string, hits: CatalogAgency[], shortNameOf: (a: CatalogAgency) => string): CatalogAgency | null {
  const q = query.trim().toLowerCase();
  const ownNames = (a: CatalogAgency) => [shortNameOf(a), a.name, a.name.replace(/\s*\([^()]+\)\s*$/, '')];
  if (!hits.every(a => ownNames(a).some(n => n.toLowerCase() === q))) return null;
  const sameCase = hits.filter(a => ownNames(a).includes(query.trim()));
  return sameCase.length === 1 ? sameCase[0] : null;
}

/**
 * CIV-5279: a search alias that is a name people call the agency ("Wheels" is Livermore's LAVTA), not a place: none of its places
 * and not in its name. A place alias ("Ottawa") stays a place.
 */
function hasNickname(a: CatalogAgency, aliases: readonly string[], q: string): boolean {
  const plain = (s: string) => withoutAccents(s).toLowerCase();
  return aliases.some(s => plain(s) === plain(q) && ![a.name, ...(a.cities ?? [])].some(n => hasWholeWords(plain(n), plain(s))));
}

/** Whether an agency runs every mode typed that its names lack ("Rail" in "VIA Rail"); true where Atlas can't tell. */
function runsModesTyped(a: CatalogAgency, meta: Awaited<ReturnType<typeof store.meta>>, query: string, modesOf: (slug: string) => ReadonlySet<string> | null): boolean {
  const asked = modesLeftOver(matchNamesOf(a, meta, true), query);
  const runs = asked.length ? modesOf(a.slug) : null;
  return !runs?.size || asked.every(labels => labels.some(l => runs.has(l)));
}

/**
 * The agency a name means, or null; a name several answer to throws AgencyChoiceError. CIV-5279: a mode typed that the agency's
 * names lack must be one it runs ("VIA Rail" is not San Antonio's VIA, which runs only buses); `anyMode` leaves that to the caller.
 */
export async function findAgency(query: string, list?: CatalogAgency[], anyMode = false): Promise<CatalogAgency | null> {
  list ??= await availableAgencies();
  const meta = await store.meta();
  const q = query.trim().toLowerCase();
  // #1806: a parent agency's name finds the parent, never one of its feeds silently ("exo" is not exo's trains alone).
  const parent = parentNamed(query, list);
  if (parent?.members.length === 1) return parent.members[0];
  if (parent && parent.members.length > 1) throw new AgencyChoiceError(`${parent.name} is split across several feeds here: ${parent.members.map(a => a.name).join('; ')}. Call again with one of them.`, parent.members);
  // CIV-6396: the names past the first six are counted, never dropped silently.
  const severalNames = (hits: readonly CatalogAgency[]) => { const cut = cutList(hits, 6); return `${cut.rows.map(a => a.name).join('; ')}${cut.truncated ? `; ${andOthers(cut.leftOut, 'agency', 'agencies')}` : ''}`; };
  const several = (hits: CatalogAgency[]) => new AgencyChoiceError(`"${query}" matches several agencies: ${severalNames(hits)}. Call again with the full name.`, hits);
  // #1869: a name, short name, id or bracketed name that two agencies answer to is asked about, never settled by one of
  // them ("RTC" is RTC Québec's id and "Regional Transportation Commission of Southern Nevada (RTC)").
  const bracketed = (a: CatalogAgency) => /\(([^()]+)\)\s*$/.exec(a.name)?.[1].trim().toLowerCase();
  // A bracketed name only widens an exact match: alone it falls to the name tiers below ("Vancouver" asks about TransLink
  // (Vancouver) and C-TRAN (Vancouver, WA)).
  // CIV-5875: a search alias written as an abbreviation ("STA" is Spokane Transit Authority, "GOVA" is Sudbury's) counts as
  // a short name here, so it isn't lost to names that start with its letters (Stark, Stanford, StarMetro).
  const abbreviations = (a: CatalogAgency) => (meta.get(a.slug)?.searchAliases ?? []).filter(isAbbreviation).map(s => s.toLowerCase());
  const strict = list.filter(a => (meta.get(a.slug)?.shortName ?? '').toLowerCase() === q || a.slug === q || a.name.toLowerCase() === q || abbreviations(a).includes(q));
  const exact = strict.length ? [...new Set([...strict, ...list.filter(a => bracketed(a) === q)])] : [];
  if (exact.length === 1) return exact[0];
  // CIV-4786: an exact tie the name as typed settles (caseExactOwnNameWinner); any other tie is still asked about.
  const winner = caseExactOwnNameWinner(query, exact, a => meta.get(a.slug)?.shortName ?? '');
  if (winner) return winner;
  if (exact.length > 1) throw several(exact);
  await refuseExcluded(q, true);
  // CIV-5279: a letter on its own is only an agency people call "the" that letter ("T", "L"), never one with it in its name ("T-Line").
  if (/^[a-z]$/.test(q)) {
    const called = list.filter(a => hasNickname(a, meta.get(a.slug)?.searchAliases ?? [], `the ${q}`));
    if (called.length > 1) throw several(called);
    return called[0] ?? null;
  }
  const op = operatorNamed(query, list);
  if (op?.members.length === 1) return op.members[0];
  if (op) throw new AgencyChoiceError(`${op.name} runs several agencies here: ${op.members.map(a => a.name).join('; ')}. Call again with one of them.`, op.members);
  // #1676: a name inside another agency's name ("Sound Transit" in "Owen Sound Transit") must not win silently. The
  // best match starts with the words asked, then has them at a word's start, then anywhere; a tie is asked about.
  // #2049: a former name ("Port Authority", Pittsburgh Regional Transit's) never wins silently over an agency whose own
  // name has those words ("PATH (Port Authority Trans-Hudson)"): both are asked about.
  // CIV-5279: nor does a nickname ("Wheels" is LAVTA's, and in "KU on Wheels").
  const former = list.filter(a => (meta.get(a.slug)?.formerNames ?? []).some(n => hasWordsAt(n, q)) || hasNickname(a, meta.get(a.slug)?.searchAliases ?? [], q));
  if (former.length) {
    const hits = [...new Set([...former, ...list.filter(a => [a.name, ...(meta.get(a.slug)?.fullNames ?? [])].some(n => hasWordsAt(n, q)))])];
    if (hits.length === 1) return hits[0];
    throw several(hits);
  }
  // #2135: an agency left out by its data terms that the words asked also name is asked about, never passed over silently.
  const held = await heldNamed(q);
  // CIV-4786: whole words before a word's start ("Muni" is SFMTA - Muni, not every "Municipal"), and an agency held back
  // by its data terms is asked about only where it matches as well as the hits do ("Metro Transit" is Minneapolis's own
  // name; St. Cloud's held "Metropolitan Transit Commission" has the words only inside longer ones).
  // CIV-5279 (Atlas-Internal#1638): never letters inside a word: "Park City" is not Moorpark City Transit. A name with
  // the words only inside longer ones matches no agency, and the answer lists the closest names instead.
  // CIV-6268: an agency's full name counts as its name here, accents aside, so "société" asks about the STM beside the
  // agencies whose own name starts with it.
  const bare = withoutAccents(q);
  for (const tier of [(n: string) => withoutAccents(n).toLowerCase().startsWith(bare) && hasWordsAt(withoutAccents(n), bare), (n: string) => hasWholeWords(withoutAccents(n), bare), (n: string) => hasWordsAt(withoutAccents(n), bare)]) {
    const hits = list.filter(a => [a.name, ...(meta.get(a.slug)?.fullNames ?? [])].some(tier));
    const heldHere = held.filter(h => heldNames(h, meta).some(tier));
    if (hits.length && heldHere.length) throw new Error(`"${query}" matches several agencies: ${[severalNames(hits), ...heldHere.map(a => `${a.name} (Atlas can't serve it here: ${redistributionExclusion(a.slug)?.reason ?? ''} ${MAP_STILL_SHOWS})`)].join('; ')}. Call again with the full name.`);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) throw several(hits);
  }
  await refuseExcluded(q, false);
  // CIV-4445: last, every word typed in any order, accents and punctuation aside ("Denver RTD" is "RTD (Denver)", "MTA
  // NYCT Bus Manhattan" is "MTA NYCT Bus (Manhattan)"); a tie is asked about, as above.
  // Its own names before its places, so "MTA NYCT Bus Manhattan" is the Manhattan buses, not the subway that serves Manhattan.
  // #2297: then the same with a mode word left over, for a name typed with its mode ("NJ Transit Bus").
  for (const [withPlaces, modesOptional] of [[false, false], [true, false], [false, true], [true, true]] as const) {
    const named = list.filter(a => hasAllNameWords(withPlaces ? namesWithWholePlaces(a, meta, query) : matchNamesOf(a, meta, false), query, modesOptional));
    const modesOf = modesOptional && !anyMode && named.length ? await modesByAgency() : null;
    const worded = modesOf ? named.filter(a => runsModesTyped(a, meta, query, modesOf)) : named;
    if (worded.length === 1) return worded[0];
    if (worded.length > 1) throw several(worded);
  }
  // CIV-4418: last, a name typed as its initials or spelled out from them ("KCM", "Greater Cleveland RTA"); an agency held
  // back by its data terms that matches so says why ("New Orleans RTA" is NORTA).
  const initialled = list.filter(a => hasSameInitials(matchNamesOf(a, meta, false), query));
  if (initialled.length === 1) return initialled[0];
  if (initialled.length > 1) throw several(initialled);
  const heldInitials = (await excludedCatalog()).filter(a => hasSameInitials(matchNamesOf(a, meta, false), query));
  if (heldInitials.length === 1) await refuseExcluded(heldInitials[0].name.toLowerCase(), true);
  // CIV-5279: an agency its data terms leave out, named with its mode ("DC Metro"), says why.
  const heldWorded = (await excludedCatalog()).filter(a => hasAllNameWords(matchNamesOf(a, meta, false), query, true));
  if (heldWorded.length === 1) await refuseExcluded(heldWorded[0].name.toLowerCase(), true);
  // CIV-5279: "the" typed in front of a name ("the Muni"): the rest must be all of one of its names, so "the Loop" is not the Linn-Benton Loop.
  const bareName = /^the\s+(\S{2,}.*)$/i.exec(query.trim())?.[1], plain = (s: string) => withoutAccents(s).trim().toLowerCase();
  const called = bareName ? await findAgency(bareName, list, anyMode) : null;
  const ownNames = called ? [...matchNamesOf(called, meta, false), ...(meta.get(called.slug)?.searchAliases ?? [])].flatMap(n => [n, ...n.split(/\s+[-\u2013]\s+|[()]/)]) : [];
  return ownNames.some(n => plain(n) === plain(bareName!)) ? called : null;
}

/**
 * CIV-4445: a name that answers to several agencies (a parent's feeds, an operator's agencies, a shared short name),
 * with them, so a tool given a route too can keep the one that runs it (needAgency).
 */
export class AgencyChoiceError extends McpInputError {
  constructor(message: string, readonly candidates: CatalogAgency[]) { super(message); }
}

/**
 * CIV-4523: every agency findAgency's matcher names for the words asked: its one match, or each of a tie it would ask
 * about. A mode typed that the agency's names lack ("County Transit Rail") keeps only agencies running that mode, by
 * `modesOf` (the mode labels of an agency's routes; null where Atlas can't tell, and then the name alone decides). `otherMode` is the one agency the name
 * found when it runs none of the modes typed. Empty when the matcher finds none (or the name is held back by data terms,
 * which list_agencies reports on its own).
 */
export async function agenciesMatching(query: string, list?: CatalogAgency[], modesOf?: (slug: string) => ReadonlySet<string> | null): Promise<{ agencies: CatalogAgency[]; otherMode?: CatalogAgency }> {
  list ??= await availableAgencies();
  let found: CatalogAgency[];
  try {
    const a = await findAgency(query, list, true);
    found = a ? [a] : [];
  } catch (e) {
    found = e instanceof AgencyChoiceError ? e.candidates : [];
  }
  if (!modesOf || !found.length) return { agencies: found };
  const meta = await store.meta();
  const agencies = found.filter(a => runsModesTyped(a, meta, query, modesOf));
  return { agencies, ...(found.length === 1 && !agencies.length ? { otherMode: found[0] } : {}) };
}

/**
 * CIV-5279 (Atlas-Internal#1638): an agency's own names and only those of its places typed whole: "Park City" took
 * "Canoga Park" and "Mid-City" together (AVTA, Santa Clarita) and "Overland Park" with "Kansas City" (KCATA).
 */
function namesWithWholePlaces(a: CatalogAgency, meta: Awaited<ReturnType<typeof store.meta>>, query: string): string[] {
  const typed = new Set(nameWords(query));
  const m = meta.get(a.slug);
  const places = [...(a.cities ?? []), ...(m?.searchAliases ?? [])].filter(p => nameWords(p.split(',')[0]).every(w => typed.has(w)));
  return [...matchNamesOf(a, meta, false), ...places];
}

/** Every name an agency answers to: its name, short name, id, places, former names and full names (CIV-4445, CIV-6268). */
function matchNamesOf(a: CatalogAgency, meta: Awaited<ReturnType<typeof store.meta>>, withPlaces = true): string[] {
  const m = meta.get(a.slug);
  return [a.name, m?.shortName ?? '', a.slug.replace(/-/g, ' '), ...(m?.formerNames ?? []), ...(m?.fullNames ?? []), ...(withPlaces ? [...(a.cities ?? []), ...(m?.searchAliases ?? [])] : [])].filter(Boolean);
}

/** CIV-4445: the one way every tool says a name matched no agency, with the closest few it may have meant. */
export async function noAgencyMatching(query: unknown, list?: CatalogAgency[]): Promise<Error> {
  // CIV-5279: a name that is one agency's but for a mode it doesn't run ("VIA Rail") says so, as list_agencies does.
  const { otherMode } = await agenciesMatching(String(query ?? ''), list, await modesByAgency());
  if (otherMode) return inputError(MCP_ANSWER_NOTES.noAgencyOfMode(query, otherMode.name, null));
  const near = await closestAgencies(String(query ?? ''), list);
  return inputError(`No agency matching "${query}" has data here.${MCP_ANSWER_NOTES.closestNames(near.map(x => x.name))} Use find_route or list_agencies to search.`);
}

/**
 * CIV-5279: the place, with its state or province, that alone found an agency ("Cochrane" is "Cochrane, Ontario", which Ontario
 * Northland serves), so the answer says which agency it is about; null where a word typed is in a name of its own.
 */
export async function foundByPlace(a: CatalogAgency, query: string): Promise<string | null> {
  const meta = await store.meta();
  const own = new Set([...matchNamesOf(a, meta, false), ...(meta.get(a.slug)?.searchAliases ?? [])].flatMap(nameWords));
  const typed = nameWords(query);
  if (!typed.length || typed.some(w => own.has(w))) return null;
  // A place in a county or district names it in between ("Cochrane, Unorganized, North Part, Ontario").
  const parts = (a.cities ?? []).find(c => hasWholeWords(withoutAccents(c), withoutAccents(query)))?.split(',').map(p => p.trim());
  return parts ? [...new Set([parts[0], parts[parts.length - 1]])].join(', ') : null;
}

/** CIV-5279: the agencies the words name by a name of their own, never only by a place they serve: for an agency's name asked as a route. */
export async function agenciesCalled(query: string): Promise<CatalogAgency[]> {
  const { agencies } = await agenciesMatching(query, undefined, await modesByAgency());
  const meta = await store.meta(), plain = (s: string) => withoutAccents(s).trim().toLowerCase(), q = plain(query);
  // A city it serves is no name of its own, even where its name holds it ("Ottawa" is not what OC Transpo is called).
  const isCity = (a: CatalogAgency) => (a.cities ?? []).some(c => plain(c.split(',')[0]) === q) && ![a.name, meta.get(a.slug)?.shortName ?? ''].some(n => plain(n) === q);
  const places = await Promise.all(agencies.map(a => foundByPlace(a, query)));
  return agencies.filter((a, i) => places[i] == null && !isCity(a));
}

/** The few agencies closest to a name that matched none, best first (CIV-4445): for "no agency matching" and find_route. */
export async function closestAgencies(query: string, list?: CatalogAgency[], limit = 3): Promise<CatalogAgency[]> {
  list ??= await availableAgencies();
  const meta = await store.meta();
  return closestByName(list, a => matchNamesOf(a, meta), a => a.name, query, limit);
}

/**
 * #1687: a server with schedules for only some of Atlas's agencies (the hosted pilot carries 8) says so, naming the ones
 * it has, instead of pointing to an agency it then can't answer for. `names` are the agencies asked about.
 */
export async function notOnThisServerNote(names: string[], more = 0): Promise<string> {
  const have = await availableAgencies();
  const list = have.length <= 20 ? `: ${have.map(a => a.name).join('; ')}` : '';
  const them = names.length > 1 || more > 0 || /^The (agencies |\d+ other agencies )/.test(names[0] ?? '');
  // #1702: names past the first few are counted ("and 2 other agencies"), never dropped silently.
  const named = more > 0 ? `${names.join(', ')} ${andOthers(more, 'agency', 'agencies')}` : joinList(names);
  return `${named} ${them ? 'are' : 'is'} in Atlas, but this server has schedules for only ${have.length} agencies${list}. Say this server can't answer for ${them ? 'them' : 'it'}; don't answer from memory.`;
}
/** The agency (or parent agency, #1806) a name finds among all of Atlas's agencies when this server has no schedules for it, or null. */
export async function agencyNotOnThisServer(query: string): Promise<{ name: string } | null> {
  const have = new Set((await availableAgencies()).map(a => a.slug));
  const parent = parentNamed(query, await publicAgencies());
  if (parent) return parent.members.some(m => have.has(m.slug)) ? null : { name: parent.name };
  try {
    const a = await findAgency(query, await publicAgencies());
    return a && !have.has(a.slug) ? a : null;
  } catch { return null; }
}

/**
 * The credits the named agencies' data requires, once each, built as the site builds them (agencyCredit): the agency's
 * licence credit from its config's dataLicense (CIV-3102, #1897), then its feed publisher's (#1694: "Data provided by
 * 511.org"). Names are as the tools give them; a name may begin a longer line.
 */
/** `ownWords`: the licence sets both the sentence and what its link opens (Fairfax Connector). */
export interface McpCredit { label: string; href: string; linkText?: string | null; ownWords?: boolean; agencies: string[] }
export async function creditsFor(names: readonly string[]): Promise<McpCredit[]> {
  const out = new Map<string, McpCredit>();
  for (const a of await store.catalog()) {
    if (!names.some(n => n === a.name || n.startsWith(`${a.name} |`))) continue;
    const c = agencyCredit(a);
    if (!c) continue;
    // CIV-3192: the licence's name is the link's text (the feed publisher's line links whole). CIV-5282: a credit that doesn't name its licence links the words its licence says to.
    for (const x of [c.wordsLink && !(c.licenceName && c.text.includes(c.licenceName)) ? { label: c.text, href: c.wordsLink.href, linkText: c.wordsLink.text, ownWords: true } : { label: c.text, href: c.url, linkText: c.licenceName }, ...(c.feedLink ? [{ label: c.feedLink.text, href: c.feedLink.href }] : [])]) {
      // CIV-5282: which agencies each credit is for, so it isn't given for another one the answer names.
      const key = `${x.label}|${x.href}`;
      const had = out.get(key);
      if (had) { if (!had.agencies.includes(a.name)) had.agencies.push(a.name); } else out.set(key, { ...x, agencies: [a.name] });
    }
  }
  return [...out.values()];
}

/** The agencies an answer names that are in the catalog (CIV-5282), each once. */
export async function catalogNamesIn(names: readonly string[]): Promise<string[]> {
  return (await store.catalog()).filter(a => names.some(n => n === a.name || n.startsWith(`${a.name} |`))).map(a => a.name);
}
