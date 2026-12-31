// CIV-7567: stop_frequency and stop_now read the same rows as the stop card, so the MCP said OC Transpo 75 comes to Dominion "Every 42 min
// from 2 AM to 6 AM" where its last bus is at 11:23 PM. Both read nothing for a destination with no bus at the stop then.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildStopRoutes, stopRowHeadway } from '../shared/stopRoutes';
import { cardGapsByDirection, cardTowardsByDirection, stopRowText } from './atlasData/stopsNear';

const at = (file: string, slug: string, stops: string[]) => {
  const { features } = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures', file), 'utf8')) as { features: GeoJSON.Feature[] };
  const rows = features.filter(f => f.properties!.stopId == null);
  return buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set(stops) }, routesByAgency: { [slug]: new Set(rows.map(f => f.properties!.routeId as string)) },
    layers: { [slug]: { type: 'FeatureCollection', features: rows } }, day: 'Weekday', period: 'overnight',
  });
};
const texts = (routes: ReturnType<typeof at>) => routes.flatMap(r => r.branches.map(b => stopRowText(b, stopRowHeadway(b, 'overnight'), null))).filter(Boolean);

describe('the MCP at a stop with no bus from 2 to 6 AM (CIV-7567)', () => {
  it('OC Transpo 75 at Dominion: no overnight figure, wait or destination', () => {
    const routes = at('octranspo-75-dominion-weekday-7567.json', 'octranspo', ['3013_stn', '3836', '9486']);
    expect(texts(routes)).toEqual([]);
    expect([...cardTowardsByDirection(routes, 'overnight').values()].flatMap(m => [...m.values()].flat())).toEqual([]);
    expect([...cardGapsByDirection(routes, 'overnight').values()].flatMap(m => [...m.values()]).filter(v => v != null)).toEqual([]);
  });

  it("SFMTA 38 at Geary & St Joseph's keeps its overnight figure (CIV-3910)", () => {
    const routes = at('sfmta-38-14765-weekday-7567.json', 'sfmta', ['14765']);
    expect(texts(routes)).toEqual([expect.stringMatching(/31/)]);
  });
});
