/** CIV-6292: a route out for a break is found by search, with the day it's back, until that day. */
import { describe, expect, it } from 'vitest';
import { buildSearchRoutes, buildSearchRouteSplits, planSearchIndex, type SearchAgencyInput } from '../searchIndex';
import { mergeRouteFiles, queryRouteKeys } from '../../shared/searchIndex';
import { stoppedRouteText } from '../../shared/noticeCopy';
import { mergeRouteResults, prepareRouteResultsForDisplay, resolveSearchEnterAction, searchIndexRouteResults } from '../../src/utils/searchResults';

const line = (routeId: string, short: string, long: string, lon: number) => ({
  properties: { routeId, routeShortName: short, routeLongName: long, routeType: 3 }, geometry: { type: 'LineString', coordinates: [[lon, 43.6], [lon + 0.01, 43.61]] },
});
const agencies: SearchAgencyInput[] = [
  { slug: 'other', stops: null, routes: { features: [line('o126', '126', 'Elsewhere', -79.6)] } },
  { slug: 'miway', stops: null, routes: {
    features: [line('m1', '1', 'Dundas', -79.6), line('m12', '126A', 'Short', -79.6)],
    stoppedRoutes: [{ routeId: 'm126', shortName: '126', longName: 'Burnhamthorpe Express', routeType: 3, lat: 43.6, lon: -79.6, backOn: '2027-01-04' }],
  } },
];
const file = buildSearchRoutes(agencies);
const bounds = { w: -80, s: 43, e: -79, n: 44 } as never;
const search = (q: string, today = '2026-12-22', from = file) => searchIndexRouteResults(from, q, bounds, s => s, () => today);

describe('stopped routes in search', () => {
  it('come after the running routes that match as well, even nearer ones, and say when they are back', () => {
    const found = search('126');
    expect(found.slice(0, 2).map(r => [r.key, r.backOn])).toEqual([['other::o126', undefined], ['miway::m126', '2027-01-04']]);
    expect(stoppedRouteText(found[1].backOn!)).toBe('Not running, back Jan 4');
  });

  it('go on the day the route is back, whatever the data still says', () => {
    expect(search('126', '2027-01-03').some(r => r.backOn)).toBe(true);
    expect(search('126', '2027-01-04').some(r => r.backOn)).toBe(false);
  });

  it('are found in the small files exactly as in the whole one', () => {
    const splits = buildSearchRouteSplits(file);
    for (const q of ['1', '12', '126', 'burn', 'express', '1 ', 'dundas']) {
      const files = queryRouteKeys(q).map(k => splits.get(k)).filter(f => f !== undefined);
      expect(search(q, undefined, mergeRouteFiles(files)), q).toEqual(search(q));
    }
  });

  it('stay when the agency is loaded, keep their own row beside a lettered one, and open the agency', () => {
    const merged = mergeRouteResults([], search('126'), new Set(['miway', 'other']))!;
    expect(merged.map(r => r.key)).toEqual(['miway::m126']);
    const shown = prepareRouteResultsForDisplay('126', search('126'), []).routes;
    expect(shown.find(r => r.key === 'miway::m126')).toMatchObject({ backOn: '2027-01-04' });
    expect(shown.every(r => !r.variantCount)).toBe(true);
    expect(resolveSearchEnterAction([], merged)).toEqual({ type: 'agency', slug: 'miway' });
  });

  it('change nothing in the index while no agency lists any', () => {
    const none = agencies.map(a => ({ ...a, routes: { features: a.routes.features } }));
    expect('stopped' in buildSearchRoutes(none)).toBe(false);
    expect(planSearchIndex(none, 'r').files.some(f => f.body.includes('"stopped"'))).toBe(false);
  });
});
