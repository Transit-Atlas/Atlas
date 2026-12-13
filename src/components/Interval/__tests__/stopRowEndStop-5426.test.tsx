// CIV-5426 (Atlas-Internal#1623): MiWay's 1xx express routes have no published headsign (the feed's "108 N Express Financial Exp"
// names no place), so their stop card rows had no label and were dropped: Kipling Terminal Platform 11 listed 7 of its 13 MiWay
// routes. A row with no headsign is named after its end stop (buildStopRoutes' endStopName), never dropped.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import StopRouteGroup from '../panels/StopRouteGroup';
import { buildStopRoutes } from '../../../../shared/stopRoutes';
import { routeLabels } from '../../../../shared/format';

const fixture = JSON.parse(readFileSync(join(__dirname, '../../../utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as GeoJSON.FeatureCollection;
const rows = fixture.features.map(f => ({ ...f, properties: { ...f.properties, headsign: null } }));
const point = (stopId: string, stopName: string) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [-79.42, 43.63] }, properties: { stopId, stopName } });
const layers = { ttc: { type: 'FeatureCollection' as const, features: [...rows, point('14363', "Exhibition Loop (Princes' Gates)"), point('2032', 'Dufferin Gate Loop')] } };

describe('a stop row with no headsign is named after its end stop (CIV-5426)', () => {
  const [route] = buildStopRoutes({ siblingIdsByAgency: { ttc: new Set(['2013']) }, routesByAgency: { ttc: new Set(['29']) }, layers: layers as never, day: 'Weekday', period: 'midday' });

  it('buildStopRoutes names the end stop from the layer\'s stop points', () => {
    const southbound = route.branches.filter(b => b.directionId === 0);
    expect(southbound.length).toBeGreaterThan(0);
    expect(southbound.every(b => b.headsign == null && /Exhibition Loop|Dufferin Gate Loop/.test(b.endStopName ?? ''))).toBe(true);
  });

  it('the card shows the row with that name instead of dropping it', () => {
    render(<StopRouteGroup shortName="29" label={routeLabels({ shortName: '29', longName: 'Dufferin' })} longName="Dufferin" branches={route.branches} period="midday" onOpenRoute={() => {}} />);
    expect(screen.getAllByText(/Exhibition Loop|Dufferin Gate Loop/).length).toBeGreaterThan(0);
  });
});
