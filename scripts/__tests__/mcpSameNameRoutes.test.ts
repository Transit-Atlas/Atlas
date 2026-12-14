import { describe, expect, it } from 'vitest';
import { SAME_NAME_MAX_ROUTES, sameNameMatches, sameNameService } from '../../mcp/atlasData/routes';

// #2186 (CIV-4178): route_frequency's sameNameRoutes for RTD route 0 listed only SKIP (Boulder's Broadway) and missed 0L.
const rtd = [
  { name: '0', longName: 'Broadway' },
  { name: '0L', longName: 'South Broadway Limited' },
  { name: 'SKIP', longName: 'Broadway' },
  { name: '15', longName: 'East Colfax Avenue' },
  { name: '15L', longName: 'East Colfax Limited' },
  { name: '16', longName: 'West Colfax Avenue' },
];
const names = (slug: string, route: string, list = rtd) => sameNameMatches(slug, list.find(r => r.name === route)!, list).map(r => r.name);

describe('sameNameMatches', () => {
  it('pairs each RTD Limited with its local route and leaves Boulder SKIP apart from route 0', () => {
    expect(names('rtd-denver', '0')).toEqual(['0L']);
    expect(names('rtd-denver', '0L')).toEqual(['0']);
    expect(names('rtd-denver', 'SKIP')).toEqual([]);
    expect(names('rtd-denver', '15')).toEqual(['15L']);
    expect(names('rtd-denver', '16')).toEqual([]);
  });

  it('keeps the same-long-name match for every other agency (TTC 510 and its night 310, both "Spadina")', () => {
    const ttc = [{ name: '510', longName: 'Spadina' }, { name: '310', longName: 'Spadina' }, { name: '5', longName: 'Avenue Rd' }];
    expect(names('ttc', '510', ttc)).toEqual(['310']);
    // The RTD exceptions are RTD's only: another agency's 0 and SKIP named "Broadway" still match.
    expect(names('other', '0')).toEqual(['SKIP']);
    expect(names('other', '0L')).toEqual([]);
  });

  it('pairs no routes by a long name most of the network shares (#2317: LA Metro "Metro Local Line")', () => {
    const la = Array.from({ length: SAME_NAME_MAX_ROUTES + 1 }, (_, i) => ({ name: String(i + 2), longName: 'Metro Local Line' }));
    expect(names('lametro', '2', la)).toEqual([]);
    // Up to the limit, a shared long name is still one street's routes.
    expect(names('lametro', '2', la.slice(0, SAME_NAME_MAX_ROUTES))).toHaveLength(SAME_NAME_MAX_ROUTES - 1);
  });
});

// CIV-4969 (Transit-Atlas/Atlas-Internal#1530): TTC 29's sameNameRoutes gave the night 329 breaks ["6:24 AM–1:48 AM"], its
// daytime off-hours read as a break in its service. It now reads as route_frequency gives the 329 itself.
describe('sameNameService', () => {
  const agency = { slug: 'ttc' } as never;
  it('says a night-only route runs overnight only, with no breaks (TTC 329 beside the 29)', async () => {
    const ttc329 = { key: 'ttc::329', name: '329', night: 30, span: { first: null, last: null, breaks: ['6:24 AM–1:48 AM (after midnight)'] },
      figures: { amPeak: { shown: 'some trips (3), but no regular frequency' }, midday: { shown: 'no service' }, pmPeak: { shown: 'no service' }, evening: { shown: 'no service' }, overnight: { shown: 'every 30 min' } } } as never;
    expect(await sameNameService(agency, ttc329, async () => { throw new Error('an all-night route reads no span'); })).toEqual({ first: null, last: null, runsOvernightOnly: 'Runs overnight only', breaks: [] });
  });
  it('keeps a daytime route\'s own first, last and breaks', async () => {
    const span = { first: '5:44 AM', last: '1:31 AM (after midnight)', breaks: ['10 AM–3 PM'] };
    // #1720 (CIV-5535): a daytime route's service is the shared routeServiceSpan's, passed in as spanOf.
    expect(await sameNameService(agency, { key: 'ttc::29', name: '29', night: null, span, figures: {} } as never, async () => span)).toBe(span);
  });
});
