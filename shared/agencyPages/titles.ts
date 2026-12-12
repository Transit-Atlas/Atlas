import { agencyNames } from '../agencyName';
import { splitRegistryName } from '../agencyRegistryName';
import { PARENT_AGENCIES, parentAgency } from '../parentAgencyList';
import { SITE_NAME } from '../pageNames';
import { TITLE_MAX, firstThatFits, truncateAtWord } from '../seoText';
import type { AgencyPageIdentity, AgencyPageSummary } from './types';

/** "TTC (Toronto)" as ["TTC", "Toronto"]; null for a name with no bracketed place at the end. */
export function splitBracketedPlace(name: string): [string, string] | null {
  const m = /^(.*\S)\s+\(([^)]+)\)$/.exec(name);
  return m ? [m[1], m[2]] : null;
}

/**
 * The agency's official name, from agencyNames() (#1245): the page heading, the intro and its "connects with", the nearby
 * list, the area intro and table, the agency index and the website link. Never the registry form with its bracket
 * ("Montgomery Transit", not "Montgomery Transit (The M)").
 */
export function agencyTitle(a: Pick<AgencyPageIdentity, 'name' | 'pageTitleQualifier'>, shared: ReadonlySet<string> = NO_SHARED_NAMES): string {
  const official = agencyNames(a.name).official;
  // CIV-1277 (Ryan, 2026-11-02): a member named like its parent says what it runs ("Bustang · Interregional").
  if (a.pageTitleQualifier) return `${official} · ${a.pageTitleQualifier}`;
  // Agencies that share an official name keep what tells them apart, as a list row shows a place ("BC Transit · Kelowna").
  const extra = shared.has(official) ? splitRegistryName(a.name)[1] : null;
  return extra ? `${official} · ${extra}` : official;
}

export const NO_SHARED_NAMES: ReadonlySet<string> = new Set();

/** The official names more than one agency has (BC Transit, exo, MTA NYCT Bus), so agencyTitle can tell them apart. */
export function sharedOfficialNames(all: readonly Pick<AgencyPageIdentity, 'name'>[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const a of all) {
    const official = agencyNames(a.name).official;
    (seen.has(official) ? shared : seen).add(official);
  }
  return shared;
}

/** Every agency's title in a list, worked out once per list: the prerender builds 547 pages from the same one. */
const TITLES = new WeakMap<object, Map<string, string>>();
export function titlesOf(all: readonly Pick<AgencyPageIdentity, 'slug' | 'name'>[]): Map<string, string> {
  let titles = TITLES.get(all);
  if (!titles) {
    const shared = sharedOfficialNames(all);
    titles = new Map(all.map(o => [o.slug, agencyTitle(o, shared)]));
    TITLES.set(all, titles);
  }
  return titles;
}

/** The agency's short name (#1245), for the agency index's rows too tight for the title ("CDTA", "Muni"). */
export function agencyMention(a: Pick<AgencyPageIdentity, 'name'>): string {
  return agencyNames(a.name).name;
}

/**
 * "TTC Frequency: How Often Routes Run | Atlas", in the one tab format (shared/pageNames.ts tabTitle): the
 * phrase goes first, then the brand, for long names (60 characters at most). Title case (VISUAL.md).
 */
export function agencyPageTitle(
  a: Pick<AgencyPageSummary, 'displayName'> & Partial<Pick<AgencyPageSummary, 'name' | 'city' | 'region' | 'parentAgency' | 'pageTitleQualifier'>>,
  /** sharedShortLabels: the short names more than one agency page would use. */
  shared: ReadonlySet<string> = NO_SHARED_NAMES,
): string {
  const short = agencyShortLabel(a);
  // #1291: a page whose short name another page also has keeps what tells it apart: "Bustang · Interregional" for a
  // member named like its parent (CIV-1277), else its place or sector, "DART (Dallas)", "MTA NYCT Bus (Bronx)".
  const tellApart = shared.has(short) || parentAgency(a.parentAgency)?.name === short;
  const name = !tellApart ? short
    : a.pageTitleQualifier && a.name ? agencyTitle({ name: a.name, pageTitleQualifier: a.pageTitleQualifier })
    : `${short} (${titlePlace(a, short)})`;
  return firstThatFits([
    `${name} Frequency: How Often Routes Run | ${SITE_NAME}`,
    `${name} Frequency | ${SITE_NAME}`,
    `${name} Frequency`,
    `${truncateAtWord(name, TITLE_MAX - ' Frequency'.length)} Frequency`,
  ], TITLE_MAX);
}

/**
 * What tells a page apart from another with its short name: the registry name's bracket ("BC Transit (Kelowna)",
 * "exo (Trains)"), unless that is only the short name again ("Dallas Area Rapid Transit (DART)"); then the place.
 */
function titlePlace(a: Pick<AgencyPageSummary, 'displayName'> & Partial<Pick<AgencyPageSummary, 'name' | 'city' | 'region'>>, short: string): string {
  const qualifier = a.name ? splitRegistryName(a.name)[1] : null;
  if (qualifier && qualifier !== short) return qualifier;
  return splitBracketedPlace(a.displayName)?.[1] ?? a.city ?? a.region ?? a.displayName;
}

/** The short names (agencyShortLabel) more than one agency page has, parents' names included, worked out once per list. */
const SHARED_SHORT = new WeakMap<object, Set<string>>();
export function sharedShortLabels(all: readonly Pick<AgencyPageSummary, 'displayName'>[]): Set<string> {
  let shared = SHARED_SHORT.get(all);
  if (!shared) {
    const seen = new Set<string>(PARENT_AGENCIES.map(p => p.name));
    shared = new Set();
    for (const a of all) {
      const short = agencyShortLabel(a);
      (seen.has(short) ? shared : seen).add(short);
    }
    SHARED_SHORT.set(all, shared);
  }
  return shared;
}

/** Visible heading: the agency's official name ("GO Transit", "Montgomery Transit"); agencyPageData's `title` also tells same-named agencies apart. The short form lives in <title>. */
export function agencyPageH1(a: Pick<AgencyPageSummary, 'name'>): string {
  return agencyTitle(a);
}

/** The agency's name without its bracketed city: "TTC (Toronto)" becomes "TTC". */
export function agencyShortLabel(a: Pick<AgencyPageSummary, 'displayName'>): string {
  return splitBracketedPlace(a.displayName)?.[0] ?? a.displayName;
}

/** Drops a bracketed city the name already holds: "Halifax Transit (Halifax)" becomes "Halifax Transit". */
export function trimRedundantCity(displayName: string): string {
  const m = splitBracketedPlace(displayName);
  if (!m) return displayName;
  const [outer, inner] = [m[0].toLowerCase(), m[1].toLowerCase()];
  return outer.includes(inner) || inner.includes(outer) ? m[0] : displayName;
}
