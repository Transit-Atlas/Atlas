import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import summaries from './data/agency-pages.json';
import coverage from './data/atlas-coverage.json';
import { agencyIndexDescription, atlasCoverage, atlasCoverageBySite, buildAgencyIndexData, listedAgencyCount, listedAgencyPages } from './agencyIndex';
import { ATLAS_COVERAGE, coverageAgenciesText, coverageCountriesText } from './atlasCoverage';
import { agencyCount } from './agencyGroups';
import { buildAgencyCatalog } from './agencyCatalog';
import { agencyPageSummaries } from './agencyPagesData';
import { BETA_BUILD } from './config';
import { countText } from './numberText';
import type { AgencyPageSummary } from './agencyPages';

// CIV-7917: the coverage file counts what was listed on the day it was built. An agency leaves the list 90 days after its schedule ends, which can fall
// between two map updates, so today's clock would fail this with nothing wrong. Hoisted: agencyPagesData makes its list as it is imported.
await vi.hoisted(async () => {
  const { readFileSync: read } = await import('node:fs');
  vi.stubEnv('ATLAS_RUN_AT', JSON.parse(read('shared/data/agency-pages.json', 'utf8')).generatedAt);
});
afterAll(() => { vi.unstubAllEnvs(); });

const agencies = (summaries as unknown as { agencies: AgencyPageSummary[] }).agencies;
const ROOT = resolve(__dirname, '..');

describe('what Atlas covers (CIV-1724)', () => {
  it('the committed coverage file matches the committed agency page summaries', () => {
    // build-agency-page-summaries writes both; a regeneration that skips this file fails here instead of shipping a stale count.
    expect(coverage).toEqual(atlasCoverageBySite(agencies));
  });

  it('counts what the agencies index lists', () => {
    expect(coverage.public.agencies).toBe(buildAgencyIndexData(listedAgencyPages(agencies, 'public'), [], null).agencyCount);
  });

  it("the Agencies page count is agencyCount, the count the MCP's list_agencies gives (#2070)", () => {
    // list_agencies counts its catalog with agencyCount (mcp/store.test.ts); the page must count the same way.
    // Both files here come from one build step, so this can't fail on a bot run that regenerates them.
    expect(coverage.public.agencies).toBe(agencyCount(listedAgencyPages(agencies, 'public')));
    expect(coverage.public.agencies).toBe(listedAgencyCount(agencies, 'public'));
  });

  it('every surface gives the shared listed count on the same data (CIV-5843)', () => {
    // The one definition: listedAgencyPages (public-filtered, long-ended agencies left out, CIV-4830), a parent once.
    // The index page, its description, the coverage file, ATLAS_COVERAGE (the For Planners / For Researchers / home / product
    // prose) and coverageAgenciesText must all give that count on the committed summaries; the MCP's list_agencies gives
    // agencyCount on its catalog (mcp/store.test.ts) and its totals read this coverage file, and the browser catalog counts
    // with agencyCount too (below, on its own feed-list domain).
    const where = BETA_BUILD ? 'preview' : 'public';
    const shared = listedAgencyCount(agencies, where);
    const index = buildAgencyIndexData(agencyPageSummaries(), [], null);
    expect(index.agencyCount).toBe(shared);
    expect(agencyIndexDescription(index)).toContain(`${countText(shared)} transit`);
    expect((BETA_BUILD ? coverage.beta : coverage.public).agencies).toBe(shared);
    expect(ATLAS_COVERAGE.agencies).toBe(shared);
    expect(coverageAgenciesText()).toBe(countText(shared));
    expect(atlasCoverage(listedAgencyPages(agencies, where)).agencies).toBe(shared);
  });

  it('the shared count groups parents once and leaves out preview-only and long-ended agencies (CIV-5843)', () => {
    const summary = (slug: string, extra: Partial<AgencyPageSummary> = {}): AgencyPageSummary =>
      ({ slug, name: slug, validThrough: '20991231', routeCount: 1, routes: [], span: null, ...extra }) as AgencyPageSummary;
    const feeds = [
      summary('nyct-subway', { parentAgency: 'mta-new-york' }),
      summary('nyct-bus', { parentAgency: 'mta-new-york' }),
      summary('ttc'),
      summary('metz', { shows: 'preview' }),
      summary('ended', { validThrough: '20200101' }),
    ];
    expect(listedAgencyCount(feeds, 'public')).toBe(2);
    expect(listedAgencyCount(feeds, 'preview')).toBe(3);
    // The catalog counts its own (map-visible) feeds with the same grouped agencyCount, never the feed count.
    const catalogFeeds = feeds.filter(a => a.slug !== 'ended').map(a => ({ slug: a.slug, name: a.name, center: [1, 2] as [number, number], ...(a.parentAgency ? { parentAgency: a.parentAgency } : {}), ...(a.shows ? { shows: a.shows } : {}) }));
    expect(buildAgencyCatalog(catalogFeeds, 'public').agencyCount).toBe(agencyCount(catalogFeeds.filter(a => a.slug !== 'metz')));
  });

  it('reads as prose', () => {
    expect(coverageAgenciesText({ agencies: 532, countries: [] })).toBe('532');
    expect(coverageAgenciesText({ agencies: 1238, countries: [] })).toBe('1,238');
    expect(coverageCountriesText({ agencies: 1, countries: ['Canada', 'United States'] })).toBe('Canada and the US');
    expect(coverageCountriesText({ agencies: 1, countries: ['Canada', 'France', 'United States'] })).toBe('Canada, France and the US');
  });

  it('no page types the agency count by hand', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
      const p = join(dir, e.name);
      if (e.isDirectory()) return e.name === '__tests__' || e.name === 'data' ? [] : files(p);
      return /\.(tsx?|mjs|html)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
    });
    const typed = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'shared')), ...files(join(ROOT, 'api'))]
      .filter(f => /\b(covers|about|over|nearly|almost|more than) [0-9][0-9,]* (transit )?agencies\b/i.test(readFileSync(f, 'utf8')))
      .map(f => relative(ROOT, f));
    expect(typed, 'use coverageAgenciesText() from shared/atlasCoverage.ts').toEqual([]);
  });
});
