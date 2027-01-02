// CIV-7362: a site deployed between an agency's merge and the release that holds its files must not list an agency it can't load.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { awaitingFirstRelease, withoutAgencies } from '../../shared/awaitingFirstRelease';
import listed from '../../shared/data/awaiting-first-release.json';
import { AGENCY_PAGE_DATA } from '../../shared/agencyPagesData';

describe('an agency waiting for its first data release', () => {
  it('waits until a published release gives it its page', () => {
    expect(awaitingFirstRelease([{ slug: 'ttc' }], ['siskiyou', 'ttc'])).toEqual(['siskiyou']);
    expect(awaitingFirstRelease([{ slug: 'ttc' }, { slug: 'siskiyou' }], ['siskiyou'])).toEqual([]);
  });
  it('leaves the site\'s catalog, and the count follows', () => {
    const catalog = { mode: 'public', agencyCount: 2, agencies: [{ slug: 'ttc', name: 'TTC' }, { slug: 'siskiyou', name: 'Siskiyou' }] };
    expect(withoutAgencies(catalog, new Set(['siskiyou']))).toEqual({ mode: 'public', agencyCount: 1, agencies: [{ slug: 'ttc', name: 'TTC' }] });
    const feeds = ['exo', 'exo-laurentides', 'exo-sainte-julie'].map(slug => ({ slug, parentAgency: 'exo' }));
    expect(withoutAgencies({ agencyCount: 1, agencies: feeds }, new Set(['exo-sainte-julie'])).agencyCount).toBe(1);
  });
  it('is left out by both site builds, before vite copies the catalogs, and never by the map update', () => {
    const scripts = (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts;
    for (const name of ['build', 'build:vercel']) expect(scripts[name], name).toMatch(/npm run build:hide-awaiting-release && vite build/);
    expect(scripts['build:agency-data']).not.toContain('hide-awaiting-release');
    for (const flow of ['refresh-feeds', 'rebuild-release', 'publish-built-release', 'publish-pending-release']) expect(readFileSync(`.github/workflows/${flow}.yml`, 'utf8'), flow).not.toMatch(/hide-awaiting-release|npm run build(:vercel)?\s*$/m);
    expect(readFileSync('.vercelignore', 'utf8')).toContain('!scripts/build/hide-awaiting-release.ts');
  });
  it('is never one the map already shows: a listed agency with a page is ignored', () => {
    const pages = new Set(AGENCY_PAGE_DATA.agencies.map(a => a.slug));
    for (const slug of awaitingFirstRelease(AGENCY_PAGE_DATA.agencies, listed as string[])) expect(pages.has(slug), slug).toBe(false);
  });
});
