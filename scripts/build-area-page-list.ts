/**
 * Writes what follows from which areas have a page (areaPageStatus: two or more agencies, Ryan 2026-11-01), so
 * nothing is a hand list:
 * - shared/data/area-page-slugs.json: the areas with a page, for the map's agency card link (small enough for the bundle);
 * - vercel.json `redirects`: each paged area with one agency sends /area/<slug> to that agency's page, permanently;
 *   and each agency's `formerSlugs` (config/agencies/<slug>.json) send /agencies/<old> to its page, permanently;
 * - shared/data/former-slugs.json: {oldSlug: {slug, idPrefix?}}, so map links that name an old slug (and its route ids,
 *   now prefixed when that feed became a supplemental with supplementalIdPrefixes) open the agency's same route.
 *
 * build-agency-page-summaries runs this after writing the summaries. By hand, after editing config/areas:
 *
 *   npx tsx scripts/build-area-page-list.ts
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { agencyPagePath, areaPageStatus, type AgencyPageSummaries } from '../shared/agencyPages';
import { AGENCY_PATH_PREFIX, AREA_PATH_PREFIX } from '../shared/pagePaths';

export const AREA_PAGE_SLUGS = 'shared/data/area-page-slugs.json';
export const FORMER_SLUGS = 'shared/data/former-slugs.json';
const AGENCY_CONFIG_DIR = 'config/agencies';
const VERCEL = 'vercel.json';

type Redirect = { source: string; destination: string; permanent: boolean };

/** The redirects for one-agency areas, with and without the trailing slash, as vercel.json holds them. */
export function areaRedirects(summaries: AgencyPageSummaries): Redirect[] {
  return [...areaPageStatus(summaries.agencies).redirects].flatMap(([area, page]) => [
    { source: `${AREA_PATH_PREFIX}${area}`, destination: page, permanent: true },
    { source: `${AREA_PATH_PREFIX}${area}/`, destination: page, permanent: true },
  ]);
}

/** Where an old agency slug now lives: the agency, and the prefix its route ids now carry (NJ Transit rail: "rail:"). */
export interface FormerSlug { slug: string; idPrefix?: string }

/**
 * {oldSlug: {slug, idPrefix?}} from every agency config's `formerSlugs` (a slug, or {slug, idPrefix}): an agency
 * renamed, or several merged into one (NJ Transit: njt-bus and njt-rail are now njt). An old slug that is still an
 * agency, or that two agencies claim, fails.
 */
export function readFormerSlugs(dir = AGENCY_CONFIG_DIR): Record<string, FormerSlug> {
  const configs = readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'order.json')
    .map(f => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as { slug?: string; formerSlugs?: Array<string | { slug: string; idPrefix?: string }> })
    .filter(c => typeof c.slug === 'string');
  const slugs = new Set(configs.map(c => c.slug!));
  const out: Record<string, FormerSlug> = {};
  for (const c of configs) {
    for (const entry of c.formerSlugs ?? []) {
      const old = typeof entry === 'string' ? entry : entry.slug;
      if (slugs.has(old)) throw new Error(`formerSlugs: ${old} (on ${c.slug}) is still an agency`);
      if (out[old]) throw new Error(`formerSlugs: ${old} is claimed by ${out[old].slug} and ${c.slug}`);
      out[old] = { slug: c.slug!, ...(typeof entry !== 'string' && entry.idPrefix ? { idPrefix: entry.idPrefix } : {}) };
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/** The redirects for former agency slugs, with and without the trailing slash. */
export function agencyRedirects(formerSlugs: Record<string, FormerSlug>): Redirect[] {
  return Object.entries(formerSlugs).flatMap(([old, { slug }]) => [
    { source: `${AGENCY_PATH_PREFIX}${old}`, destination: agencyPagePath(slug), permanent: true },
    { source: `${AGENCY_PATH_PREFIX}${old}/`, destination: agencyPagePath(slug), permanent: true },
  ]);
}

/**
 * The /area/ redirects to write: the rule's, plus every earlier one whose area has no page and no redirect
 * now (it lost its page, e.g. its second agency was hidden), so links already out keep working
 * (/area/morgantown -> Mountain Line). An area that gains its own page drops its old redirect.
 */
export function mergeAreaRedirects(current: readonly Redirect[], next: readonly Redirect[], pages: ReadonlySet<string>): Redirect[] {
  const areaOf = (r: Redirect) => r.source.slice(AREA_PATH_PREFIX.length).replace(/\/$/, '');
  const taken = new Set(next.map(areaOf));
  const kept = current.filter(r => r.source.startsWith(AREA_PATH_PREFIX) && !taken.has(areaOf(r)) && !pages.has(areaOf(r)));
  return [...next, ...kept].sort((a, b) => a.source.localeCompare(b.source));
}

/**
 * The redirects build-area-page-list leaves as they are: everything except /area/ ones (mergeAreaRedirects
 * rewrites those) and the /agencies/ paths formerSlugs now generates. A hand-added agency redirect stays, and
 * so does one from a former slug that was later taken out of a config, so links already out keep working.
 */
export function otherRedirects(current: readonly Redirect[], formerSlugs: Record<string, FormerSlug>): Redirect[] {
  const generated = new Set(agencyRedirects(formerSlugs).map(r => r.source));
  return current.filter(r => !r.source.startsWith(AREA_PATH_PREFIX) && !generated.has(r.source));
}

/**
 * vercel.json's text with only `redirects` replaced (#1930): every other key (ignoreCommand, headers, rewrites, any
 * added later) keeps its value and its place, so a rerun on unchanged inputs gives the same file. Generated redirects
 * come first, then the hand-added ones, as the file holds them.
 */
export function nextVercelJson(text: string, summaries: AgencyPageSummaries, formerSlugs: Record<string, FormerSlug>): string {
  const config = JSON.parse(text) as Record<string, unknown> & { redirects?: Redirect[] };
  const current = config.redirects ?? [];
  const pages = areaPageStatus(summaries.agencies).pages;
  const redirects = [...mergeAreaRedirects(current, areaRedirects(summaries), pages), ...agencyRedirects(formerSlugs), ...otherRedirects(current, formerSlugs)];
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    // A file with no redirects yet gets them just before `rewrites`, the order Vercel applies them in.
    if (key === 'rewrites' && !('redirects' in config) && redirects.length) out.redirects = redirects;
    if (key === 'redirects') { if (redirects.length) out.redirects = redirects; continue; }
    out[key] = value;
  }
  if (!('redirects' in out) && redirects.length) out.redirects = redirects;
  return JSON.stringify(out, null, 2) + '\n';
}

export function writeAreaPageList(summaries: AgencyPageSummaries, formerSlugs: Record<string, FormerSlug> = readFormerSlugs()): void {
  const status = areaPageStatus(summaries.agencies);
  writeFileSync(AREA_PAGE_SLUGS, JSON.stringify([...status.pages].sort()) + '\n');
  writeFileSync(FORMER_SLUGS, JSON.stringify(formerSlugs, null, 2) + '\n');
  writeFileSync(VERCEL, nextVercelJson(readFileSync(VERCEL, 'utf8'), summaries, formerSlugs));
}

if (process.argv[1]?.endsWith('build-area-page-list.ts')) {
  const summaries = JSON.parse(readFileSync('shared/data/agency-pages.json', 'utf8')) as AgencyPageSummaries;
  writeAreaPageList(summaries);
  console.log(`Wrote ${AREA_PAGE_SLUGS}, ${FORMER_SLUGS} and the /area/ and agency redirects in ${VERCEL}`);
}
