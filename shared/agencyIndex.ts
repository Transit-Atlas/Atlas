/**
 * The /agencies index: every area and agency page in one place. Built from the same summaries as the pages
 * themselves; nothing new is measured.
 */
import { agencyMention, agencyPlaces, agencyTitle, areaPageStatus, regionPageHref, sharedOfficialNames, type AgencyPageSummary } from './agencyPages';
import { countryForRegion } from './regionCountry';
import { areaRegionTitle, areaShortName } from './areaRegions';
import { type AreaConfig } from './areas';
import { resolvePageSeo, type PageSeo, type SeoMode } from './seo';
import { plural } from './overflowText';
import { compareAgencyName, compareText } from './sortCompare';
import { AGENCY_INDEX_PATH, agencyIndexHeadingHref, agencyIndexHeadingId, parentAgencyPagePath } from './pagePaths';
import { parentMembers, parentRoutes } from './parentAgencies';
import { agencyCount, groupAgencies, groupHome } from './agencyGroups';
import { countText } from './numberText';
import { PAGE_NAMES, tabTitle } from './pageNames';
import { agencyShowsOf, type ShowsWhere } from './agencyShows';
import { agencyTodayYmd, endedScheduleHidden } from './feedAvailability';

export { AGENCY_INDEX_PATH };
/** The prerendered HTML carries its data in <script type="application/json" id=...>. */
export const AGENCY_INDEX_DATA_SCRIPT_ID = 'agency-index-data';

/** The id of a state or province heading in the list; a country listed with no regions keeps its own heading's id. */
export function agencyIndexRegionId(country: string, region: string): string {
  return agencyIndexHeadingId(country, region);
}

/** Link to an agency's state or province in the list (CIV-966), or null when the agency has no country and region. */
export function agencyIndexRegionHref(a: { country?: string; region?: string }): string | null {
  return a.country && a.region ? agencyIndexHeadingHref(a.country, a.region) : null;
}

export interface AgencyIndexAgency {
  slug: string;
  /** The agency's official name (#1245): "Montgomery Transit", never the registry form "Montgomery Transit (The M)"; "BC Transit · Kelowna" when others share it. */
  name: string;
  /** Its short name ("CDTA", "Muni"), for a row too tight for the full name. */
  shortName: string;

  routes: number;
  /** CIV-1277: a parent agency's row, listed once in place of its members, with its own page. */
  parent?: { href: string };
}

export interface AgencyIndexData {
  areas: Array<{ slug: string; title: string; shortName: string }>;
  /** Country, then state or province, each sorted by name; agencies with no known place go last under "Other". */
  groups: Array<{ country: string; regions: Array<{ region: string; agencies: AgencyIndexAgency[]; /** Its state or province page (CIV-976), when it has one. */ href?: string }> }>;
  agencyCount: number;
  releaseDate: string | null;
}

const OTHER = 'Other';

/** Areas with a page (areaPageStatus: at least two agencies), region names A to Z; agencies grouped by country, then region. */
export function buildAgencyIndexData(
  agencies: readonly AgencyPageSummary[],
  areas: readonly Pick<AreaConfig, 'slug' | 'name' | 'agencies' | 'page'>[],
  releaseDate: string | null,
): AgencyIndexData {
  const { pages } = areaPageStatus(agencies, areas);
  const areaList = areas
    .filter(a => pages.has(a.slug))
    .map(a => ({ slug: a.slug, title: areaRegionTitle(a), shortName: areaShortName(a) }))
    .sort((x, y) => compareText(x.shortName, y.shortName));
  const tree = new Map<string, Map<string, AgencyIndexAgency[]>>();
  const shared = sharedOfficialNames(agencies);
  const put = (country: string, region: string, row: AgencyIndexAgency) => {
    const regions = tree.get(country) ?? tree.set(country, new Map()).get(country)!;
    const list = regions.get(region) ?? regions.set(region, []).get(region)!;
    if (!list.some(x => x.slug === row.slug)) list.push(row);
  };
  /**
   * #1306: an agency is listed under every state or province its routes serve (agencyPlaces), as the state pages count
   * it, so Sioux City Transit is under Iowa and Nebraska. One with no route in a known state or province stays under its
   * home one, or "Other". For a parent, a member with no known state adds none once another member has one.
   */
  const add = (places: readonly Pick<AgencyPageSummary, 'country' | 'region' | 'routes'>[], row: AgencyIndexAgency) => {
    const served = places.flatMap(a => agencyPlaces(a).regions.map(r => r.name)).filter(name => countryForRegion(name));
    if (served.length > 0) for (const name of served) put(countryForRegion(name)!, name, row);
    else for (const a of places) put(a.country ?? OTHER, a.country && a.region ? a.region : OTHER, row);
  };
  // CIV-1277: a parent agency is one row in place of its members, under every state or province one of them serves.
  for (const g of groupAgencies(agencies)) {
    const p = g.parent;
    if (!p) { const a = g.members[0]; add([a], { slug: a.slug, name: agencyTitle(a, shared), shortName: agencyMention(a), routes: a.routeCount }); continue; }
    const members = parentMembers(p, agencies);
    add(members, { slug: p.slug, name: p.name, shortName: p.name, routes: parentRoutes(members).length, parent: { href: parentAgencyPagePath(p.slug) } });
  }
  const last = (x: string, y: string) => (x === OTHER ? 1 : 0) - (y === OTHER ? 1 : 0) || compareText(x, y);
  const groups = [...tree.entries()].sort(([x], [y]) => last(x, y)).map(([country, regions]) => ({
    country,
    regions: [...regions.entries()].sort(([x], [y]) => last(x, y)).map(([region, list]) => {
      const href = regionPageHref({ country, region }, agencies);
      return { region, agencies: list.sort((x, y) => compareAgencyName(x.name, y.name)), ...(href ? { href } : {}) };
    }),
  }));
  // The count says how many agencies the list shows: a parent agency counts once (CIV-1277), as does one listed under two
  // states (#1306), since each entry is one row however many headings it sits under. #2070: the MCP counts with it too.
  return { areas: areaList, groups, agencyCount: agencyCount(agencies), releaseDate };
}

/**
 * CIV-5843: whether an agency summary is on the agencies index in a build that shows `where`: its `agencyPages`
 * setting shows it there, and its schedule has not been over ENDED_SCHEDULE_HIDE_DAYS days ended (CIV-4830, the
 * same cut-off shared/agencyPagesData applies). This is the one "public-filtered" list behind every agency count:
 * the index page lists it, and the coverage totals below count it, so the pages cannot disagree (they did: the
 * index left out five long-ended agencies the coverage file still counted, 647 against 652).
 */
export function agencyPageListed(a: AgencyPageSummary, where: ShowsWhere): boolean {
  return agencyShowsOf(a, 'agencyPages', where) && !endedScheduleHidden(a.validThrough, agencyTodayYmd(a));
}

/** The summaries on the index for `where` (the public site by default), in input order. */
export function listedAgencyPages(agencies: readonly AgencyPageSummary[], where: ShowsWhere = 'public'): AgencyPageSummary[] {
  return agencies.filter(a => agencyPageListed(a, where));
}

/** CIV-5843: the shared agency count: the listed agencies, a parent agency once (agencyCount). Every surface that
 *  says how many agencies Atlas covers reads this or agencyCount on this list: the index description, the coverage
 *  prose (For Planners, For Researchers, home and product pages) and the MCP totals built from the same file. */
export function listedAgencyCount(agencies: readonly AgencyPageSummary[], where: ShowsWhere = 'public'): number {
  return agencyCount(listedAgencyPages(agencies, where));
}

/**
 * CIV-1724: what Atlas covers, for prose such as the For Planners page. The count is the index list's own count (a parent
 * agency once, an agency under two states once), and the countries are the index's country headings, A to Z.
 * build-agency-page-summaries writes it to shared/data/atlas-coverage.json, small enough for the page bundle.
 */
export interface AtlasCoverage { agencies: number; countries: string[] }

export function atlasCoverage(agencies: readonly AgencyPageSummary[]): AtlasCoverageTotals {
  const data = buildAgencyIndexData(agencies, [], null);
  return { agencies: data.agencyCount, countries: data.groups.map(g => g.country).filter(c => c !== OTHER), ...coverageTotals(agencies) };
}

/**
 * CIV-4790 (CIV-4770: Marketing hand-summed "16,205 routes"): the agencies and routes the site counts, in total and by
 * country and by state or province (an agency under its home one), as each agency's own page counts its routes
 * (routeCount; a parent agency's feeds are one agency and a route in two of them counts once, parentRoutes). The MCP's
 * list_agencies reads these, so the site and the MCP give the same totals.
 */
export interface CoverageCount { agencies: number; routes: number }
export interface AtlasCoverageTotals extends AtlasCoverage {
  routes: number;
  byCountry: Array<{ country: string } & CoverageCount>;
  byRegion: Array<{ country: string; region: string } & CoverageCount>;
}

export function coverageTotals(agencies: readonly AgencyPageSummary[]): Pick<AtlasCoverageTotals, 'routes' | 'byCountry' | 'byRegion'> {
  const countries = new Map<string, CoverageCount>(), regions = new Map<string, { country: string; region: string } & CoverageCount>();
  let routes = 0;
  for (const g of groupAgencies(agencies)) {
    const n = g.parent ? parentRoutes(parentMembers(g.parent, agencies)).length : g.members[0].routeCount;
    const home = groupHome(g);
    const country = home.country ?? countryForRegion(home.region) ?? OTHER, region = home.region ?? OTHER;
    routes += n;
    const c = countries.get(country) ?? countries.set(country, { agencies: 0, routes: 0 }).get(country)!;
    c.agencies++; c.routes += n;
    const key = `${country}\u0000${region}`;
    const r = regions.get(key) ?? regions.set(key, { country, region, agencies: 0, routes: 0 }).get(key)!;
    r.agencies++; r.routes += n;
  }
  const byName = (x: string, y: string) => compareText(x, y);
  return {
    routes,
    byCountry: [...countries].map(([country, c]) => ({ country, ...c })).sort((x, y) => byName(x.country, y.country)),
    byRegion: [...regions.values()].sort((x, y) => byName(x.country, y.country) || byName(x.region, y.region)),
  };
}

/** The public site's coverage and the beta site's, each over the agencies its index lists (listedAgencyPages, CIV-5843):
 *  preview-only agencies are in the beta site's list only, and a long-ended agency is in neither. */
export function atlasCoverageBySite(agencies: readonly AgencyPageSummary[]): { public: AtlasCoverageTotals; beta: AtlasCoverageTotals } {
  return { public: atlasCoverage(listedAgencyPages(agencies, 'public')), beta: atlasCoverage(listedAgencyPages(agencies, 'preview')) };
}

export function agencyIndexTitle(): string {
  return tabTitle(PAGE_NAMES.agencyIndex);
}

export function agencyIndexDescription(d: Pick<AgencyIndexData, 'agencyCount' | 'areas'>): string {
  // CIV-5396 (Ryan: "652 transit agencies and 0 areas"): no areas clause when there are none.
  const areas = d.areas.length > 0 ? ` and ${d.areas.length} ${plural(d.areas.length, 'area')}` : '';
  return `${countText(d.agencyCount)} transit ${plural(d.agencyCount, 'agency', 'agencies')}${areas}. Each agency’s page shows how often every route runs.`;
}

export function resolveAgencyIndexSeo(
  d: AgencyIndexData,
  ctx: { mode: SeoMode; origin?: string },
): PageSeo {
  return resolvePageSeo(ctx, { title: agencyIndexTitle(), description: agencyIndexDescription(d), path: AGENCY_INDEX_PATH });
}

