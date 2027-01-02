import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agencyShows, agencyShowsOf, agencyShowsValueOf, agencyPreviewOnly, agencyShowsPublicly, agencyPagesWhere, type ShowsSetting } from '../../shared/agencyShows';
import { buildAgencyCatalog } from '../../shared/agencyCatalog';
import { isAgencyVisibleInBrowser } from '../../shared/agencyVisibility';
import { isProductionVisibleFeed } from '../../shared/feedAvailability';
import { buildAgencyIndex } from '../agencyIndex';
import { isBuiltIntoTiles } from '../pmtilesCoverage';
import { isAgencyLiveInProduction } from '../countryLaunchGate';
import { isReprocessTarget } from '../reprocessArgs';
import { countryForRegion } from '../../shared/regionCountry';
import { AGENCY_PAGE_DATA } from '../../shared/agencyPagesData';
import main from './fixtures/publicScheduleSets.json';

/**
 * CIV-4187, second commit (lives under pipeline/ because it imports pipeline code, which the deploy's tsc must not see, CIV-4296): the schedule places (map, agency pages, history, night, mcp) read the agency's one `shows`
 * setting instead of hiddenInProduction and betaOnly. Guards: (a) the old fields are gone from the configs and nothing
 * reads them; (b) the sets every public output is built from equal what the old fields gave (the fixture, captured before
 * the change); (c) History and Night list only the agencies the public map lists (Ryan, CIV-4187 Q1: "Take their History off
 * the public site").
 */
const REPO = join(import.meta.dirname, '../..');
type Entry = { slug: string; region?: string | null; shows?: ShowsSetting; staged?: boolean } & Record<string, unknown>;
const index = JSON.parse(readFileSync(join(REPO, 'public/data/index.json'), 'utf8')) as { agencies: Entry[] };
const slugs = (list: Entry[]) => list.map(a => a.slug);

describe('(a) the old fields are gone', () => {
  it('no agency config carries hiddenInProduction or betaOnly', () => {
    const dir = join(REPO, 'config/agencies');
    for (const f of readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'order.json')) {
      const config = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>;
      expect(config, f).not.toHaveProperty('hiddenInProduction');
      expect(config, f).not.toHaveProperty('betaOnly');
    }
  });
  it('no source reads them, but the catalog builder that writes them for an earlier browser build', () => {
    const OLD = /\b(hiddenInProduction|betaOnly)\b/;
    const ALLOWED = new Set(['shared/agencyCatalog.ts']);
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const name of readdirSync(join(REPO, dir))) {
        if (name === 'node_modules' || name === 'data' || name.startsWith('.')) continue;
        const rel = `${dir}/${name}`;
        if (statSync(join(REPO, rel)).isDirectory()) walk(rel, out);
        else if (/\.(ts|tsx|mjs)$/.test(name) && !/(\.test\.|__tests__)/.test(rel)) out.push(rel);
      }
      return out;
    };
    const files = ['shared', 'pipeline', 'mcp', 'scripts', 'src', 'api', 'local-api', 'workers'].filter(d => existsSync(join(REPO, d))).flatMap(d => walk(d));
    expect(files.filter(f => !ALLOWED.has(f) && OLD.test(readFileSync(join(REPO, f), 'utf8')))).toEqual([]);
  });
});

/** The agencies the fixture was captured with. One added since is held to (b2) until the fixture is refreshed on purpose. */
const known = new Set([...Object.keys(main.nonPublicMap), ...main.visibleDev, ...main.visiblePublic, ...main.visiblePreview]);
const captured = index.agencies.filter(a => known.has(a.slug));
const added = index.agencies.filter(a => !known.has(a.slug));

describe('(b) every public set equals what the old fields gave', () => {
  const pick = (f: (a: Entry) => boolean) => slugs(captured.filter(f));
  it('which agencies the map shows, by build', () => {
    expect(Object.fromEntries(captured.map(a => [a.slug, agencyShowsValueOf(a, 'map')]).filter(([, w]) => w !== 'public'))).toEqual(main.nonPublicMap);
    expect(pick(a => isAgencyVisibleInBrowser(a, { mode: 'public' }))).toEqual(main.visiblePublic);
    expect(pick(a => isAgencyVisibleInBrowser(a, { mode: 'preview' }))).toEqual(main.visiblePreview);
    expect(pick(a => isAgencyVisibleInBrowser(a, { mode: 'beta' }))).toEqual(main.visiblePreview);
    expect(pick(a => isAgencyVisibleInBrowser(a, { mode: 'dev' }))).toEqual(main.visibleDev);
  });
  it('the catalogs say hidden and beta-only in the old words for an earlier browser build', () => {
    for (const mode of ['public', 'preview', 'beta', 'dev'] as const) {
      for (const a of buildAgencyCatalog(index.agencies, mode).agencies as unknown as Array<Record<string, unknown> & { slug: string }>) {
        const word = agencyShowsValueOf(a, 'map');
        expect(a.hiddenInProduction === true, `${mode} ${a.slug}`).toBe(word !== 'public');
        expect(a.betaOnly === true, `${mode} ${a.slug}`).toBe(word === 'preview');
        expect(a, a.slug).not.toHaveProperty('shows');
      }
    }
  });
  it('the public agencies file, the hidden-routes list, feeds counted, tiles, launch gate and reprocess sets', () => {
    expect(buildAgencyIndex(captured as never).agencies.map(a => a.slug)).toEqual(main.feedAvailable.slice().sort((a, b) => a.localeCompare(b)));
    expect(pick(a => isProductionVisibleFeed(a))).toEqual(main.feedAvailable);
    expect(pick(a => isBuiltIntoTiles(a))).toEqual(main.builtIntoTiles);
    expect(pick(a => isAgencyLiveInProduction(a))).toEqual(main.liveInProduction);
    expect([...new Set(captured.filter(a => isAgencyLiveInProduction(a)).map(a => countryForRegion(a.region as string)).filter(Boolean))].sort()).toEqual(main.liveCountries);
    expect(pick(a => isReprocessTarget(a))).toEqual(main.reprocessDefault);
    expect(pick(a => isReprocessTarget(a, { includeHidden: true }))).toEqual(main.reprocessIncludeHidden);
  });
  it('the agency page lists for the public and the beta builds, and the MCP catalog', () => {
    const pages = (betaBuild: boolean) => AGENCY_PAGE_DATA.agencies.filter(a => known.has(a.slug) && agencyShowsOf(a, 'agencyPages', agencyPagesWhere(betaBuild))).map(a => a.slug);
    // CIV-7361, CIV-7362: a newly public agency gets its page from the first release that holds it, so it may be missing until then. Take a name out once it has one.
    const awaitingFirstRelease = ['siskiyou', 'exo-sainte-julie', 'exo-sorel-varennes', 'transcollines'].filter(slug => !AGENCY_PAGE_DATA.agencies.some(a => a.slug === slug));
    const due = (list: string[]) => list.filter(slug => !awaitingFirstRelease.includes(slug));
    expect(pages(false)).toEqual(due(main.agencyPagesPublic));
    expect(pages(true)).toEqual(due(main.agencyPagesBeta));
    expect(pick(a => agencyShows(a.slug, 'map', 'public'))).toEqual(main.mcpAgencies); // the MCP stores' catalog is the public map's agencies; which of them it answers for is the mcp setting (mcpRedistribution.test.ts)
  });
});

describe('(b2) an agency added since the fixture was captured stays off everything public', () => {
  it('not on the public map, feeds counted, tiles, launch gate, agency pages or the MCP; refresh the fixture on purpose to publish one', () => {
    const publicPages = new Set(AGENCY_PAGE_DATA.agencies.filter(a => agencyShowsOf(a, 'agencyPages', agencyPagesWhere(false))).map(a => a.slug));
    for (const a of added) {
      expect(agencyShowsValueOf(a, 'map'), a.slug).not.toBe('public');
      expect(isAgencyVisibleInBrowser(a, { mode: 'public' }), a.slug).toBe(false);
      expect(agencyShows(a.slug, 'map', 'public'), a.slug).toBe(false);
      expect(isProductionVisibleFeed(a), a.slug).toBe(false);
      expect(isBuiltIntoTiles(a), a.slug).toBe(false);
      expect(isAgencyLiveInProduction(a), a.slug).toBe(false);
      expect(publicPages.has(a.slug), a.slug).toBe(false);
    }
  });
  it('a preview-only agency loads from the beta bucket; a hidden-on-the-Mac one is not preview-only', () => {
    expect(agencyPreviewOnly({ slug: 'metz' })).toBe(true);
    expect(agencyPreviewOnly({ slug: 'albi' })).toBe(false);
    expect(agencyShowsPublicly({ slug: 'albi' })).toBe(false);
    expect(agencyShowsPublicly({ slug: 'metz' })).toBe(false);
    expect(agencyShowsPublicly({ slug: 'albi', staged: false })).toBe(false);
    expect(agencyShowsPublicly({ slug: 'ttc', staged: true })).toBe(false);
  });
});

describe('(c) History and Night list only what the public map lists (CIV-4187 Q1)', () => {
  it('an agency hidden from the public map is hidden from public History and Night too; every public one stays', () => {
    const hidden = index.agencies.filter(a => !agencyShows(a.slug, 'map', 'public'));
    expect(hidden.length).toBeGreaterThan(100);
    for (const a of index.agencies) {
      const onMap = agencyShows(a.slug, 'map', 'public');
      expect(agencyShows(a.slug, 'history', 'public'), a.slug).toBe(onMap);
      expect(agencyShows(a.slug, 'night', 'public'), a.slug).toBe(onMap);
    }
  });
});
