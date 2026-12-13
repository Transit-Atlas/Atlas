/**
 * CIV-5340: "the agency asked about among the public agencies, or the same no-agency error with the closest few" was written
 * out in six places (route_history, network_history, schedule_changes, liveAgencyFor, and the Live tools' liveToolAgency) and is
 * now needPublicAgency. The expected values are literals read from the code before the fold: every answer and error reads
 * exactly as it did. On-demand zones keeps its own lookup (it throws only after looking for an on-demand-only service) and
 * needAgency keeps its own (the available agencies, the server note, a route to settle a tie).
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { needAgency, needPublicAgency } from './toolHelpers';
import { liveAgencyFor } from './liveTools';
import { liveNowHandlers } from './liveNowTools';
import { handlers } from './tools';
import { scheduleChangesHandlers } from './scheduleChangesTools';
import type { AtlasStore } from '../shared/mcpStore';

const catalog = [
  { slug: 'n-yrt', name: 'York Region Transit', cities: ['Markham'] },
  { slug: 'n-kcm', name: 'King County Metro (Seattle)', cities: ['Seattle'] },
  { slug: 'n-vm-phx', name: 'Valley Metro (Phoenix)', cities: ['Phoenix'] },
  { slug: 'n-vm-pdx', name: 'Valley Metro (Portland)', cities: ['Portland'] },
  // In the public catalog but with no schedules on this server: the public list finds it, needAgency's list does not.
  { slug: 'n-offsite', name: 'Offsite Transit', cities: ['Nowhere'] },
];
const store = {
  catalog: async () => catalog,
  available: async () => new Set(catalog.filter(a => a.slug !== 'n-offsite').map(a => a.slug)),
  meta: async () => new Map(catalog.map(a => [a.slug, { shortName: '', parentAgency: null }])),
  summaries: async () => [],
  historyIndex: async () => null,
  comparison: async () => null,
} as unknown as AtlasStore;

const message = async (run: () => unknown | Promise<unknown>) => {
  try { await run(); return 'did not throw'; } catch (e) { return (e as Error).message; }
};

const CHOICES = [
  'York Region Transit', 'King County Metro (Seattle)', 'Valley Metro (Phoenix)', 'Valley Metro (Portland)', 'Offsite Transit',
];
const NONE = 'No agency matching "Zzyzx Transit" has data here. Use find_route or list_agencies to search.';
// Main's answer for this name since CIV-5360 (one not-found wording with the closest names), checked on main before the fold.
const CLOSEST = 'No agency matching "Yorkk Metro Transit" has data here. Closest: York Region Transit. Call again with one of them if it\'s the one meant. Use find_route or list_agencies to search.';
const SEVERAL = '"Valley Metro" matches several agencies: Valley Metro (Phoenix); Valley Metro (Portland). Call again with the full name.';
// An empty name asks about every public agency (the first six, then "…"), so a missing name reads as an empty one.
const EMPTY = `"" matches several agencies: ${CHOICES.join('; ')}. Call again with the full name.`;
const NUMBER = 'No agency matching "7" has data here. Use find_route or list_agencies to search.';

const askers: Array<[string, (q: unknown) => unknown | Promise<unknown>]> = [
  ['route_history', q => handlers.route_history({ agency: q, route: '1' })],
  ['network_history', q => handlers.network_history({ agency: q, period: 'midday', every: 10 })],
  ['schedule_changes', q => scheduleChangesHandlers.schedule_changes({ agency: q })],
  ['liveAgencyFor', q => liveAgencyFor(q)],
  ['liveToolAgency (stop_now)', q => liveNowHandlers.stop_now({ agency: q, stop: 'Main' })],
  ['liveToolAgency (network_now)', q => liveNowHandlers.network_now({ agency: q })],
];

describe('every public-agency lookup answers as before (CIV-5340)', () => {
  data.useStore(store);

  for (const [name, ask] of askers) {
    it(`${name}: errors read as before`, async () => {
      expect(await message(() => ask('Zzyzx Transit'))).toBe(NONE);
      expect(await message(() => ask('Yorkk Metro Transit'))).toBe(CLOSEST);
      expect(await message(() => ask('Valley Metro'))).toBe(SEVERAL);
      expect(await message(() => ask(undefined))).toBe(EMPTY);
      expect(await message(() => ask(null))).toBe(EMPTY);
      expect(await message(() => ask(''))).toBe(EMPTY);
      expect(await message(() => ask(7))).toBe(NUMBER);
    });
  }

  it('liveAgencyFor finds an agency by a near-exact name, its id or any case, among the public agencies', async () => {
    expect((await liveAgencyFor('York Region Transit')).slug).toBe('n-yrt');
    expect((await liveAgencyFor('Kng County Mtro')).slug).toBe('n-kcm');
    expect((await liveAgencyFor('n-vm-pdx')).slug).toBe('n-vm-pdx');
    expect((await liveAgencyFor('  offsite transit ')).slug).toBe('n-offsite');
  });

  it('the public list answers for an agency this server has no schedules for', async () => {
    const hasNone = { agency: 'Offsite Transit', history: null };
    expect(await handlers.network_history({ agency: 'Offsite Transit', period: 'midday', every: 10 })).toMatchObject(hasNone);
    expect(await handlers.route_history({ agency: ' offsite transit ', route: '1' })).toMatchObject(hasNone);
    expect(await scheduleChangesHandlers.schedule_changes({ agency: 'Offsite Transit' })).toMatchObject({ agency: 'Offsite Transit', comparison: null });
    expect(await liveNowHandlers.stop_now({ agency: 'Offsite Transit', stop: 'Main' })).toMatchObject({ agency: 'Offsite Transit', live: null });
    expect(await liveNowHandlers.network_now({ agency: 'Offsite Transit' })).toMatchObject({ agency: 'Offsite Transit', live: null });
    expect(await liveNowHandlers.network_now({ agency: 'York Regon Transit' })).toMatchObject({ agency: 'York Region Transit', live: null });
  });

  it('needAgency stays on its own list: the available agencies, with the server note', async () => {
    expect(await message(() => needAgency('Offsite Transit'))).toBe('Offsite Transit is in Atlas, but this server has schedules for only 4 agencies: York Region Transit; King County Metro (Seattle); Valley Metro (Phoenix); Valley Metro (Portland). Say this server can\'t answer for it; don\'t answer from memory.');
    expect(await message(() => needAgency('Zzyzx Transit'))).toBe(NONE);
    expect(await message(() => needAgency(''))).toBe(`"" matches several agencies: ${CHOICES.slice(0, 4).join('; ')}. Call again with the full name.`);
  });
});

describe('needPublicAgency', () => {
  data.useStore(store);

  it('returns the agency the name finds among the public agencies', async () => {
    expect((await needPublicAgency('York Region Transit')).name).toBe('York Region Transit');
    expect((await needPublicAgency('Kng County Mtro')).slug).toBe('n-kcm');
    expect((await needPublicAgency('Offsite Transit')).slug).toBe('n-offsite');
  });
  it('throws the no-agency error with the closest few of the same list', async () => {
    expect(await message(() => needPublicAgency('Zzyzx Transit'))).toBe(NONE);
    expect(await message(() => needPublicAgency('Yorkk Metro Transit'))).toBe(CLOSEST);
    expect(await message(() => needPublicAgency(7))).toBe(NUMBER);
  });
  it('asks which one where several answer to the name, and reads a missing name as empty', async () => {
    expect(await message(() => needPublicAgency('Valley Metro'))).toBe(SEVERAL);
    expect(await message(() => needPublicAgency(undefined))).toBe(EMPTY);
  });
});
