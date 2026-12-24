import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AgencyPageRoute, AgencyPageSummary } from './agencyPages';
import {
  areaAboutParagraph, areaDatesText, areaIntroJoiners, areaIntroParts, areaMapHref, areaPageDescription, areaPageH1, areaPageJsonLd, areaPageTitle,
  areaSubtitle, areaSubtitleParts, areaTableColumnTitle, buildAreaPageData, resolveAreaSeo, type AreaPageData,
} from './areaPages';
import { rankLargeMetros } from './largeMetros';
import { parseCsvText as parseCsv } from './csvText';
import { AREA_LINK_MAX_CHARS, agencyRegionTitle, areaLinkFor, areaLinkName } from './agencyArea';
import { MERGED_AREAS, isLargeMetro, areaSlug, mainCities, type AreaConfig } from './areas';

const r = (name: string, mode: number, midday: number | null, am = midday, pm = midday): AgencyPageRoute => ({ name, longName: null, mode, midday, am, pm, evening: null, overnight: null });
const ag = (slug: string, displayName: string, routes: AgencyPageRoute[], span = { first: 6, last: 24 }): AgencyPageSummary => ({
  slug, name: displayName, displayName, city: 'X', routeCount: routes.length, routes, span, lastRefreshedAt: '2026-09-01',
});
const AREA: AreaConfig = {
  slug: 'toronto', name: 'Toronto', type: 'CMA', officialName: 'Toronto + Hamilton', country: 'Canada', cities: ['Toronto', 'Hamilton'],
  bbox: [43, -80, 44.6, -78.4], center: [43.8, -79.2], largeMetro: true, page: true, agencies: ['ttc', 'hsr', 'gone'], note: 'Merged.',
};
const ALL = new Map([
  ag('ttc', 'TTC (Toronto)', [r('1', 1, 4), r('2', 1, 20), r('5', 3, 10), r('6', 3, null)]),
  ag('hsr', 'HSR', [r('A', 3, 12), r('B', 3, 30)], { first: 5, last: 28 }),
].map(a => [a.slug, a] as const));

describe('buildAreaPageData', () => {
  const d = buildAreaPageData(AREA, ALL, '2026-10-13T00:00:00Z');

  it('adds up the per-agency numbers and skips agencies with no page', () => {
    expect(d.agencies.map(a => a.slug)).toEqual(['ttc', 'hsr']);
    expect(d.totalRoutes).toBe(6);
    expect(d.bands).toEqual([2, 1, 1, 1, 0, 0, 1]); // 4 and 10, 12, 20, 30, none
    expect(d.agencies[0]).toMatchObject({ slug: 'ttc', totalRoutes: 4, modes: { 'Subway/Metro': 2, Bus: 2 } });
    expect(d.byMode).toEqual([{ label: 'Subway/Metro', routes: 2 }, { label: 'Bus', routes: 4 }]);
    // The same fixed columns on every area page, in the shared order (CIV-973); no "Other" without a rarer mode.
    expect(d.modeColumns).toEqual(['Subway/Metro', 'Light rail', 'Streetcar', 'Commuter rail', 'Bus', 'Ferry']);
    expect(d.newestRefresh).toBe('2026-09-01');
  });

  it('names agencies with no regular midday service in their own line, and rush-hour-only ones in theirs', () => {
    const evening = ag('evening', 'Evening Coach Lines', [{ ...r('E', 3, null), am: null, pm: null, evening: 60 }]);
    const rush = ag('rush', 'Rush Commuter', [{ ...r('R', 3, null), am: 20, pm: 30, evening: null }]);
    const area = { ...AREA, agencies: [...AREA.agencies, 'evening', 'rush'] };
    const e = buildAreaPageData(area, new Map([...ALL, ['evening', evening], ['rush', rush]] as const), null);
    expect(e.agencies.map(a => a.slug)).toEqual(['ttc', 'hsr']);
    expect(e.noMiddayService).toEqual([{ slug: 'evening', name: 'Evening Coach Lines' }]);
    expect(e.rushHourOnly).toEqual([{ slug: 'rush', name: 'Rush Commuter' }]);
    expect(d.noMiddayService).toBeUndefined();
    // Where agencies share a name, the line says which one, as the table does.
    const valley = ag('valley', 'BC Transit (Pemberton Valley)', evening.routes);
    const kelowna = ag('kelowna', 'BC Transit (Kelowna)', rush.routes);
    const bc = buildAreaPageData({ ...area, agencies: [...area.agencies, 'valley'] }, new Map([...ALL, ['valley', valley], ['kelowna', kelowna]] as const), null);
    expect(bc.noMiddayService).toEqual([{ slug: 'valley', name: 'BC Transit · Pemberton Valley' }]);
  });

  it('carries an agency’s whole route count when only some of its routes stop here (CIV-1786, as on region pages)', () => {
    const tagged = (name: string, areas: string[]) => ({ ...r(name, 3, 10), areas });
    const wide = ag('wide', 'Wide Transit', [tagged('1', ['toronto']), tagged('2', ['elsewhere']), tagged('3', ['elsewhere'])]);
    const home = ag('home', 'Home Transit', [tagged('A', ['toronto']), tagged('B', ['toronto'])]);
    const e = buildAreaPageData({ ...AREA, agencies: ['wide', 'home'] }, new Map([['wide', wide], ['home', home]]), null);
    expect(e.agencies.find(a => a.slug === 'wide')).toMatchObject({ totalRoutes: 1, allRoutes: 3 });
    expect(e.agencies.find(a => a.slug === 'home')?.allRoutes).toBeUndefined();
  });

  it('carries a parent agency’s whole count the same way (CIV-1786)', () => {
    const tagged = (name: string, areas: string[]) => ({ ...r(name, 3, 10), areas });
    const m1 = { ...ag('exo-one', 'Exo One', [tagged('1', ['toronto']), tagged('2', ['elsewhere'])]), parentAgency: 'exo' };
    const m2 = { ...ag('exo-two', 'Exo Two', [tagged('3', ['toronto']), tagged('4', ['elsewhere']), tagged('5', ['elsewhere'])]), parentAgency: 'exo' };
    const e = buildAreaPageData({ ...AREA, agencies: ['exo-one', 'exo-two'] }, new Map([['exo-one', m1], ['exo-two', m2]]), null);
    expect(e.agencies).toHaveLength(1);
    expect(e.agencies[0]).toMatchObject({ slug: 'exo', totalRoutes: 2, allRoutes: 5 });
  });

  it('adds rarer modes into one last "Other" column, only where an agency has one (CIV-973)', () => {
    const withRare = new Map([...ALL, ['mono', ag('mono', 'Monorail Co', [r('M', 12, 10), r('T', 11, 15), r('F', 4, 20), r('G', 6, 15), r('C', 5, 10)])] as const]);
    const area = { ...AREA, agencies: [...AREA.agencies, 'mono'] };
    const e = buildAreaPageData(area, withRare, null);
    expect(e.modeColumns.at(-1)).toBe('Other');
    // Seven columns (Ryan, CIV-973): monorail counts with subway/metro, trolleybus with bus; gondola and cable car go in Other.
    expect(e.agencies.find(a => a.slug === 'mono')?.modes).toEqual({ 'Subway/Metro': 1, Bus: 1, Ferry: 1, Other: 2 });
    const monoOnly = buildAreaPageData({ ...AREA, agencies: ['mono'] }, new Map([['mono', ag('mono', 'Monorail Co', [r('M', 12, 10)])]]), null);
    expect(monoOnly.modeColumns).not.toContain('Other');
  });

  it('takes the quickest route across the whole area', () => {
    expect(d.best).toEqual({ name: '1', headway: 4, agency: 'TTC (Toronto)' });
    const none = buildAreaPageData({ ...AREA, agencies: ['hsr'] }, new Map([['hsr', ag('hsr', 'HSR', [r('A', 3, null), r('B', 3, 20)])]]), null);
    expect(none.best?.headway).toBe(20);
  });

  it('writes the title, heading, subtitle and lead from the numbers', () => {
    expect(areaPageTitle(d)).toBe('Greater Toronto and Hamilton Area Transit Frequency | Atlas');
    expect(areaPageH1(d)).toBe('Greater Toronto and Hamilton Area');
    // The cities stay while one adds to the title (Oshawa); this title names both, so the province shows instead.
    expect(areaSubtitle({ ...d, area: { ...d.area, cities: ['Toronto', 'Hamilton', 'Oshawa'] } })).toBe('Toronto, Hamilton, Oshawa');
    expect(areaSubtitle({ ...d, regions: ['Ontario'] })).toBe('Ontario');
    // A title that already names every city shows the state or province instead (CIV-968), even inside a city name.
    const pgh = { ...d, area: { ...d.area, slug: 'pittsburgh', name: 'Pittsburgh', type: 'MSA' as const, officialName: 'Pittsburgh, PA', country: 'United States' as const, cities: ['Pittsburgh'] } };
    expect(areaSubtitle({ ...pgh, regions: ['Pennsylvania'] })).toBe('Pennsylvania');
    expect(areaSubtitle({ ...pgh, regions: ['Ohio', 'Kentucky'] })).toBe('Ohio, Kentucky');
    // CIV-1614: a state with a /region/ page is linked; one without stays plain text.
    expect(areaSubtitleParts({ ...pgh, regions: ['Ohio', 'Kentucky'], regionPages: { Ohio: '/region/ohio' } })).toEqual([{ text: 'Ohio', href: '/region/ohio' }, { text: 'Kentucky' }]);
    expect(areaSubtitle({ ...pgh, regions: [] })).toBe('');
    const iowa = { ...pgh, area: { ...pgh.area, slug: 'iowa-city', name: 'Iowa City', officialName: 'Iowa City, IA', cities: ['Iowa City'] } };
    expect(areaSubtitle({ ...iowa, regions: ['Iowa'] })).toBe('Iowa');
    expect(areaPageDescription(d)).toContain('Compare 2 transit agencies in the Greater Toronto and Hamilton Area');
    expect(areaPageDescription(d)).not.toMatch(/frequent\b|15 min/i);
  });

  it('opens the map with ?area= so the app selects the area and fits it', () => {
    const index = { toronto: { name: 'Toronto', cities: [], page: true, agencies: d.agencies.map(a => a.slug), bbox: [0, 0, 1, 1] } } as any;
    expect(areaMapHref(d, index)).toBe('/?area=toronto');
  });

  it('adds every counted agency to the map link when the page counts one the area does not list (CIV-274)', () => {
    const index = { vancouver: { name: 'Vancouver', cities: [], page: true, agencies: ['translink'], bbox: [0, 0, 1, 1] } } as any;
    const area = { slug: 'vancouver' } as any;
    const row = (slug: string) => ({ slug, name: slug, title: slug, displayName: slug, totalRoutes: 1, modes: {}, href: `/agency/${slug}`, slugs: [slug] });
    expect(areaMapHref({ area, agencies: [row('translink'), row('bc-fraser-valley')] }, index)).toBe('/?area=vancouver&agencies=translink%2Cbc-fraser-valley');
    expect(areaMapHref({ area, agencies: [row('translink')] }, index)).toBe('/?area=vancouver');
  });

  it('has a canonical, noindex outside public, and BreadcrumbList plus Dataset JSON-LD', () => {
    const seo = resolveAreaSeo(d, { mode: 'beta' });
    expect(seo.canonicalUrl).toBe('https://www.transitatlas.fyi/area/toronto');
    expect(seo.noindex).toBe(true);
    const ld = areaPageJsonLd(d, seo.canonicalUrl, 'https://www.transitatlas.fyi') as { '@graph': Array<Record<string, unknown>> };
    expect(ld['@graph'].map(n => n['@type'])).toEqual(['BreadcrumbList', 'Dataset']);
    expect(ld['@graph'][1].dateModified).toBe('2026-09-01');
  });

  it('names the dates', () => {
    expect(areaDatesText(d)).toBe("Based on the agencies’ published schedules. The newest schedule was added on Sep 1, 2026. This page was last updated Oct 13, 2026.");
    // One agency reads like an agency page.
    expect(areaDatesText({ ...d, agencies: d.agencies.slice(0, 1) })).toBe("Based on the agency’s published schedule. The newest schedule was added on Sep 1, 2026. This page was last updated Oct 13, 2026.");
  });
});

describe('area table columns (CIV-973)', () => {
  it('says what a grouped column counts on hover, and nothing for a single-mode column', () => {
    expect(areaTableColumnTitle('Subway/Metro')).toBe('Subway/metro and monorail routes');
    expect(areaTableColumnTitle('Bus')).toBe('Bus and trolleybus routes');
    expect(areaTableColumnTitle('Other')).toBe('People mover, cable car, gondola/aerial tram, funicular and other routes');
    expect(areaTableColumnTitle('Streetcar')).toBeUndefined();
  });
});

describe('areaAboutParagraph', () => {
  const base = (over: Partial<AreaPageData>): AreaPageData => ({
    ...buildAreaPageData(AREA, ALL, null), ...over,
  });

  const row = (slug: string, name: string, totalRoutes: number) => ({ slug, name, title: name, displayName: name, totalRoutes, modes: { Bus: totalRoutes }, href: `/agency/${slug}`, slugs: [slug] });

  it('names no agencies when there are three or fewer: the sentence ends after the route breakdown (CIV-968, Ryan)', () => {
    expect(areaAboutParagraph(base({}))).toBe('The Greater Toronto and Hamilton Area has 2 transit agencies operating 6 routes (2 subway/metro, 4 bus).');
    const one = base({ agencies: [row('a', 'A', 1)], totalRoutes: 1, byMode: [{ label: 'Bus', routes: 1 }] });
    expect(areaAboutParagraph(one)).toBe('The Greater Toronto and Hamilton Area has 1 transit agency operating 1 route.');
    const three = base({ agencies: [row('a', 'A', 3), row('b', 'B', 2), row('c', 'C', 1)], totalRoutes: 6, byMode: [{ label: 'Bus', routes: 6 }] });
    expect(areaAboutParagraph(three)).toBe('The Greater Toronto and Hamilton Area has 3 transit agencies operating 6 routes.');
    expect(areaIntroParts(three)).toMatchObject({ named: [], others: 0 });
  });

  it('names the two biggest and counts the rest past three agencies (CIV-968)', () => {
    const four = base({ agencies: [row('a', 'A', 4), row('b', 'B', 3), row('c', 'C', 2), row('d', 'D', 1)], totalRoutes: 10, byMode: [{ label: 'Bus', routes: 10 }] });
    expect(areaAboutParagraph(four)).toBe('The Greater Toronto and Hamilton Area has 4 transit agencies operating 10 routes, including A, B and 2 others.');
    const parts = areaIntroParts(four);
    expect(parts.named.map(a => a.slug)).toEqual(['a', 'b']);
    expect(areaIntroJoiners({ named: parts.named, others: 1 }).tail).toBe('1 other.');
  });
});

describe('naming', () => {
  it('tells a large metro from a same-named small one, by official name', () => {
    expect(isLargeMetro({ country: 'United States', officialName: 'Columbus, OH' })).toBe(true);
    expect(isLargeMetro({ country: 'United States', officialName: 'Columbus, GA-AL' })).toBe(false);
    expect(isLargeMetro({ country: 'United States', officialName: 'Portland-South Portland, ME' })).toBe(false);
    expect(isLargeMetro({ country: 'United States', officialName: 'Portland-Vancouver-Hillsboro, OR-WA' })).toBe(true);
    expect(isLargeMetro({ country: 'Canada', officialName: "Ottawa - Gatineau (Ontario part / partie de l’Ontario)" })).toBe(true);
    expect(isLargeMetro({ country: 'Canada', officialName: 'Toronto + Hamilton + Oshawa' })).toBe(true);
    expect(isLargeMetro({ country: 'Canada', officialName: 'London' })).toBe(false);
  });

  it('ranks the committed population files: 50 US MSAs and 10 CMAs, largest first', () => {
    const list = rankLargeMetros(readFileSync('shared/data/metro-population/us-cbsa-population-2024.csv', 'utf8'), readFileSync('shared/data/metro-population/ca-cma-population-2021.csv', 'utf8'));
    expect(list.filter(m => m.country === 'United States')).toHaveLength(50);
    expect(list.filter(m => m.country === 'Canada').map(m => m.name).slice(0, 3)).toEqual(['Toronto', 'Montréal', 'Vancouver']);
    expect(JSON.parse(readFileSync('shared/data/large-metros.json', 'utf8'))).toEqual(list);
    expect(parseCsv('a,b\n"x,y",2\n')).toEqual([{ a: 'x,y', b: '2' }]);
  });

  it('reads main cities from official names and makes slugs', () => {
    expect(mainCities('Boston-Cambridge-Newton, MA-NH')).toEqual(['Boston', 'Cambridge', 'Newton']);
    expect(mainCities("Ottawa - Gatineau (Ontario part / partie de l’Ontario)")).toEqual(['Ottawa', 'Gatineau']);
    expect(areaSlug('Montréal')).toBe('montreal');
    expect(areaSlug('St. Louis')).toBe('st-louis');
  });
});

describe('committed areas (config/areas)', () => {
  const files = readdirSync('config/areas').filter(f => f.endsWith('.json') && !f.startsWith('_'));
  const areas = files.map(f => JSON.parse(readFileSync(`config/areas/${f}`, 'utf8')) as AreaConfig);
  const unassigned = (JSON.parse(readFileSync('config/areas/_unassigned.json', 'utf8')) as Array<{ slug: string }>).map(a => a.slug);

  it('names each file by its slug and gives every area bounds and agencies', () => {
    expect(areas.length).toBeGreaterThan(100);
    files.forEach((f, i) => expect(f).toBe(`${areas[i].slug}.json`));
    for (const a of areas) {
      expect(a.agencies.length, a.slug).toBeGreaterThan(0);
      expect(a.bbox[0], a.slug).toBeLessThan(a.bbox[2]);
      expect(a.bbox[1], a.slug).toBeLessThan(a.bbox[3]);
    }
  });

  it('places an agency in at most one area, only real ones, and never both placed and unassigned', () => {
    const seen = new Map<string, string>();
    for (const a of areas) for (const s of a.agencies) {
      expect(existsSync(`config/agencies/${s}.json`), `${s} has no agency config`).toBe(true);
      expect(seen.has(s), `${s} is in ${seen.get(s)} and ${a.slug}`).toBe(false);
      seen.set(s, a.slug);
    }
    // Agencies added, hidden or removed after the last `npx tsx scripts/build/build-areas.ts` are simply not placed yet.
    for (const s of unassigned) expect(seen.has(s), s).toBe(false);
  });

  it('pages only for metros with 2+ agencies, or one agency in a large metro', () => {
    for (const a of areas) {
      if (a.type === 'MicroSA' || a.type === 'CA') expect(a.page, a.slug).toBe(false);
      if (a.page && a.agencies.length < 2) expect(isLargeMetro(a), a.slug).toBe(true);
    }
  });

  it('merges Hamilton into Toronto, with no note that repeats its GTHA name', () => {
    const toronto = areas.find(a => a.slug === 'toronto')!;
    expect(MERGED_AREAS[0].members).toContain('Hamilton');
    expect(toronto.agencies).toEqual(expect.arrayContaining(['ttc', 'hamilton', 'go']));
    expect(toronto.note).toBeUndefined();
    expect(areas.find(a => a.slug === 'hamilton')).toBeUndefined();
  });
});

describe('agencyRegionTitle', () => {
  it("names the agency’s region as a title, or null outside every area", () => {
    const map = { ttc: ['toronto', 'Toronto'], calgary: ['calgary', 'Calgary'] } as Record<string, [string, string]>;
    expect(agencyRegionTitle('ttc', map)).toBe('Greater Toronto and Hamilton Area');
    expect(agencyRegionTitle('calgary', map)).toBe('Calgary area');
    expect(agencyRegionTitle('nowhere', map)).toBeNull();
  });
});

describe('areaLinkFor', () => {
  const map: Record<string, [string, string]> = { ttc: ['toronto', 'Toronto'] };
  it('links only agencies in a paged area, and only with the flag on', () => {
    expect(areaLinkFor('ttc', map)).toEqual({ href: '/area/toronto', label: 'All Greater Toronto and Hamilton Area agencies' });
    expect(areaLinkFor('nowhere', map)).toBeNull();
  });

  it('is built from paged areas only', () => {
    const committed = JSON.parse(readFileSync('shared/data/agency-area-slugs.json', 'utf8')) as Record<string, [string, string]>;
    const paged = new Map(areasOnDisk().filter(a => a.page).flatMap(a => a.agencies.map(s => [s, a.slug] as const)));
    for (const [agency, [slug]] of Object.entries(committed)) expect(paged.get(agency), agency).toBe(slug);
    expect(Object.keys(committed).length).toBe(paged.size);
  });
});

describe('area index', () => {
  it('matches config/areas (agencies and bounds, every slug)', () => {
    const committed = JSON.parse(readFileSync('shared/data/area-index.json', 'utf8')) as Record<string, { agencies: string[]; bbox: number[] }>;
    const areas = areasOnDisk();
    expect(Object.keys(committed).sort()).toEqual(areas.map(a => a.slug).sort());
    for (const a of areas) {
      expect(committed[a.slug].agencies, a.slug).toEqual(a.agencies);
      expect(committed[a.slug].bbox, a.slug).toEqual(a.bbox.map(n => Math.round(n * 1000) / 1000));
    }
  });
});

function areasOnDisk(): AreaConfig[] {
  return readdirSync('config/areas').filter(f => f.endsWith('.json') && !f.startsWith('_'))
    .map(f => JSON.parse(readFileSync(`config/areas/${f}`, 'utf8')) as AreaConfig);
}

describe('areaRegionName', () => {
  it('uses the common region name where there is one, else "the [City] area"', async () => {
    const { areaRegionName, areaRegionTitle, areaRegionSentenceStart } = await import('./areaRegions');
    expect(areaRegionName({ slug: 'toronto', name: 'Toronto' })).toBe('the Greater Toronto and Hamilton Area');
    expect(areaRegionName({ slug: 'vancouver', name: 'Vancouver' })).toBe('Metro Vancouver');
    expect(areaRegionName({ slug: 'calgary', name: 'Calgary' })).toBe('the Calgary area');
    expect(areaRegionTitle({ slug: 'san-francisco', name: 'San Francisco' })).toBe('Bay Area');
    expect(areaRegionSentenceStart({ slug: 'calgary', name: 'Calgary' })).toBe('The Calgary area');
  });
});

describe('areaLinkName (CIV-523)', () => {
  it('keeps a name that fits and drops a trailing "area" only from one that does not', () => {
    expect(areaLinkName('Chicago metropolitan area', AREA_LINK_MAX_CHARS.about)).toBe('Chicago metropolitan area');
    expect(areaLinkName('Greater Toronto and Hamilton Area', AREA_LINK_MAX_CHARS.about)).toBe('Greater Toronto and Hamilton');
    expect(areaLinkName('Chicago metropolitan area', AREA_LINK_MAX_CHARS.aboutAndSource)).toBe('Chicago');
    expect(areaLinkName('Portland metro area', 10)).toBe('Portland');
  });

  it('never shortens a proper name, or a name with no "area" to drop', () => {
    expect(areaLinkName('Bay Area', 3)).toBe('Bay Area');
    expect(areaLinkName('Waterloo Region', 5)).toBe('Waterloo Region');
  });
});
