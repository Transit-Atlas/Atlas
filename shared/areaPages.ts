/**
 * Data and wording for the /area/<slug> pages: one metro area, its agencies side by side. Every
 * number is added up from the per-agency summaries (shared/agencyPages.ts); nothing new is measured.
 */
import {
  agencyStats,
  areaAgencySummaries,
  areaNoMiddayService,
  areaRushHourOnly,
  bandCounts,
  bestRoute,
  formatIso,
  agencyTitle,
  regionPageHref,
  sharedOfficialNames,
  modesText,
  type AgencyPageSummary,
} from './agencyPages';
import { shortDate } from './dateText';
import { MODE_DEFINITIONS, ON_DEMAND_MODE, VIRTUAL_LRT_MODE, modeLabel, modeLabelSortIndex } from './modes';
import { AREA_INDEX, AREA_PARAM } from './areaIndex';
import { areaPagePath, type AreaConfig } from './areas';
import { agencyPagePath, parentAgencyPagePath } from './pagePaths';
import { areaRegionName, areaRegionSentenceStart, areaRegionTitle } from './areaRegions';
import { parentMembers, parentRoutes } from './parentSummary';
import { resolvePageSeo, type PageSeo, type SeoMode } from './seo';
import { countOf, plural } from './overflowText';
import { capitalizeFirst } from './headwayText';
import { compareAgencyName } from './sortCompare';
import { DESCRIPTION_MAX, TITLE_MAX, firstThatFits, truncateAtWord } from './seoText';
import { agencyInSentence } from './agencyArticle';
import { titleCase } from './titleCase';
import { agencyNames } from './agencyName';
import { SITE_NAME } from './pageNames';
import { placePageJsonLd } from './placePageJsonLd';

export { areaPagePath, areaAgencySummaries };

/** The prerendered HTML carries its data in <script type="application/json" id=...>. */
export const AREA_DATA_SCRIPT_ID = 'area-page-data';

export interface AreaAgencyRow {
  slug: string;
  name: string;
  /** Its name in the intro and table: agencyTitle, told apart from same-named agencies (#1245). */
  title: string;
  /** The agency's short display name ("WETA (San Francisco Bay)"), for a narrow names column. */
  displayName: string;
  totalRoutes: number;
  /** Route counts by table column (AREA_TABLE_MODES, rarer modes added into "Other"), only the columns the agency has. */
  modes: Record<string, number>;
  /** Its page: the agency's (agencyPagePath), or a parent agency's (Ryan, 2026-11-02). The page links areaAgencyRowHref, never this. */
  href: string;
  /** A parent agency's row, standing for its members counted here. */
  parent?: true;
  /**
   * CIV-1786: on an area or state or province page, an agency that runs only some of its routes there carries its whole
   * count (agencyStats, as its own page shows it); `totalRoutes` and the mode columns count only the routes here.
   */
  allRoutes?: number;
  /** The agencies it stands for on the map: itself, or a parent's members counted here. */
  slugs: string[];
}

/** The numbers an area or a state or province page (CIV-976) shows for its agencies, counted the same way on both. */
export interface AgencyGroupData {
  totalRoutes: number;
  /** Route counts per weekday-midday frequency band (see FREQUENCY_BANDS), no-midday last. */
  bands: number[];
  /** The route with the shortest weekday-midday headway, with its agency. */
  best: { name: string; headway: number; agency: string } | null;
  byMode: Array<{ label: string; routes: number }>;
  agencies: AreaAgencyRow[];
  /** Mode columns for the agency table: the same fixed set on every area page (AREA_TABLE_MODES), then "Other" when an agency has a rarer mode. */
  modeColumns: string[];
  /** Newest schedule refresh among the area's agencies, and the data release the numbers come from. */
  newestRefresh: string | null;
  releaseDate: string | null;
  /** CIV-1814 item 15: agencies here that run only at rush hour (rushHourOnlyAgency), named in their own line; not in the figures. */
  rushHourOnly?: Array<{ slug: string; name: string }>;
  /** Agencies here with a page but no regular midday service and not rush-hour-only (noMiddayServiceAgency), named in their own line; not in the figures. */
  noMiddayService?: Array<{ slug: string; name: string }>;
}

export interface AreaPageData extends AgencyGroupData {
  area: Pick<AreaConfig, 'slug' | 'name' | 'type' | 'officialName' | 'country' | 'cities' | 'bbox' | 'center' | 'note'>;
  /** States or provinces of the area's own listed agencies, most routes first (CIV-968: the subtitle when the cities only repeat the title). */
  regions?: string[];
  /** CIV-1614: the /region/ page of each listed state or province that has one, so the subtitle can link to it. */
  regionPages?: Record<string, string>;
}

/**
 * The agency table's mode columns, the same on every area page and in the shared mode order, so a mode's column never
 * moves from page to page; a missing mode shows a dash (CIV-973, Ryan: "the columns should never move").
 */
export const AREA_TABLE_MODES: readonly string[] = [1, VIRTUAL_LRT_MODE, 0, 2, 3, 4].map(modeLabel);
/** One last column for every other mode (gondola/aerial tram, cable car, funicular, ...), shown only where an area has one. */
export const AREA_TABLE_OTHER = 'Other';
/**
 * Modes this table counts in another mode's column (Ryan picked seven columns, CIV-973): monorail with subway/metro,
 * trolleybus with bus. Every other surface keeps them separate.
 */
const AREA_TABLE_GROUPED: Readonly<Record<string, string>> = {
  [modeLabel(12)]: modeLabel(1),
  [modeLabel(11)]: modeLabel(3),
};

/** The table column a mode's routes count in. */
export function areaTableColumn(modeLabel: string): string {
  return AREA_TABLE_GROUPED[modeLabel] ?? (AREA_TABLE_MODES.includes(modeLabel) ? modeLabel : AREA_TABLE_OTHER);
}

/** The header tooltip for a column that counts more than its own mode; undefined for the rest. */
export function areaTableColumnTitle(column: string): string | undefined {
  const sentence = (labels: string[], last: string) => {
    const words = labels.map(l => l.toLowerCase());
    return capitalizeFirst(`${words.join(', ')} and ${last} routes`);
  };
  if (column === AREA_TABLE_OTHER) {
    return sentence(MODE_DEFINITIONS.filter(m => m.id !== ON_DEMAND_MODE && areaTableColumn(m.label) === AREA_TABLE_OTHER).map(m => m.label), 'other');
  }
  const extra = Object.entries(AREA_TABLE_GROUPED).filter(([, to]) => to === column).map(([from]) => from.toLowerCase());
  return extra.length > 0 ? sentence([column], extra.join(' and ')) : undefined;
}

/** An agency's route counts by table column (areaTableColumn): the fixed modes, the grouped ones added in, the rest in "Other". */
function tableModes(byMode: ReadonlyArray<{ label: string; routes: readonly unknown[] }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of byMode) {
    const key = areaTableColumn(m.label);
    out[key] = (out[key] ?? 0) + m.routes.length;
  }
  return out;
}

/**
 * An agency row's link, built from its slug: the page reads its rows back from the embedded JSON, so it never puts a
 * URL from that text in an href (CodeQL js/xss-through-dom).
 */
export function areaAgencyRowHref(row: { slug: string; parent?: true }): string {
  return row.parent ? parentAgencyPagePath(row.slug) : agencyPagePath(row.slug);
}

/** The page numbers for a set of agencies, each with only the routes the page counts: the rows, bar, mode counts and dates. */
export function agencyGroupData(members: readonly AgencyPageSummary[], all: ReadonlyMap<string, AgencyPageSummary>, releaseDate: string | null, rushHourOnly: readonly AgencyPageSummary[] = [], noMiddayService: readonly AgencyPageSummary[] = []): AgencyGroupData {
  const shared = sharedOfficialNames([...all.values()]);
  const allRoutes = members.flatMap(a => a.routes);
  const modeCounts = new Map<string, number>();
  let newest: string | null = null;
  const rows: AreaAgencyRow[] = [];
  for (const a of members) {
    const s = agencyStats(a);
    for (const m of s.byMode) modeCounts.set(m.label, (modeCounts.get(m.label) ?? 0) + m.routes.length);
    if (a.lastRefreshedAt && (!newest || a.lastRefreshedAt > newest)) newest = a.lastRefreshedAt;
    rows.push({
      slug: a.slug,
      name: a.name,
      title: agencyTitle(a, shared),
      displayName: a.displayName,
      totalRoutes: s.totalRoutes,
      modes: tableModes(s.byMode),
      href: areaAgencyRowHref({ slug: a.slug, parent: a.members ? true : undefined }),
      slugs: a.members ?? [a.slug],
      ...(a.members ? { parent: true as const } : {}),
    });
  }
  rows.sort((x, y) => y.totalRoutes - x.totalRoutes || compareAgencyName(x.name, y.name) || x.slug.localeCompare(y.slug));
  const best = bestRoute(members.flatMap(a => a.routes.map(r => ({ ...r, agency: a.displayName }))));
  const byMode = [...modeCounts.entries()].map(([label, routes]) => ({ label, routes }))
    .sort((x, y) => modeLabelSortIndex(x.label) - modeLabelSortIndex(y.label));
  // The lines under the table: the short name, or the table's own title where agencies share a name ("BC Transit · Pemberton Valley").
  const named = (list: readonly AgencyPageSummary[]) => list
    .map(a => ({ slug: a.slug, name: shared.has(agencyNames(a.name).official) ? agencyTitle(a, shared) : agencyNames(a.name).name }))
    .sort((x, y) => compareAgencyName(x.name, y.name));
  return {
    totalRoutes: allRoutes.length,
    bands: bandCounts(allRoutes),
    best: best ? { name: best.route.name, headway: best.headway, agency: best.route.agency } : null,
    byMode,
    agencies: rows,
    modeColumns: [...AREA_TABLE_MODES, ...(rows.some(r => r.modes[AREA_TABLE_OTHER]) ? [AREA_TABLE_OTHER] : [])],
    newestRefresh: newest,
    releaseDate,
    ...(rushHourOnly.length ? { rushHourOnly: named(rushHourOnly) } : {}),
    ...(noMiddayService.length ? { noMiddayService: named(noMiddayService) } : {}),
  };
}

/**
 * CIV-1786 (Ryan picked 1): an agency that only partly serves the place keeps its whole route count beside the count
 * here ("1 route in West Virginia · 68 total"; on an area page, "3 routes in the Mid-Hudson region · 277 total"). A
 * parent agency's whole count is its members' routes counted once (parentRoutes), as its own page counts them.
 */
export function withAllRoutes<T extends { agencies: AreaAgencyRow[] }>(group: T, all: readonly AgencyPageSummary[]): T {
  const bySlug = new Map(all.map(a => [a.slug, a]));
  return {
    ...group,
    agencies: group.agencies.map(row => {
      const full = row.parent ? undefined : bySlug.get(row.slug);
      const total = row.parent ? parentRoutes(parentMembers({ slug: row.slug }, all)).length : full ? agencyStats(full).totalRoutes : 0;
      return total > row.totalRoutes ? { ...row, allRoutes: total } : row;
    }),
  };
}

export function buildAreaPageData(area: AreaConfig, all: ReadonlyMap<string, AgencyPageSummary>, releaseDate: string | null): AreaPageData {
  const members = areaAgencySummaries(area, all);
  const { slug, name, type, officialName, country, cities, bbox, center, note } = area;
  const regionRoutes = new Map<string, number>();
  for (const a of members) {
    if (a.region && (a.members ?? [a.slug]).some(s => area.agencies.includes(s))) regionRoutes.set(a.region, (regionRoutes.get(a.region) ?? 0) + a.routes.length);
  }
  const regions = [...regionRoutes.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([r]) => r);
  const allList = [...all.values()];
  const regionPages: Record<string, string> = {};
  for (const r of regions) {
    const href = regionPageHref({ country: members.find(a => a.region === r)?.country, region: r }, allList);
    if (href) regionPages[r] = href;
  }
  const group = withAllRoutes(agencyGroupData(members, all, releaseDate, areaRushHourOnly(area, all), areaNoMiddayService(area, all)), [...all.values()]);
  const { totalRoutes, bands, best, byMode, agencies, modeColumns, newestRefresh, rushHourOnly, noMiddayService } = group;
  return {
    area: { slug, name, type, officialName, country, cities, bbox, center, ...(note ? { note } : {}) },
    totalRoutes,
    bands,
    best,
    byMode,
    agencies,
    regions,
    ...(Object.keys(regionPages).length ? { regionPages } : {}),
    modeColumns,
    newestRefresh,
    releaseDate,
    ...(rushHourOnly ? { rushHourOnly } : {}),
    ...(noMiddayService ? { noMiddayService } : {}),
  };
}

export function areaPageTitle(d: Pick<AreaPageData, 'area' | 'agencies'>): string {
  return groupPageTitle(areaPageH1(d), d);
}

/**
 * A page title for agencies in one place (an area's title, a state's or province's name), in the one tab format
 * (shared/pageNames.ts tabTitle): the phrase goes first, then the brand. Title case (VISUAL.md).
 */
export function groupPageTitle(region: string, d: Pick<AgencyGroupData, 'agencies'>): string {
  const across = `How Often Transit Runs Across ${countOf(d.agencies.length, 'Agency', 'Agencies')}`;
  return firstThatFits([
    `${region}: ${across} | ${SITE_NAME}`,
    `${region} Transit Frequency | ${SITE_NAME}`,
    `${region} Transit Frequency`,
    `${truncateAtWord(region, TITLE_MAX - ' Transit Frequency'.length)} Transit Frequency`,
  ], TITLE_MAX);
}

/** The area page's title, in title case (VISUAL.md): "Pittsburgh Area", "Greater Toronto and Hamilton Area". */
export function areaPageH1(d: Pick<AreaPageData, 'area'>): string {
  return titleCase(areaRegionTitle(d.area));
}

/**
 * The line under the title: the area's cities, or when the title already names every one of them (CIV-968: "Pittsburgh
 * area" over "Pittsburgh"), its states or provinces instead; '' when the title is just the state or province.
 * A state inside a city's name still adds the state ("Iowa City area" over "Iowa").
 */
export function areaSubtitle(d: Pick<AreaPageData, 'area' | 'regions' | 'regionPages'>): string {
  return areaSubtitleParts(d).map(p => p.text).join(', ');
}

/** The same line as separate places; a state or province with a /region/ page carries its link (CIV-1614). */
export function areaSubtitleParts(d: Pick<AreaPageData, 'area' | 'regions' | 'regionPages'>): Array<{ text: string; href?: string }> {
  const title = areaRegionTitle(d.area).toLowerCase();
  if (d.area.cities.some(c => !title.includes(c.toLowerCase()))) return d.area.cities.map(text => ({ text }));
  const titlePlace = title.replace(/\b(greater|metro|metropolitan|area|region)\b/g, '').replace(/\s+/g, ' ').trim();
  return (d.regions ?? []).filter(r => r.toLowerCase() !== titlePlace).map(text => ({ text, ...(d.regionPages?.[text] ? { href: d.regionPages[text] } : {}) }));
}

/** The lead sentence for agencies in one place, named as inside a sentence ("the Calgary area", "Colorado"). */
export function groupLeadSentence(where: string, d: Pick<AgencyGroupData, 'totalRoutes' | 'agencies'>): string {
  return `${countOf(d.totalRoutes, 'weekday route', 'weekday routes')} across ${countOf(d.agencies.length, 'transit agency', 'transit agencies')} in ${where}.`;
}

export function areaPageDescription(d: AreaPageData): string {
  return groupPageDescription(areaRegionName(d.area), d);
}

/** The meta description for agencies in one place, named as inside a sentence. */
export function groupPageDescription(where: string, d: Pick<AgencyGroupData, 'totalRoutes' | 'agencies'>): string {
  const n = d.agencies.length;
  return firstThatFits([
    `Compare ${countOf(n, 'transit agency', 'transit agencies')} in ${where} side by side, with routes and weekday frequency by time of day, from published schedules.`,
    `Compare ${countOf(n, 'transit agency', 'transit agencies')} in ${where}, with routes and weekday frequency by time of day.`,
    `${groupLeadSentence(where, d)} Compare each agency’s routes and frequency.`,
    groupLeadSentence(where, d),
  ], DESCRIPTION_MAX);
}

/** An area with more agencies than this names its two biggest and counts the rest (CIV-968); a smaller one names none (Ryan). */
const AREA_INTRO_NAME_NONE_MAX = 3;
const AREA_INTRO_NAMED = 2;

/**
 * The intro's agencies, by route count (the table's order): none when there are at most three (the sentence ends after
 * the route breakdown), else the two biggest plus how many others there are. `lead` is the counting sentence up to where
 * the names start.
 */
export function areaIntroParts(d: AreaPageData): { lead: string; named: AreaAgencyRow[]; others: number } {
  return groupIntroParts(areaRegionSentenceStart(d.area), d);
}

/** The same intro for agencies in one place, named as at the start of a sentence ("The Calgary area", "Colorado"). */
export function groupIntroParts(placeStart: string, d: Pick<AgencyGroupData, 'agencies' | 'totalRoutes' | 'byMode'>): { lead: string; named: AreaAgencyRow[]; others: number } {
  const n = d.agencies.length;
  const lead = `${placeStart} has ${countOf(n, 'transit agency', 'transit agencies')} operating ${countOf(d.totalRoutes, 'route', 'routes')}${d.byMode.length > 1 ? ` (${modesText(d.byMode, ', ')})` : ''}`;
  if (n <= AREA_INTRO_NAME_NONE_MAX) return { lead, named: [], others: 0 };
  const named = d.agencies.slice(0, AREA_INTRO_NAMED);
  return { lead, named, others: n - named.length };
}

/** The joiners around the intro's names, after "including" (Ryan): "including A, B and 7 others."; just "." with no names. */
export function areaIntroJoiners(parts: Pick<ReturnType<typeof areaIntroParts>, 'named' | 'others'>): { opener: string; separators: string[]; tail: string } {
  const count = parts.named.length + (parts.others > 0 ? 1 : 0);
  const separators = parts.named.map((_, i) => (i === count - 2 ? ' and ' : i < count - 2 ? ', ' : ''));
  return {
    opener: parts.named.length === 0 ? '' : ', including ',
    separators,
    tail: parts.others > 0 ? `${countOf(parts.others, 'other', 'others')}.` : '.',
  };
}

/** An agency's name in the intro: its card title, as agency intros use (#1245: "TheRide", not "TheRide (Ann Arbor)"). */
export function areaIntroName(_d: Pick<AreaPageData, 'area'>, a: Pick<AreaAgencyRow, 'title'>): string {
  return a.title;
}

/** The intro as plain text (the page links each name to its agency page). */
export function areaAboutParagraph(d: AreaPageData): string {
  const parts = areaIntroParts(d);
  const j = areaIntroJoiners(parts);
  return `${parts.lead}${j.opener}${parts.named.map((a, i) => agencyInSentence(areaIntroName(d, a)) + j.separators[i]).join('')}${j.tail}`;
}

/** The line under an area page's frequency bar. */
export const AREA_BAR_NOTE = "The bar splits this area’s routes by how often they run on a weekday midday. Each route is judged by its slower direction.";

/** The dates line of an area or region page. "Schedule" agrees with the page's agency count (Ryan, 2026-11-14), so a one-agency region reads like an agency page. */
export function areaDatesText(d: Pick<AreaPageData, 'newestRefresh' | 'releaseDate' | 'agencies'>): string {
  const refreshed = shortDate(d.newestRefresh);
  const release = shortDate(d.releaseDate);
  const one = d.agencies.length === 1;
  const schedules = plural(d.agencies.length, 'schedule');
  return [`Based on the ${one ? 'agency’s' : 'agencies’'} published ${schedules}.`, refreshed ? `The newest schedule was added on ${refreshed}.` : '', release ? `This page was last updated ${release}.` : ''].filter(Boolean).join(' ');
}

/**
 * The map link for an area page: the area's own agencies (`?area=`), plus `agencies=` listing every
 * agency counted on the page when that adds one (CIV-274: Fraser Valley on Vancouver), so the map
 * shows the same service the page counts. The map reads `agencies` first and still fits to the area.
 */
export function areaMapHref(d: Pick<AreaPageData, 'area'> & Partial<Pick<AreaPageData, 'agencies'>>, areas = AREA_INDEX): string {
  const params = new URLSearchParams({ [AREA_PARAM]: d.area.slug });
  const listed = areas[d.area.slug]?.agencies ?? [];
  const extra = (d.agencies ?? []).flatMap(a => a.slugs).filter(s => !listed.includes(s));
  if (extra.length > 0) params.set('agencies', [...listed, ...extra].join(','));
  return `/?${params.toString()}`;
}

export function resolveAreaSeo(
  d: AreaPageData,
  ctx: { mode: SeoMode; origin?: string },
): PageSeo {
  return resolvePageSeo(ctx, { title: areaPageTitle(d), description: areaPageDescription(d), path: areaPagePath(d.area.slug) });
}

/** BreadcrumbList and Dataset; the breadcrumb is not shown on the page (placePageJsonLd, shared with region pages). */
export function areaPageJsonLd(d: AreaPageData, canonicalUrl: string, origin: string): object {
  return placePageJsonLd({ title: areaRegionTitle(d.area), country: d.area.country, description: areaPageDescription(d), modified: formatIso(d.newestRefresh) }, canonicalUrl, origin);
}

