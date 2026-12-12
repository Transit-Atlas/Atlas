import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { agencyPageData, agencyPageJsonLd, agencyPlaces, areaPageStatus, type AgencyPageSummaries, type AgencyPageSummary } from './agencyPages';
import { buildAgencyIndexData } from './agencyIndex';
import { agencyRedirects, areaRedirects, mergeAreaRedirects, otherRedirects, readFormerSlugs } from '../scripts/build-area-page-list';
import { agencyPageSummaries } from './agencyPagesData';
import type { AreaConfig } from './areas';
import { AREA_INDEX } from './areaIndex';
import type { AreaBoundaries } from './areaBoundaries';
import { areaRegionName } from './areaRegions';
import { buildRegionPageData, regionPages } from './regionPages';
import { countryForRegion } from './regionCountry';

// #1283: the places each agency serves, read from the committed summaries the pages are built from.
const all = agencyPageSummaries();
const areas = readdirSync('config/areas').filter(f => f.endsWith('.json') && !f.startsWith('_'))
  .map(f => JSON.parse(readFileSync(`config/areas/${f}`, 'utf8')) as AreaConfig).filter(a => a.page);
const homeArea = new Map(areas.flatMap(a => a.agencies.map(s => [s, { slug: a.slug, name: a.name, bbox: a.bbox }] as const)));
const agency = (slug: string): AgencyPageSummary => all.find(a => a.slug === slug)!;
const pageOf = (slug: string) => agencyPageData(agency(slug), all, null, homeArea.get(slug));
// CIV-4749: regionPages runs agencyPlaces over every agency; it was rebuilt for each state asked (6 times), which timed the
// file out on a loaded Mac. Built once, on first use.
let regionsOnce: ReturnType<typeof regionPages> | undefined;
const regions = () => (regionsOnce ??= regionPages(all));
const stateMembers = (name: string) => buildRegionPageData(regions().find(r => r.name === name)!, all, null).agencies.map(a => a.slug);

describe('the places an agency serves (#1283)', () => {
  it('names both areas BART stops in, each linked to its own page', () => {
    const d = pageOf('bart');
    expect(d.place).toBe('the Bay Area and the San Jose area');
    expect(d.places.named.map(p => p.href)).toEqual(['/area/san-francisco', '/area/san-jose']);
    expect(d.description).toContain('in the Bay Area and the San Jose area');
  });

  it('names AC Transit\'s areas, never "Berkeley" linked to the Bay Area page', () => {
    const d = pageOf('actransit');
    expect(d.place).toBe('the Bay Area and the San Jose area');
    expect(d.places.named.map(p => [p.name, p.href])).toEqual([['the Bay Area', '/area/san-francisco'], ['the San Jose area', '/area/san-jose']]);
  });

  it('names WMATA\'s area, since it crosses into Maryland and Virginia, and lists it on all three state pages', () => {
    expect(pageOf('wmata').place).toBe('the Washington, D.C. area');
    for (const state of ['Washington DC', 'Maryland', 'Virginia']) expect(stateMembers(state), state).toContain('wmata');
  });

  it('names PATH\'s area and lists it in New Jersey and New York', () => {
    expect(pageOf('path').place).toBe('the New York metropolitan area');
    expect(stateMembers('New Jersey')).toContain('path');
    expect(stateMembers('New York')).toContain('path');
  });

  it('names the New York area for Staten Island buses, whose S89 stops in Bayonne, and lists them in New Jersey with that route only', () => {
    expect(pageOf('nyct-bus-si').place).toBe('the New York metropolitan area');
    // Under their parent, MTA New York, since 2026-11-02 (Ryan).
    const nj = buildRegionPageData(regions().find(r => r.name === 'New Jersey')!, all, null).agencies.find(a => a.slug === 'mta-new-york');
    expect(nj?.totalRoutes).toBe(1);
    expect(nj?.slugs).toEqual(['nyct-bus-si']);
    expect(agencyPlaces(agency('nyct-bus-si')).regions.find(r => r.name === 'New Jersey')?.routes.map(r => r.name)).toEqual(['S89']);
  });

  it('keeps a one-city agency\'s city, unlinked, and its one state', () => {
    const d = pageOf('guelph');
    expect(d.intro).toMatch(/^Guelph Transit operates \d+ routes in Guelph with/);
    expect(d.places.named).toEqual([{ name: 'Guelph' }]);
    expect(agencyPlaces(agency('guelph')).regions.map(r => r.name)).toEqual(['Ontario']);
  });

  it('never names an agency by a neighbouring area one of its routes reaches', () => {
    // Jefferson Transit's one route into Kitsap County does not make it a Kitsap County agency.
    expect(pageOf('jeffersontransit').places.named).toEqual([{ name: agency('jeffersontransit').city }]);
  });

  it('every linked place names the page it opens, and a city never links', () => {
    let linked = 0;
    // Unlinked: the city, or an area with too few agencies for a page (the same list for every agency, so built once).
    const pageless = [...areaPageStatus(all).redirects.keys()].map(slug => areaRegionName({ slug, name: AREA_INDEX[slug].name ?? slug }));
    for (const a of all) {
      const d = agencyPageData(a, all, null, homeArea.get(a.slug));
      for (const p of d.places.named) {
        if (!p.href) {
          expect([a.city, ...pageless], a.slug).toContain(p.name);
          continue;
        }
        const slug = p.href.replace(/^\/area\//, '');
        expect(areaPageStatus(all).pages.has(slug), `${a.slug} ${p.href}`).toBe(true);
        expect(p.name, `${a.slug} ${p.href}`).toBe(areaRegionName({ slug, name: AREA_INDEX[slug].name ?? slug }));
        linked++;
      }
    }
    expect(linked).toBeGreaterThan(50);
    // CIV-4749: a sweep building every agency's page data (2.6 s alone), past the 5 s default on a loaded Mac.
  }, 30_000);

  it('names the same areas in the structured data as in the intro', () => {
    const ld = agencyPageJsonLd(agency('bart'), 'https://x/agencies/bart', 'https://x', homeArea.get('bart')) as { '@graph': Array<{ areaServed?: unknown }> };
    expect(ld['@graph'][0].areaServed).toEqual([{ '@type': 'Place', name: 'Bay Area' }, { '@type': 'Place', name: 'San Jose area' }]);
  });
});

describe('state and province boundaries (#1283)', () => {
  const boundaries = JSON.parse(readFileSync('shared/data/region-boundaries.json', 'utf8')) as AreaBoundaries;

  it('are keyed by the region names agency configs use, and cover every US and Canadian agency\'s home', () => {
    for (const key of Object.keys(boundaries)) expect(['United States', 'Canada'], key).toContain(countryForRegion(key));
    for (const a of all) if (a.country === 'United States' || a.country === 'Canada') expect(boundaries[a.region!], `${a.slug} ${a.region}`).toBeTruthy();
  });

  it('tag every route with the states it stops in, every one counting somewhere', () => {
    for (const a of all) {
      if (a.country !== 'United States' && a.country !== 'Canada') continue;
      const counted = new Set(agencyPlaces(a).regions.flatMap(r => r.routes));
      expect(counted.size, a.slug).toBe(a.routes.length);
    }
  });
});

describe('areas need two agencies for a page (Ryan, 2026-11-01)', () => {
  const summaries = JSON.parse(readFileSync('shared/data/agency-pages.json', 'utf8')) as AgencyPageSummaries;
  const status = areaPageStatus(summaries.agencies);

  it('sends the Austin area, with only CapMetro, to CapMetro\'s page, permanently', () => {
    expect(status.pages.has('austin')).toBe(false);
    expect(status.redirects.get('austin')).toBe('/agencies/capmetro');
    const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { redirects: Array<{ source: string; destination: string; permanent: boolean }> };
    expect(vercel.redirects).toContainEqual({ source: '/area/austin', destination: '/agencies/capmetro', permanent: true });
  });

  it('keeps a page for an area with two or more agencies', () => {
    expect(status.pages.has('san-jose')).toBe(true);
    expect(status.redirects.has('san-jose')).toBe(false);
  });

  it('vercel.json and the map card list match the rule (run scripts/build-area-page-list.ts after a change)', () => {
    const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { redirects: Array<{ source: string; destination: string; permanent: boolean }> };
    const area = vercel.redirects.filter(r => r.source.startsWith('/area/'));
    // The rule's redirects, plus kept ones for areas that lost their page (never for an area with a page).
    expect(area).toEqual(mergeAreaRedirects(area, areaRedirects(summaries), status.pages));
    for (const r of areaRedirects(summaries)) expect(area).toContainEqual(r);
    expect(JSON.parse(readFileSync('shared/data/area-page-slugs.json', 'utf8'))).toEqual([...status.pages].sort());
  });

  it('vercel.json and former-slugs.json carry every agency config\'s formerSlugs (run scripts/build-area-page-list.ts after a change)', () => {
    const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { redirects: Array<{ source: string }> };
    const former = readFormerSlugs();
    for (const r of agencyRedirects(former)) expect(vercel.redirects).toContainEqual(r);
    expect(JSON.parse(readFileSync('shared/data/former-slugs.json', 'utf8'))).toEqual(former);
    // NJ Transit: the two old agencies are one (Ryan, 2026-11-02), rail's route ids prefixed.
    expect(former).toMatchObject({ 'njt-bus': { slug: 'njt' }, 'njt-rail': { slug: 'njt', idPrefix: 'rail:' } });
  });

  it('agencyRedirects sends both forms of a former slug to its agency page', () => {
    expect(agencyRedirects({ 'njt-bus': { slug: 'njt' }, 'njt-rail': { slug: 'njt', idPrefix: 'rail:' } })).toEqual([
      { source: '/agencies/njt-bus', destination: '/agencies/njt', permanent: true },
      { source: '/agencies/njt-bus/', destination: '/agencies/njt', permanent: true },
      { source: '/agencies/njt-rail', destination: '/agencies/njt', permanent: true },
      { source: '/agencies/njt-rail/', destination: '/agencies/njt', permanent: true },
    ]);
  });

  it('keeps hand-added /agencies/ redirects; a former slug replaces one for the same path', () => {
    const hand = { source: '/agencies/old-name', destination: '/agencies/new-name', permanent: true };
    const stale = { source: '/agencies/njt-bus', destination: '/agencies/somewhere-else', permanent: true };
    const area = { source: '/area/austin', destination: '/agencies/capmetro', permanent: true };
    const other = { source: '/fares', destination: '/', permanent: true };
    expect(otherRedirects([hand, stale, area, other], { 'njt-bus': { slug: 'njt' } })).toEqual([hand, other]);
  });

  it('keeps the redirect of an area that loses its page, so old links still work', () => {
    const morgantown = [
      { source: '/area/morgantown', destination: '/agencies/mountain-line', permanent: true },
      { source: '/area/morgantown/', destination: '/agencies/mountain-line', permanent: true },
    ];
    // Morgantown lost its page and its redirect when WVU PRT was hidden; the earlier redirect stays.
    expect(mergeAreaRedirects(morgantown, [], new Set())).toEqual(morgantown);
    // An area that gains its own page drops the old redirect, and the rule's current one wins.
    expect(mergeAreaRedirects(morgantown, [], new Set(['morgantown']))).toEqual([]);
    const now = [{ source: '/area/morgantown', destination: '/agencies/other', permanent: true }];
    expect(mergeAreaRedirects(morgantown, now, new Set())).toEqual(now);
  });

  it('drops a one-agency area from the all-agencies regions list', () => {
    const index = buildAgencyIndexData(all, areas, null);
    expect(index.areas.map(a => a.slug)).not.toContain('austin');
    expect(index.areas.map(a => a.slug)).toContain('san-jose');
  });
});
