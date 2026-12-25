import { BETA_BUILD } from '../config';
import { agencyTodayYmd } from '../feedAvailability';
import { zoomForSpan } from '../mapZoom';
import { metresBetween } from '../geoDistance';
import { AGENCY_CARD_PARAM, agencyPagePath, parentAgencyPagePath } from '../pagePaths';
import { parentAgency } from '../parentAgencyList';
import { compareAgencyName, compareNullableAscending } from '../sortCompare';
import { agencyStats } from './bands';
import { agencyPageDescription, sizingName } from './description';
import { agencyIntroSentence, introLead } from './intro';
import { agencyIntroPlace } from './places';
import { areaPageStatus, regionPageHref, withParents } from './regions';
import { NO_SHARED_NAMES, agencyPageTitle, agencyTitle, sharedShortLabels, titlesOf } from './titles';
import type { AgencyPageData, AgencyPageIdentity, AgencyPageSummary, AreaRef } from './types';
import { agencyPagesWhere, agencyShowsOf } from '../agencyShows';

const MAX_NEARBY = 8;

/** The prerendered HTML carries its data in <script type="application/json" id=...>. */
export const AGENCY_DATA_SCRIPT_ID = 'agency-page-data';

export function agencyPageData(
  a: AgencyPageSummary,
  all: readonly AgencyPageSummary[],
  releaseDate: string | null = null,
  area?: AreaRef,
  areaMembers?: readonly AgencyPageSummary[],
  /** CIV-1277: a parent agency's page (parentAgencyPageData): its name, and its members, left out of its nearby list and connections. */
  group?: { title: string; members: readonly AgencyPageSummary[] },
): AgencyPageData {
  const { pages } = areaPageStatus(all);
  const inGroup = new Set(group?.members.map(m => m.slug) ?? [a.slug]);
  const areaPaged = !!area && pages.has(area.slug);
  // With an area page, the list is the area's other agencies (nearest first); otherwise same-region neighbours.
  const others = areaMembers && areaPaged
    ? areaMembers.filter(o => !inGroup.has(o.slug))
        .sort((x, y) => (a.center && x.center ? distanceKm(a.center, x.center) : 0) - (a.center && y.center ? distanceKm(a.center, y.center) : 0))
        .slice(0, MAX_AREA_LIST)
    : nearbyAgencies(a, withParents(all.filter(o => !inGroup.has(o.slug) || o.slug === a.slug), all).filter(o => o.slug === a.slug || o.slug !== a.parentAgency));
  // Every agency in the list has a page (CIV-965), so a connection links whenever its agency is in it.
  const hasPage = new Set(all.map(o => o.slug));
  const titleOf = titlesOf(all);
  const title = group?.title ?? titleOf.get(a.slug) ?? agencyTitle(a);
  const connections = (a.connections ?? []).filter(c => agencyShowsOf(c, 'agencyPages', agencyPagesWhere(BETA_BUILD)) && !(group && inGroup.has(c.slug))).map(c => ({ ...c, name: titleOf.get(c.slug) ?? agencyTitle({ name: c.name }), page: hasPage.has(c.slug) }));
  const introPlace = agencyIntroPlace(a, area, pages);
  const place = introPlace.text;
  const areaRef = area ? { slug: area.slug, name: area.name, page: areaPaged } : undefined;
  const { connections: _drop, ...agency } = a;
  const modes = agencyStats(a).byMode.map(m => ({ label: m.label, routes: m.routes.length }));
  const parent = group ? undefined : parentAgency(a.parentAgency);
  // The same sentence with registry names sizes the search description, so it keeps what it kept before (#1245).
  const registryName = new Map(all.map(o => [o.slug, o.name]));
  const sizedConnections = connections.map(c => ({ ...c, name: registryName.get(c.slug) ?? c.name }));
  const wordsFor = (s: AgencyPageSummary) => {
    const intro = agencyIntroSentence(s, place, connections, modes, title, parent?.name);
    const sizedBy = agencyIntroSentence(s, place, sizedConnections, modes, sizingName(a.name, place), parent?.name);
    return { intro, description: agencyPageDescription(s, intro, sizedBy, { full: place, short: introPlace.short }) };
  };
  const words = wordsFor(a);
  const onceBack = a.resumesOn ? wordsFor({ ...a, resumesOn: undefined }) : words;
  const regionPage = regionPageHref(a, all);
  const path = group ? parentAgencyPagePath(a.slug) : agencyPagePath(a.slug);
  const mapHref = agencyMapHref(a, group ? group.members.map(m => m.slug) : [a.slug]);
  // A parent keeps its own name in search; its members say what tells them apart (#1291).
  const pageTitle = agencyPageTitle(a, group ? NO_SHARED_NAMES : sharedShortLabels(all));
  return { agency, path, mapHref, ...(parent ? { parent: { name: parent.name, path: parentAgencyPagePath(parent.slug) } } : {}), title, pageTitle, releaseDate, ...(areaRef ? { area: areaRef } : {}), ...(regionPage ? { regionPage } : {}), nearby: others.map(o => ({ slug: o.slug, name: o.members ? o.name : titleOf.get(o.slug) ?? agencyTitle(o), path: o.members ? parentAgencyPagePath(o.slug) : agencyPagePath(o.slug) })), ...words, ...(onceBack.intro !== words.intro ? { onceBack } : {}), place, places: { named: introPlace.named, others: introPlace.others }, introLead: introLead(a, place, modes, title, parent?.name), connections };
}

/** CIV-6177: the page's words for today: a page built while its agency was stopped, and not rebuilt since, drops the "isn't running until" sentence on the day service is back. */
export function agencyPageWords(data: AgencyPageData, todayYmd: string = agencyTodayYmd(data.agency)): { intro: string; description?: string } {
  const { resumesOn } = data.agency;
  return data.onceBack && resumesOn && resumesOn <= todayYmd ? data.onceBack : { intro: data.intro, description: data.description };
}

const MAX_AREA_LIST = 12;


/** The map link for the big button: the agency's area, with only that agency on and its card open (#1570). A parent page's link turns its members on together and opens no card, as there is no one card for them. */
export function agencyMapHref(a: AgencyPageIdentity, /** CIV-1277: a parent's members, all on together. */ slugs: readonly string[] = [a.slug]): string {
  const params = new URLSearchParams({ agencies: slugs.join(',') });
  if (slugs.length === 1) params.set(AGENCY_CARD_PARAM, slugs[0]);
  if (a.center) {
    const [lat, lon] = a.center;
    params.set('lat', lat.toFixed(4));
    params.set('lon', lon.toFixed(4));
    if (a.bbox) {
      const span = Math.max(a.bbox[2] - a.bbox[0], (a.bbox[3] - a.bbox[1]) * Math.cos((lat * Math.PI) / 180));
      params.set('z', String(zoomForSpan(span)));
    } else {
      params.set('z', '10');
    }
  }
  return `/?${params.toString()}`;
}

/** Centres are [lat, lon]. */
function distanceKm(a: [number, number], b: [number, number]): number {
  return metresBetween({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] }) / 1000;
}

/** Other agencies with a page in the same region, nearest first. */
export function nearbyAgencies(a: AgencyPageSummary, all: readonly AgencyPageSummary[], limit = MAX_NEARBY): AgencyPageSummary[] {
  if (!a.region) return [];
  return all
    .filter(o => o.slug !== a.slug && o.region === a.region)
    .map(o => ({ o, d: a.center && o.center ? distanceKm(a.center, o.center) : Infinity }))
    .sort((x, y) => compareNullableAscending(x.d, y.d) || compareAgencyName(x.o.displayName, y.o.displayName) || x.o.slug.localeCompare(y.o.slug))
    .slice(0, limit)
    .map(x => x.o);
}
