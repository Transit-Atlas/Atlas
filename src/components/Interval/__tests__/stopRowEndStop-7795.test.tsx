// CIV-7795: a route whose sign gives only its own name or a direction was left off stop cards (Brampton 502 at City Centre Terminal;
// Tallahassee's cards were blank). TTC 29's weekday rows, signed with the route's name, stand in.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../../../../shared/stopRoutes';
import { stopBranchLabel, stopRouteListed } from '../../../../shared/stopCardLines';

type Feature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>;
const fixture = JSON.parse(readFileSync(join(__dirname, '../../../utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Feature[] };
const point = (stopId: string, stopName: string, lon: number, lat: number): Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { stopId, stopName } });
const points = [point('14363', "Exhibition Loop (Princes' Gates)", -79.41, 43.633), point('2032', 'Dufferin Gate Loop', -79.426, 43.634), point('2013', 'Dufferin St at Wilson Ave', -79.45, 43.73)];
const south = fixture.features.filter(f => f.properties.stopId == null && Number(f.properties.directionId) === 0);

const cardAt = (stopId: string, stopName: string, features: Feature[]) => {
  const [route] = buildStopRoutes({ siblingIdsByAgency: { ttc: new Set([stopId]) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: { type: 'FeatureCollection', features: [...features, ...points] } } as never, day: 'Weekday', period: 'midday' });
  return { route, labels: (route?.branches ?? []).map(b => stopBranchLabel(b, { shortName: route.shortName, longName: route.longName, stopName }, false)), listed: !!route && stopRouteListed(route, stopName) };
};
const signed = (headsign: string, over: (f: Feature) => Partial<Feature> = () => ({})) => south.map(f => ({ ...f, properties: { ...f.properties, headsign }, ...over(f) }));

describe('a stop row whose sign names no place (CIV-7795)', () => {
  for (const sign of ['Dufferin', 'DUFFERIN SOUTHBOUND']) it(`"${sign}" is listed, named after its last stop`, () => {
    const { labels, listed } = cardAt('2013', 'Dufferin St at Wilson Ave', signed(sign));
    expect(listed).toBe(true);
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) expect(l).toMatch(/^to (Exhibition Loop|Dufferin Gate Loop)/);
  });

  it('a loop read at the stop it starts and ends at says so', () => {
    const loop = signed('Dufferin', f => ({ geometry: { type: 'LineString', coordinates: [[-79.45, 43.73], [-79.43, 43.65], [-79.45, 43.73]] }, properties: { ...f.properties, headsign: 'Dufferin', endStopId: undefined, stopOrder: ['2013', ...(f.properties.stopOrder as string[]).filter(id => id !== '2013')] } }));
    expect(cardAt('2013', 'Dufferin St at Wilson Ave', loop).labels).toContain('loops back here');
  });

  it('a stop where its buses only arrive lists no row', () => {
    const ends = signed('Dufferin').map(f => ({ ...f, properties: { ...f.properties, arriveOnlyStops: ['14363', '2032'] } }));
    for (const [id, name] of [['14363', 'Exhibition Loop'], ['2032', 'Dufferin Gate Loop']]) expect(cardAt(id, name, ends).listed).toBe(false);
  });

  it('lists no row at the end of the line though the data doesn\'t mark it, also beside the other direction (Metro-North at New Haven: "to Direction 1")', () => {
    const card = cardAt('14363', "Exhibition Loop (Princes' Gates)", signed('Dufferin').map(f => ({ ...f, properties: { ...f.properties, endStopId: '14363', arriveOnlyStops: undefined } })));
    expect(card.route).toBeUndefined();
  });

  it('keeps the name of a sign that gives a place', () => {
    const { route, labels } = cardAt('2013', 'Dufferin St at Wilson Ave', south);
    expect(route.branches.every(b => b.headsign)).toBe(true);
    expect(labels.every(l => l.startsWith('to '))).toBe(true);
  });
});
