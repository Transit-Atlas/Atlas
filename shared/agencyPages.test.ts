import { describe, expect, it, vi } from 'vitest';
import {
  agencyIntroSentence, agencyMention, agencyTitle, sharedOfficialNames, agencySpansArea, namesList, agencyBreadcrumbs, agencyDatesText, agencyLeadSentence, agencyMapHref, agencyPageDescription, agencyPageH1, agencyPageJsonLd, hasMiddayService,
  agencyPageData, agencyPageWords, agencyPagePath, agencyPageTitle, agencyStats, bandCounts, nearbyAgencies, resolveAgencySeo, trimRedundantCity,
  type AgencyPageRoute, type AgencyPageSummary, bestRoute, modesText, listingEndedNotice, listingEndHasPassed, rushHourOnlyAgency, noMiddayServiceAgency,
} from './agencyPages';
import { agencyTodayYmd } from './feedAvailability';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AGENCY_PAGE_DATA, agencyPageSummaries, getAgencyPageSummary } from './agencyPagesData';
import { PARENT_AGENCIES, parentAgencyPageData } from './parentAgencies';

const r = (name: string, mode: number, midday: number | null, am = midday, pm = midday): AgencyPageRoute => ({ name, longName: `${name} St`, mode, midday, am, pm, evening: null, overnight: null });

const TTC: AgencyPageSummary = {
  slug: 'ttc', name: 'Toronto Transit Commission', displayName: 'TTC (Toronto)', city: 'Toronto', region: 'Ontario', country: 'Canada',
  center: [43.7187, -79.4077], bbox: [43.25, -79.88, 44.05, -78.88], websiteUrl: 'https://www.ttc.ca',
  routeCount: 5, span: { first: 5, last: 25 }, lastRefreshedAt: '2026-08-27',
  routes: [r('1', 1, 4, 5, 6), r('2', 1, 20), r('5', 3, 12, 10, 20), r('6', 3, 30), r('7', 3, null)],
};

describe('agency page text', () => {
  it('uses the agreed title and H1', () => {
    expect(agencyPageTitle(TTC)).toBe('TTC Frequency: How Often Routes Run | Atlas');
    expect(agencyPageH1(TTC)).toBe('Toronto Transit Commission');
    expect(agencyPageH1({ name: 'Hamilton Street Railway' })).toBe('Hamilton Street Railway');
    expect(agencyPageH1({ name: 'University of Michigan Transit Services (Ann Arbor)' })).toBe('University of Michigan Transit Services');
    // #1245: the heading is the card's title, never the registry form with its bracket.
    expect(agencyPageH1({ name: 'Montgomery Transit (The M)' })).toBe(agencyTitle({ name: 'Montgomery Transit (The M)' }));
    expect(agencyPageH1({ name: 'Montgomery Transit (The M)' })).not.toContain('(');
    expect(agencyPageH1({ name: 'GO Transit' })).toBe('GO Transit');
  });

  it('writes a standalone lead sentence from the route numbers', () => {
    expect(agencyLeadSentence(TTC)).toBe('5 weekday routes.');
    expect(agencyPageDescription(TTC)).toContain('5 weekday routes');
    expect(agencyLeadSentence(TTC)).not.toMatch(/frequent|15 min/i);
  });

  it('counts routes and groups them by mode', () => {
    const s = agencyStats(TTC);
    expect(s.totalRoutes).toBe(5);
    expect(s.byMode.map(m => [m.label, m.routes.length])).toEqual([['Subway/Metro', 2], ['Bus', 3]]);
  });

  it('picks the route with the shortest midday headway, ignoring missing values', () => {
    expect(bestRoute(TTC.routes)?.route.name).toBe('1');
    expect(bestRoute(TTC.routes)?.headway).toBe(4);
    expect(bestRoute([r('x', 3, null)])).toBeNull();
    expect(bestRoute([r('x', 3, 8), r('y', 3, 8)])?.route.name).toBe('x');
  });

  it('writes the modes line', () => {
    expect(modesText([{ label: 'Subway/Metro', routes: 3 }, { label: 'Light rail', routes: 2 }, { label: 'Bus', routes: 209 }])).toBe('3 subway/metro · 2 light rail · 209 bus');
    expect(modesText([{ label: 'Light rail', routes: 6 }, { label: 'Bus', routes: 1287 }], ', ')).toBe('6 light rail, 1,287 bus');
    expect(modesText([])).toBe('');
  });

  it('links to the map with only this agency on and the agency area in view', () => {
    const href = agencyMapHref(TTC);
    const q = new URLSearchParams(href.slice(2));
    expect(href.startsWith('/?')).toBe(true);
    expect(q.get('agencies')).toBe('ttc');
    // #1570: the map opens with the agency's card.
    expect(q.get('operator')).toBe('ttc');
    // A parent page turns its members on together and opens no card.
    expect(new URLSearchParams(agencyMapHref(TTC, ['ttc', 'go']).slice(2)).get('operator')).toBeNull();
    expect(q.get('lat')).toBe('43.7187');
    expect(Number(q.get('z'))).toBeGreaterThanOrEqual(7);
  });

});

describe('breadcrumbs and nearby agencies', () => {
  it('runs Atlas, country, region, primary city, agency', () => {
    expect(agencyBreadcrumbs(TTC).map(c => c.name)).toEqual(['Atlas', 'Canada', 'Ontario', 'Toronto', 'TTC (Toronto)']);
    expect(agencyBreadcrumbs({ ...TTC, city: 'Ontario' }).map(c => c.name)).toEqual(['Atlas', 'Canada', 'Ontario', 'TTC (Toronto)']);
  });

  it('lists same-region agencies nearest first, never itself or another region', () => {
    const mk = (slug: string, region: string, lat: number): AgencyPageSummary => ({ ...TTC, slug, displayName: slug, region, center: [lat, -79.4] });
    const all = [TTC, mk('near', 'Ontario', 43.8), mk('far', 'Ontario', 45), mk('other', 'Quebec', 43.72)];
    expect(nearbyAgencies(TTC, all).map(a => a.slug)).toEqual(['near', 'far']);
  });
});

describe('head and structured data', () => {
  it('has a self-referencing canonical and noindex outside public', () => {
    const beta = resolveAgencySeo(TTC, { mode: 'beta' });
    expect(beta.canonicalUrl).toBe('https://www.transitatlas.fyi/agencies/ttc');
    expect(beta.noindex).toBe(true);
    expect(beta.title.startsWith('[Beta] ')).toBe(true);
    expect(resolveAgencySeo(TTC, { mode: 'public' }).noindex).toBe(false);
    expect(agencyPagePath('ttc')).toBe('/agencies/ttc');
  });

  it('emits Organization, BreadcrumbList and Dataset, and no FAQ', () => {
    const ld = agencyPageJsonLd(TTC, 'https://www.transitatlas.fyi/agencies/ttc', 'https://www.transitatlas.fyi') as { '@graph': Array<Record<string, unknown>> };
    expect(ld['@graph'].map(n => n['@type'])).toEqual(['Organization', 'BreadcrumbList', 'Dataset']);
    expect(ld['@graph'][0].sameAs).toEqual(['https://www.ttc.ca']);
    expect(ld['@graph'][0].areaServed).toEqual({ '@type': 'Place', name: 'Toronto, Ontario, Canada' });
    expect(ld['@graph'][2].dateModified).toBe('2026-08-27');
    expect(JSON.stringify(ld)).not.toContain('FAQ');
  });

  it('names a statewide place once when the city is the state itself (#1130)', () => {
    const statewide = { ...TTC, city: 'Colorado', region: 'Colorado', country: 'United States' };
    const ld = agencyPageJsonLd(statewide, 'https://x/agencies/a', 'https://x') as { '@graph': Array<Record<string, unknown>> };
    expect(ld['@graph'][0].areaServed).toEqual({ '@type': 'Place', name: 'Colorado, United States' });
  });
});

describe('committed summary data', () => {
  it('has a page for each listed agency, each with every field the page needs', () => {
    const all = agencyPageSummaries();
    expect(all.length).toBeGreaterThan(0);
    for (const a of all) {
      expect(a.displayName, a.slug).toBeTruthy();
      expect(a.city, a.slug).toBeTruthy();
      expect(a.routes.length, a.slug).toBe(a.routeCount);
      expect(getAgencyPageSummary(a.slug)).toBe(a);
    }
  });
});

describe('trimRedundantCity', () => {
  it('drops a bracket the name already holds and keeps a useful one', () => {
    expect(trimRedundantCity('Halifax Transit (Halifax)')).toBe('Halifax Transit');
    expect(trimRedundantCity('ABQ RIDE (Albuquerque)')).toBe('ABQ RIDE (Albuquerque)');
    expect(trimRedundantCity('Barrie Transit')).toBe('Barrie Transit');
  });
});

describe('dates', () => {
  it('names each date for what it is', () => {
    const lead = "Based on the agency’s published schedule.";
    expect(agencyDatesText({ lastRefreshedAt: '2026-08-27', validThrough: '20261031' }, '2026-10-13T06:34:30.913Z', '20261013'))
      .toBe(`${lead} This schedule was added on Aug 27, 2026 and covers service until Oct 31, 2026. This page was last updated Oct 13, 2026.`);
    expect(agencyDatesText({ lastRefreshedAt: null, validThrough: null }, null, '20261013')).toBe(lead);
    expect(agencyDatesText({ lastRefreshedAt: '2026-08-27', validThrough: null }, '2026-10-13', '20261013')).toBe(`${lead} This schedule was added on Aug 27, 2026. This page was last updated Oct 13, 2026.`);
    expect(agencyDatesText({ lastRefreshedAt: null, validThrough: '20261031' }, null, '20261013')).toBe(`${lead} This schedule covers service until Oct 31, 2026.`);
  });

  it('says plainly when the timetable has ended', () => {
    expect(agencyDatesText({ lastRefreshedAt: '2026-01-05', validThrough: '20260901' }, '2026-10-13T00:00:00Z', '20261013'))
      .toBe("Based on the agency’s published schedule. This schedule ended on Sep 1, 2026; the agency hasn’t published a newer one yet. This page was last updated Oct 13, 2026.");
  });

  it('doesn’t say the agency has published nothing newer once our check has seen a newer file (CIV-7925)', () => {
    const kansasCity = { lastRefreshedAt: '2026-12-28', validThrough: '20270102' };
    const text = (seen?: boolean) => agencyDatesText({ ...kansasCity, ...(seen ? { mayHaveNewerFile: true } : {}) }, '2026-12-28T00:00:00Z', '20270103');
    expect(text(true)).toBe('Based on the agency’s published schedule. This schedule ended on Jan 2, 2027. This page was last updated Dec 28, 2026.');
    // None seen, and an agency the check has never run for (no field either way): today's words.
    expect(text()).toContain('This schedule ended on Jan 2, 2027; the agency hasn’t published a newer one yet.');
    // Before it ends the sentence is the same with or without a newer file.
    expect(agencyDatesText({ ...kansasCity, mayHaveNewerFile: true }, '2026-12-28T00:00:00Z', '20270102')).toBe(agencyDatesText(kansasCity, '2026-12-28T00:00:00Z', '20270102'));
  });

  it('ends on the map’s date: the day after the last day, in the agency’s own time zone (#1229)', () => {
    // LA Metro: the rail feed's Oct 31 ends the page's schedule, as on the map.
    const lacmta = { lastRefreshedAt: '2026-10-19', validThrough: '20261031', timezone: 'America/Los_Angeles' };
    expect(agencyDatesText(lacmta, '2026-10-27', '20261031')).toContain('This schedule was added on Oct 19, 2026 and covers service until Oct 31, 2026.');
    expect(agencyDatesText(lacmta, '2026-10-27', '20261101')).toContain('This schedule ended on Oct 31, 2026;');
    // No date passed: the agency's own date. 06:59 UTC Nov 1 is still Oct 31 in Los Angeles.
    vi.useFakeTimers({ now: new Date('2026-11-01T06:59:00Z') });
    try {
      expect(agencyDatesText(lacmta, '2026-10-27')).toContain('covers service until Oct 31, 2026.');
      vi.setSystemTime(new Date('2026-11-01T07:01:00Z'));
      expect(agencyDatesText(lacmta, '2026-10-27')).toContain('This schedule ended on Oct 31, 2026;');
    } finally {
      vi.useRealTimers();
    }
  });

  it('N112: the agency page names the through date and the listing end (CIV-1055)', () => {
    const dutchess = { lastRefreshedAt: '2026-08-07', validThrough: '20270131', listingEndedOn: '20261028' };
    // Ryan: "ended is past but ends is upcoming".
    expect(agencyDatesText(dutchess, '2026-10-27', '20261027'))
      .toBe("Based on the agency’s published schedule. This schedule covers service until Jan 31, 2027, but most of its routes end Oct 28, 2026. This page was last updated Oct 27, 2026.");
    expect(agencyDatesText(dutchess, '2026-10-27', '20261028')).toContain('This schedule covers service until Jan 31, 2027, but most of its routes ended Oct 28, 2026.');
    expect(agencyDatesText(dutchess, '2026-10-27', '20261103')).toContain('but most of its routes ended Oct 28, 2026.');
    // No through date: N25 as on the cards.
    expect(agencyDatesText({ ...dutchess, validThrough: null }, '2026-10-27', '20261027'))
      .toContain("This agency’s scheduled service for most routes ends Oct 28, 2026, and they haven’t released updated data.");
    expect(agencyDatesText({ ...dutchess, validThrough: null }, '2026-10-27', '20261028')).toContain('for most routes ended Oct 28, 2026,');
    // An ended timetable says more, so it wins.
    expect(agencyDatesText({ lastRefreshedAt: '2026-01-05', validThrough: '20260901', listingEndedOn: '20260814' }, '2026-10-13', '20261013'))
      .toContain('This schedule ended on Sep 1, 2026');
  });

  it('N25: switches tense on the agency-local listing-end date', () => {
    expect(listingEndHasPassed('20261028', '20261027')).toBe(false);
    expect(listingEndHasPassed('20261028', '20261028')).toBe(true);
    expect(listingEndedNotice('Oct 28, 2026', false)).toBe("This agency’s scheduled service for most routes ends Oct 28, 2026, and they haven’t released updated data.");
    expect(listingEndedNotice('Oct 28, 2026', true)).toBe("This agency’s scheduled service for most routes ended Oct 28, 2026, and they haven’t released updated data.");
    // Agency-local: 11 PM Oct 27 in New York is already Oct 28 in UTC, but still "ends".
    expect(listingEndHasPassed('20261028', agencyTodayYmd({ timezone: 'America/New_York' }, new Date('2026-10-28T03:00:00Z')))).toBe(false);
  });

  it('names agencies through agencyNames, never with a raw bracket (#1245)', () => {
    expect(agencyTitle({ name: 'University of Michigan Transit Services (Ann Arbor)' })).toBe('University of Michigan Transit Services');
    expect(agencyTitle({ name: 'ABQ RIDE (Albuquerque)' })).toBe('ABQ RIDE');
    expect(agencyTitle({ name: 'Toronto Transit Commission' })).toBe('Toronto Transit Commission');
    expect(agencyMention({ name: 'Toronto Transit Commission' })).toBe('TTC');
    expect(agencyMention({ name: 'San Francisco Municipal Transportation Agency (SFMTA - Muni)' })).toBe('Muni');
    expect(agencyMention({ name: 'Capital Metro (Austin)' })).toBe('Capital Metro');
  });

  it('keeps the place of agencies that share an official name (#1245)', () => {
    const shared = sharedOfficialNames([{ name: 'BC Transit (Kelowna)' }, { name: 'BC Transit (Victoria)' }, { name: 'MiWay (Mississauga)' }]);
    expect([...shared]).toEqual(['BC Transit']);
    expect(agencyTitle({ name: 'BC Transit (Kelowna)' }, shared)).toBe('BC Transit · Kelowna');
    expect(agencyTitle({ name: 'MiWay (Mississauga)' }, shared)).toBe('MiWay');
  });
});

describe('agencyIntroSentence', () => {
  const base = { name: 'Hamilton Street Railway', city: 'Hamilton', stops: 1980 };
  const rs = (...mids: Array<[number, number | null]>) => mids.map(([mode, h], i) => r(`R${i}`, mode, h));
  const conns = (...names: string[]) => names.map(name => ({ name }));

  it('names routes, place, stops and the first three connections', () => {
    expect(agencyIntroSentence({ ...base, routes: rs([3, 10], [3, 12]) }, 'Hamilton', conns('GO Transit', 'Burlington Transit')))
      .toBe('The Hamilton Street Railway operates 2 routes in Hamilton with 1,980 stops and connects with GO Transit and Burlington Transit.');
    expect(agencyIntroSentence({ ...base, routes: rs([3, 10]) }, 'Hamilton', conns('A', 'B', 'C', 'D', 'E')))
      .toBe('The Hamilton Street Railway operates 1 route in Hamilton with 1,980 stops and connects with A, B, C and 2 other agencies.');
    expect(agencyIntroSentence({ ...base, routes: rs([3, 10]) }, 'Hamilton', conns('A', 'B', 'C', 'D'))).toContain('A, B, C and 1 other agency.');
  });

  it('adds the mode split only with more than one mode', () => {
    const modes = [{ label: 'Subway/Metro', routes: 3 }, { label: 'Light rail', routes: 2 }, { label: 'Bus', routes: 209 }];
    expect(agencyIntroSentence({ ...base, routes: rs([3, 10]) }, 'Toronto', [], modes)).toBe('The Hamilton Street Railway operates 1 route (3 subway/metro, 2 light rail, 209 bus) in Toronto with 1,980 stops.');
    expect(agencyIntroSentence({ ...base, routes: rs([3, 10]) }, 'Toronto', [], [{ label: 'Bus', routes: 1 }])).not.toContain('(');
  });

  it('drops the connects-with clause and the stops when there are none', () => {
    expect(agencyIntroSentence({ ...base, routes: rs([3, 10]) }, 'Hamilton')).toBe('The Hamilton Street Railway operates 1 route in Hamilton with 1,980 stops.');
    expect(agencyIntroSentence({ ...base, stops: undefined, routes: rs([3, 10]) }, 'the Bay Area')).toBe('The Hamilton Street Railway operates 1 route in the Bay Area.');
    expect(agencyIntroSentence({ ...base, routes: [] }, 'Hamilton')).toBe('The Hamilton Street Railway has no weekday routes in the data.');
  });

  // CIV-6177: nothing runs until a later day (Telluride's Galloping Goose): the page says when it's back, until that day comes.
  it('an agency that has stopped for a while says when it is back', () => {
    const on = (today: string, resumesOn?: string) => agencyIntroSentence({ ...base, routes: [], resumesOn }, 'Hamilton', [], [], undefined, undefined, today);
    const plain = 'The Hamilton Street Railway has no weekday routes in the data.';
    expect(on('20261224', '20270110')).toBe('The Hamilton Street Railway isn’t running until January 10.');
    expect(on('20270109', '20270110')).toContain('until January 10.');
    expect(on('20270110', '20270110')).toBe(plain);
    expect(on('20270201', '20270110')).toBe(plain);
    expect(on('20261224')).toBe(plain);
  });

  it('by its common name where it has one: the town has not stopped, its bus has', () => {
    const a = { name: 'Town of Telluride (Galloping Goose)', commonName: 'Galloping Goose', city: 'Telluride', routes: [], resumesOn: '20270110' };
    expect(agencyIntroSentence(a, 'Telluride', [], [], undefined, undefined, '20261224')).toBe('Galloping Goose isn’t running until January 10.');
    expect(agencyIntroSentence(a, 'Telluride', [], [], undefined, undefined, '20270110')).toBe('Town of Telluride has no weekday routes in the data.');
  });

  it('a page not rebuilt since drops that sentence, in its description too, on the day service is back', () => {
    const plain = 'The Hamilton Street Railway has no weekday routes in the data.';
    const stopped = { ...TTC, ...base, routes: [], routeCount: 0, connections: [], resumesOn: '29990110' };
    const data = agencyPageData(stopped, [stopped]);
    const sentence = 'The Hamilton Street Railway isn’t running until January 10.';
    expect(agencyPageWords(data, '29990109')).toEqual({ intro: sentence, description: sentence });
    expect(agencyPageWords(data, '29990110')).toEqual({ intro: plain, description: plain });
    const open = agencyPageData({ ...stopped, resumesOn: undefined }, [stopped]);
    expect(open.onceBack).toBeUndefined();
    expect(agencyPageWords(open, '29990110').intro).toBe(plain);
  });

  it('lists names', () => {
    expect(namesList(['A'])).toBe('A');
    expect(namesList(['A', 'B', 'C'])).toBe('A, B and C');
  });

  it('uses the area name when the agency covers most of the area', () => {
    const area: [number, number, number, number] = [43, -80, 44.5, -78.4];
    expect(agencySpansArea([43.1, -80.2, 44.4, -78.5], area)).toBe(true);
    expect(agencySpansArea([43.5, -79.6, 43.9, -79.1], area)).toBe(false);
    expect(agencySpansArea(undefined, area)).toBe(false);
  });
});

describe('agency summary pieces', () => {
  it('puts each route in one weekday-midday frequency band', () => {
    expect(bandCounts([{ midday: 10 }, { midday: 12 }, { midday: 15 }, { midday: 20 }, { midday: 30 }, { midday: 45 }, { midday: 90 }, { midday: null }])).toEqual([1, 2, 1, 1, 1, 1, 1]);
    expect(bandCounts([])).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('beta-only agencies', () => {
  it('keeps a preview-only connection (metz) only on beta-capable builds', async () => {
    const { BETA_BUILD } = await import('./config');
    const a = { ...TTC, connections: [{ slug: 'metz', name: 'Le Met', routes: ['1'] }, { slug: 'hsr', name: 'HSR', routes: ['2'] }] };
    const names = agencyPageData(a, [a], null).connections.map(c => c.slug);
    expect(names).toEqual(BETA_BUILD ? ['metz', 'hsr'] : ['hsr']);
  });
});

describe('hasMiddayService', () => {
  it('is true with one route that has a midday cadence, false when none do', () => {
    expect(hasMiddayService({ routes: [r('1', 3, null), r('2', 3, 20)] })).toBe(true);
    expect(hasMiddayService({ routes: [r('1', 3, null)] })).toBe(false);
    expect(hasMiddayService({ routes: [] })).toBe(false);
  });
});

describe('agency page search titles (#1291)', () => {
  const all = agencyPageSummaries();
  const pages = [
    ...all.map(a => agencyPageData(a, all)),
    ...PARENT_AGENCIES.map(p => parentAgencyPageData(p, all, null)!),
  ];
  const titleOf = (path: string) => {
    const d = pages.find(x => x.path === path)!;
    return resolveAgencySeo(d.agency, { mode: 'public', path: d.path, pageTitle: d.pageTitle }).title;
  };

  it('no two agency pages share a search title', () => {
    const titles = pages.map(d => resolveAgencySeo(d.agency, { mode: 'public', path: d.path, pageTitle: d.pageTitle }).title);
    expect(titles.filter((t, i) => titles.indexOf(t) !== i)).toEqual([]);
  });

  it('adds what tells same-named agencies apart, and leaves a one-of-a-kind name alone', () => {
    expect(titleOf('/agencies/nyct-bus-bronx')).toBe('MTA NYCT Bus (Bronx) Frequency: How Often Routes Run | Atlas');
    // The registry bracket is only the short name again, so the place tells them apart.
    // CIV-5338: both DARTs name the area that governs them (config displayArea), so the place is "Greater Dallas" / "Greater Des Moines".
    expect(titleOf('/agencies/dart')).toBe('DART (Greater Dallas) Frequency | Atlas');
    expect(titleOf('/agencies/des-moines')).toBe('DART (Greater Des Moines) Frequency | Atlas');
    expect(titleOf('/agencies/exo-trains')).toBe('exo (Trains) Frequency: How Often Routes Run | Atlas');
    expect(titleOf('/agencies/ttc')).toBe('TTC Frequency: How Often Routes Run | Atlas');
  });

  it('a parent keeps its own name; a member named like it says what it runs', () => {
    expect(titleOf('/agencies/exo')).toBe('exo Frequency: How Often Routes Run | Atlas');
    expect(titleOf('/agencies/bustang-interregional')).toBe('Bustang · Interregional Frequency | Atlas');
  });
});

describe('agency-pages.json carries each agency\'s hand-set area (CIV-5338 guard)', () => {
  // A config displayArea change reaches the page titles only when agency-pages.json is regenerated. Without this check the change
  // merged green and main broke later, when the bot's regeneration (#2372) brought "Greater Dallas" into the titles test.
  it('every agency with a config displayArea has it as its page place', () => {
    const dir = join(__dirname, '../config/agencies');
    const pages = new Map(AGENCY_PAGE_DATA.agencies.map(a => [a.slug, a]));
    const stale: string[] = [];
    for (const f of readdirSync(dir).filter(n => n.endsWith('.json'))) {
      const c = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { displayArea?: string } | unknown[];
      const slug = f.slice(0, -5);
      const page = pages.get(slug);
      if (Array.isArray(c) || !c.displayArea || !page) continue;
      if (page.city !== c.displayArea) stale.push(`${slug}: config "${c.displayArea}", agency-pages.json "${page.city}"`);
    }
    expect(stale, `agency-pages.json is behind config; regenerate it in the same change (scripts/build/build-agency-page-summaries.ts).`).toEqual([]);
  });
});

describe('#1521: breadcrumb markup passes Google\'s check', () => {
  it('links every step but the last: the country to its heading in the /agencies list, a city with no page left out', () => {
    const ld = agencyPageJsonLd(TTC, 'https://x/agencies/ttc', 'https://x') as { '@graph': Array<{ '@type': string; itemListElement?: Array<{ name: string; item?: string; position: number }> }> };
    const items = ld['@graph'].find(n => n['@type'] === 'BreadcrumbList')!.itemListElement!;
    expect(items.every(i => i.item)).toBe(true);
    expect(items.find(i => i.name === 'Canada')?.item).toBe('https://x/agencies#index-Canada');
    expect(items.find(i => i.name === 'Ontario')?.item).toBe('https://x/agencies#index-canada-ontario');
    expect(items.map(i => i.position)).toEqual(items.map((_, i) => i + 1));
  });
});

// CIV-1814 item 15 (Ryan "1"): area and state pages name agencies that run only at rush hour, such as VRE.
describe('rushHourOnlyAgency', () => {
  const route = (r: Partial<AgencyPageRoute>): AgencyPageRoute => ({ name: 'x', longName: null, mode: 2, midday: null, am: null, pm: null, evening: null, overnight: null, ...r });
  it('is an agency that runs only in the peaks', () => {
    // VRE: peak service only on both lines (its one 1 PM trip gives no midday reading).
    expect(rushHourOnlyAgency({ routes: [route({ am: 20, pm: 30 }), route({ am: 30, pm: 30 })] })).toBe(true);
  });
  it('is not an agency with midday service, evening trips or no trips at all', () => {
    expect(rushHourOnlyAgency({ routes: [route({ am: 20, midday: 60, pm: 30 })] })).toBe(false);
    expect(rushHourOnlyAgency({ routes: [route({ am: 20, pm: 30, limited: ['evening'] })] })).toBe(false);
    expect(rushHourOnlyAgency({ routes: [route({ am: 20, noRegular: ['midday'] })] })).toBe(false);
    // CIV-7749: VRE's two lines have a train or two at midday, ACE one still finishing its morning run.
    expect(rushHourOnlyAgency({ routes: [route({ am: 20, pm: 50, noRegular: ['midday'], fewTrips: ['midday'] })] })).toBe(true);
    expect(rushHourOnlyAgency({ routes: [] })).toBe(false);
  });

  it('every agency page links the website in its config, as a full address (CIV-6152: without https:// it opened a page of Atlas)', () => {
    const dir = join(__dirname, '../config/agencies');
    const pages = new Map(AGENCY_PAGE_DATA.agencies.map(a => [a.slug, a.websiteUrl]));
    const wrong = readdirSync(dir).filter(n => n.endsWith('.json')).flatMap(f => {
      const slug = f.slice(0, -5);
      const url = (JSON.parse(readFileSync(join(dir, f), 'utf8')) as { websiteUrl?: string }).websiteUrl;
      if (!url) return [];
      return [...(/^https?:\/\//i.test(url) ? [] : [`${slug}: "${url}" has no https://`]), ...(pages.has(slug) && pages.get(slug) !== url ? [`${slug}: agency-pages.json has "${pages.get(slug)}"`] : [])];
    });
    expect(wrong).toEqual([]);
  });

  it('describes no weekday frequency for an agency with no weekday routes (CIV-6154)', () => {
    const none = { ...TTC, routes: [], routeCount: 0, sat: true };
    const intro = agencyIntroSentence(none, 'Toronto');
    expect(agencyPageDescription(none, intro)).toBe(intro);
    const dataset = (a: typeof TTC, text?: string) => (agencyPageJsonLd(a, 'https://x/agencies/ttc', 'https://x', undefined, text) as { '@graph': Array<Record<string, unknown>> })['@graph'].find(n => n['@type'] === 'Dataset')!.description;
    expect(dataset(none, intro)).toBe(intro);
    expect(dataset(TTC)).toContain('Route-by-route frequency');
  });
});

// Agencies with a page but no regular midday service (and not rush-hour-only) are named in their own line on
// area and state pages, as rush-hour-only agencies are.
describe('noMiddayServiceAgency', () => {
  const route = (r: Partial<AgencyPageRoute>): AgencyPageRoute => ({ name: 'x', longName: null, mode: 3, midday: null, am: null, pm: null, evening: null, overnight: null, ...r });
  it('is an agency with routes but no midday cadence outside rush hour', () => {
    expect(noMiddayServiceAgency({ routes: [route({ evening: 60 })] })).toBe(true);
    expect(noMiddayServiceAgency({ routes: [route({ am: 45, evening: 60 }), route({ overnight: 90 })] })).toBe(true);
  });
  it('is not an agency with midday service, a rush-hour-only agency, or an agency with no routes', () => {
    expect(noMiddayServiceAgency({ routes: [route({ midday: 60 })] })).toBe(false);
    expect(noMiddayServiceAgency({ routes: [route({ am: 20, pm: 30 })] })).toBe(false);
    expect(noMiddayServiceAgency({ routes: [] })).toBe(false);
  });
});
