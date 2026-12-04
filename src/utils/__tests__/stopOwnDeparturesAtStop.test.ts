import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { normalizeRouteFilterFeatures } from '../../../shared/routeHeadwayFilter';
import { buildStopRoutes, stopRowHeadway } from '../../../shared/stopRoutes';

// #2121: RIPTA 60 toward Providence, weekday, at stop 1340 (Marlborough before Thames). Two features from a same-zip
// process run with ripta's ownDeparturesAtStop on, cut to that stop.
const load = () => JSON.parse(readFileSync(join(__dirname, 'fixtures/ripta-60-1340-weekday.json'), 'utf8')).features;

function rowsAt(features: any[]) {
  normalizeRouteFilterFeatures(features);
  const routeId = features[0].properties.routeId;
  const routes = buildStopRoutes({
    siblingIdsByAgency: { ripta: new Set(['1340']) },
    routesByAgency: { ripta: new Set([routeId]) },
    layers: { ripta: { type: 'FeatureCollection', features } },
    day: 'Weekday',
    period: 'amPeak',
  });
  return Object.fromEntries(routes.flatMap(r => r.branches.map(b => [b.headsign, stopRowHeadway(b, 'amPeak')])));
}

describe('a row\'s own departures counted at the stop (#2121, RIPTA only)', () => {
  it('RIPTA 60 at stop 1340, AM peak: W Main Rd gets its own row from its own trips there (06:46, 07:46, 08:56)', () => {
    const rows = rowsAt(load());
    // Its own trips at the stop (gaps 60 and 70), never the stop's pooled 31.
    expect(rows['Providence via W Main Rd']).toBe(65);
  });

  it('E Main Rd, which already had its row, keeps its own value', () => {
    expect(rowsAt(load())['Providence via E Main Rd']).toBe(60);
  });

  it('without the agency setting (no stop counts published), the origin count still decides, as for every other agency', () => {
    const features = load().map((f: any) => {
      const { stopOwnDepartures: _a, stopOwnPeriodHeadways: _b, ...properties } = f.properties;
      return { ...f, properties };
    });
    const rows = rowsAt(features);
    expect(rows['Providence via W Main Rd']).toBeUndefined();
    expect(rows['Providence via E Main Rd']).toBe(60);
  });
});
