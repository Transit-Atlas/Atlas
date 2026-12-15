import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resetUmamiPageviewPath, shouldLoadUmami, umamiBeforeSend, umamiWebsiteId, UMAMI_WEBSITE_ID } from '../umami';

afterEach(() => { window.localStorage.clear(); window.history.replaceState({}, '', '/'); resetUmamiPageviewPath(); });

describe('Umami (CIV-2023)', () => {
  it('loads only on a production public build', () => {
    expect(shouldLoadUmami(true, 'public', false)).toBe(true);
    expect(shouldLoadUmami(false, 'public', false)).toBe(false);
  });

  // CIV-5831 (Ryan picked 1: Umami on beta, "counted as a separate Umami site, internal and localhost visits still excluded").
  it('loads on beta only with its own site ID, never the public one, and never for internal visits', () => {
    expect(shouldLoadUmami(true, 'beta', false, undefined)).toBe(false);
    expect(shouldLoadUmami(true, 'beta', false, 'beta-id')).toBe(true);
    expect(shouldLoadUmami(true, 'beta', true, 'beta-id')).toBe(false);
    expect(shouldLoadUmami(false, 'beta', false, 'beta-id')).toBe(false);
    expect(umamiWebsiteId('beta', 'beta-id')).toBe('beta-id');
    expect(umamiWebsiteId('beta', undefined)).toBeNull();
    expect(umamiWebsiteId('public', 'beta-id')).toBe(UMAMI_WEBSITE_ID);
    for (const mode of ['dev', 'preview']) expect(shouldLoadUmami(true, mode, false, 'beta-id')).toBe(false);
  });

  it('the loader takes its site ID from umamiWebsiteId alone (one source for both sites)', () => {
    const src = readFileSync(resolve(__dirname, '../umami.ts'), 'utf8');
    expect(src).toMatch(/dataset\.websiteId = umamiWebsiteId\(\)/);
  });

  it('never loads for internal visits (?atlas_internal=1 or localhost)', () => {
    expect(shouldLoadUmami(true, 'public', true)).toBe(false);
    window.history.replaceState({}, '', '/?atlas_internal=1');
    expect(shouldLoadUmami(true, 'public')).toBe(false);
  });

  it('sends the address without the map position (#1519)', () => {
    expect(umamiBeforeSend('event', { url: '/?lat=43.6&lon=-79.4&z=12&route=29' })).toEqual({ url: '/?z=12&route=29' });
    expect(umamiBeforeSend('event', { name: 'x' })).toEqual({ name: 'x' });
  });

  it('counts one page view per page, not one per map pan or filter change', () => {
    expect(umamiBeforeSend('event', { url: 'https://transitatlas.fyi/?utm_source=x&z=11' })).toEqual({ url: '/?utm_source=x&z=11' });
    expect(umamiBeforeSend('event', { url: 'https://transitatlas.fyi/?lat=1&lon=2&z=12' })).toBe(false);
    expect(umamiBeforeSend('event', { url: 'https://transitatlas.fyi/?p=midday&z=12' })).toBe(false);
    expect(umamiBeforeSend('event', { url: 'https://transitatlas.fyi/?p=midday', name: 'filter_changed' })).toEqual({ url: '/?p=midday', name: 'filter_changed' });
    expect(umamiBeforeSend('event', { url: 'https://transitatlas.fyi/about' })).toEqual({ url: '/about' });
    expect(umamiBeforeSend('event', { url: 'https://transitatlas.fyi/?z=10' })).toEqual({ url: '/?z=10' });
  });
});
