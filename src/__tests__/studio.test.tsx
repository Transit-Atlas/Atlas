import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STUDIO_DEFAULT_AGENCY, parseStudioPath, studioAgenciesFromFiles, studioAgencyFrom, studioLegacyLocation, studioPageFor, studioPageFrom, studioPath } from '../../shared/studioAgencies';
import { INTERNAL_NAV_LABEL, SITE_NAV_LABEL } from '../../shared/noticeCopy';

const flags = vi.hoisted(() => ({ studio: true }));
vi.mock('../../shared/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../shared/config')>();
  return { ...actual, FEATURES: new Proxy(actual.FEATURES, { get: (t, k) => (k === 'studio' || k === 'internal' ? flags.studio : (t as Record<string | symbol, unknown>)[k]) }) };
});

const { default: SiteHeader } = await import('../components/SiteHeader');

describe('Studio link in the header (CIV-1694)', () => {
  it('shows with the flag on and opens /studio', () => {
    flags.studio = true;
    render(<SiteHeader />);
    expect(screen.getByRole('link', { name: 'Studio' })).toHaveAttribute('href', '/studio');
  });

  it('sits first in the internal link bar, above the public links (CIV-1872, was after Docs in CIV-1745)', () => {
    flags.studio = true;
    render(<SiteHeader />);
    const internal = within(screen.getByRole('navigation', { name: INTERNAL_NAV_LABEL })).getAllByRole('link').map(l => l.textContent?.trim());
    expect(internal[0]).toBe('Studio');
    const publicLinks = within(screen.getByRole('navigation', { name: SITE_NAV_LABEL })).getAllByRole('link').map(l => l.textContent?.trim() ?? '');
    expect(publicLinks).not.toContain('Studio');
    expect(publicLinks.slice(-2)).toEqual(['Docs', expect.stringMatching(/Go to Atlas/)]);
  });

  it('is not there with the flag off', () => {
    flags.studio = false;
    render(<SiteHeader />);
    expect(screen.queryByRole('link', { name: 'Studio' })).toBeNull();
    flags.studio = true;
  });
});

describe('Studio agencies, from the built files (CIV-1806, CIV-1827)', () => {
  it('lists every agency with a Schedules file, Kingston first, and nothing typed by hand', () => {
    expect(studioAgenciesFromFiles(['rtd-denver-before-after.json', 'hamilton-before-after.json', 'kingston-before-after.json', 'kingston-vehicles.json', 'hamilton-vehicles.json']))
      .toEqual(['kingston', 'hamilton', 'rtd-denver']);
  });

  it('adds a newly built file to the menu with no code change; a buses file alone adds nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'studio-'));
    for (const f of ['kingston-before-after.json', 'hamilton-before-after.json', 'ttc-vehicles.json']) writeFileSync(join(dir, f), '{}');
    expect(studioAgenciesFromFiles(readdirSync(dir))).toEqual(['kingston', 'hamilton']);
    writeFileSync(join(dir, 'ttc-before-after.json'), '{}');
    expect(studioAgenciesFromFiles(readdirSync(dir))).toEqual(['kingston', 'hamilton', 'ttc']);
    rmSync(dir, { recursive: true });
  });

  it('opens the agency the address names, when Studio has it, and Kingston otherwise', () => {
    const list = ['kingston', 'hamilton', 'rtd-denver'];
    expect(studioAgencyFrom('hamilton', list)).toBe('hamilton');
    expect(studioAgencyFrom(null, list)).toBe('kingston');
    expect(studioAgencyFrom('ttc', list)).toBe('kingston');
    expect(studioAgencyFrom('ttc', ['hamilton'])).toBe('hamilton');
    // Before the list loads, the address as written.
    expect(studioAgencyFrom('rtd-denver', null)).toBe('rtd-denver');
    expect(studioAgencyFrom(null, null)).toBe(STUDIO_DEFAULT_AGENCY);
  });
});

describe('Studio pages (CIV-1828)', () => {
  it('opens Live unless the address asks for Fleet', () => {
    expect(studioPageFrom(null)).toBe('live');
    expect(studioPageFrom('fleet')).toBe('fleet');
    expect(studioPageFrom('schedules')).toBe('schedules');
    expect(studioPageFrom('changes')).toBe('live');
    expect(studioPageFrom('vehicles')).toBe('live');
  });

  it('one default for every page: the default agency where the page has it, else its first (CIV-1898)', () => {
    expect(studioAgencyFrom('kingston', ['ttc'])).toBe('ttc');
    expect(studioAgencyFrom(null, ['kingston', 'hamilton'])).toBe('kingston');
    expect(studioAgencyFrom(null, ['ttc', 'kingston'])).toBe('kingston');
    expect(studioAgencyFrom(null, ['ttc', 'hamilton'])).toBe('ttc');
  });
});

describe('Studio opens the page that has the address\'s agency (CIV-1828)', () => {
  const fleetAgencies = ['kingston', 'hamilton', 'rtd-denver'];
  const lists = { live: ['ttc'], fleet: fleetAgencies, schedules: fleetAgencies };
  it('never swaps the agency: RTD with no page opens Fleet, TTC opens Live', () => {
    expect(studioPageFor(null, 'rtd-denver', lists)).toBe('fleet');
    expect(studioPageFor(null, 'ttc', lists)).toBe('live');
  });
  it('keeps a named page, and opens the default page for no agency or one no page has', () => {
    expect(studioPageFor('live', 'rtd-denver', lists)).toBe('live');
    expect(studioPageFor(null, null, lists)).toBe('live');
    expect(studioPageFor(null, 'nowhere', lists)).toBe('live');
  });
  it('waits for the lists it needs before choosing', () => {
    expect(studioPageFor(null, 'rtd-denver', { live: null, fleet: null, schedules: null })).toBeNull();
    expect(studioPageFor(null, 'rtd-denver', { live: ['ttc'], fleet: null, schedules: null })).toBeNull();
    expect(studioPageFor(null, 'ttc', { live: ['ttc'], fleet: null, schedules: null })).toBe('live');
  });
});

describe('Studio path addresses (CIV-1924)', () => {
  it('reads /studio, a page, an agency and a route', () => {
    expect(parseStudioPath('/studio')).toEqual({ page: null, agency: null, route: null });
    expect(parseStudioPath('/studio/')).toEqual({ page: null, agency: null, route: null });
    expect(parseStudioPath('/studio/live/ttc/504')).toEqual({ page: 'live', agency: 'ttc', route: '504' });
    expect(parseStudioPath('/studio/fleet/kingston')).toEqual({ page: 'fleet', agency: 'kingston', route: null });
    expect(parseStudioPath('/studio/schedules/kingston')).toEqual({ page: 'schedules', agency: 'kingston', route: null });
    expect(parseStudioPath('/studio/fleet/kingston/A%2FB')).toEqual({ page: 'fleet', agency: 'kingston', route: 'A/B' });
  });

  it('leaves Studio\'s other pages and unknown addresses alone', () => {
    for (const p of ['/studio/coverage', '/studio/live/ttc/504/x', '/studio//ttc', '/', '/studios']) expect(parseStudioPath(p)).toBeNull();
  });

  it('writes the same addresses back', () => {
    expect(studioPath({ page: 'live', agency: 'ttc', route: '504' })).toBe('/studio/live/ttc/504');
    expect(studioPath({ page: 'fleet', agency: 'kingston', route: 'A/B' })).toBe('/studio/fleet/kingston/A%2FB');
    expect(studioPath({ page: null, agency: 'ttc', route: '504' })).toBe('/studio');
    expect(studioPath({ page: 'live', agency: null, route: '504' })).toBe('/studio/live');
  });

  it('reads the old query addresses', () => {
    expect(studioLegacyLocation('?page=live&agency=ttc&route=504')).toEqual({ page: 'live', agency: 'ttc', route: '504' });
    expect(studioLegacyLocation('?page=fleet&agency=ttc&panel=closed')).toEqual({ page: null, agency: 'ttc', route: null });
    expect(studioLegacyLocation('?agency=rtd-denver')).toEqual({ page: null, agency: 'rtd-denver', route: null });
    expect(studioLegacyLocation('?page=changes&agency=kingston')).toEqual({ page: 'schedules', agency: 'kingston', route: null });
    expect(studioLegacyLocation('?lat=43')).toBeNull();
    // CIV-4612: no page in the query keeps the address's own page.
    expect(studioLegacyLocation('?agency=ttc', 'schedules')).toEqual({ page: 'schedules', agency: 'ttc', route: null });
    expect(studioLegacyLocation('?agency=ttc&panel=closed', 'schedules')).toEqual({ page: null, agency: 'ttc', route: null });
  });
});
