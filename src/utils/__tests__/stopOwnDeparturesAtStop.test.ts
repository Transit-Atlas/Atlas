import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { buildStopRoutes, stopRowHeadway } from '../../../shared/stopRoutes';

// #2121: RIPTA 60 toward Providence, weekday, at stop 1340 (Marlborough before Thames). Two features from a same-zip
// process run, cut to that stop.
const load = () => JSON.parse(readFileSync(join(__dirname, 'fixtures/ripta-60-1340-weekday.json'), 'utf8')).features;

function rowsAt(features: any[], slug = 'ripta', stopId = '1340') {
  normalizeRouteFilterFeatures(features);
  const routeId = features[0].properties.routeId;
  const routes = buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set([stopId]) },
    routesByAgency: { [slug]: new Set([routeId]) },
    layers: { [slug]: { type: 'FeatureCollection', features } },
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

  // CIV-4832 B (Ryan, 2026-12-09, picked 1): every row reads its own buses at the stop, not only one the origin count drops:
  // E Main Rd's 3 trips pass 1340 every 65 in the AM peak (its route-card figure is 60).
  it('E Main Rd, which already had its row, reads its own buses at the stop too', () => {
    expect(rowsAt(load())['Providence via E Main Rd']).toBe(65);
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

// The 2026-12-08 all-agencies dry run moved 804 existing figures: rows already on the card (with no number of their own, so
// reading the stop's) switched to their own trips' value there. GO 27 at stop 00019 (four features from that run, cut to the stop).
// CIV-4832 B (Ryan, 2026-12-09, picked 1: "Stop card rows read their own buses at that stop, with a number only when 3 or
// more buses come there") replaces #2121's "a row already on the card keeps its figure": both rows now read their own buses.
describe('a row on the card reads its own buses at the stop (CIV-4832 B)', () => {
  const go = () => JSON.parse(readFileSync(join(__dirname, 'fixtures/go-27-00019-weekday.json'), 'utf8')).features;
  const strip = (features: any[]) => features.map((f: any) => {
    const { stopOwnDepartures: _a, stopOwnPeriodHeadways: _b, ...properties } = f.properties;
    return { ...f, properties };
  });

  it('GO 27 at stop 00019, weekday AM: Meadowvale GO reads its 3 buses there (every 24, was 15), Milton GO its 5 (every 26, was 30)', () => {
    expect(rowsAt(strip(go()), 'go', '00019')).toEqual({ 'Milton GO': 30, 'Meadowvale GO': 15 });
    expect(rowsAt(go(), 'go', '00019')).toEqual({ 'Milton GO': 26, 'Meadowvale GO': 24 });
  });
});

// CIV-3852 (Ryan's OK 2026-12-07): a destination row uses the buses that really go there only when that wait is at least a
// fifth shorter. A row kept by its own trips at the stop follows the same rule (CIV-4223).
describe('a row kept by its own trips follows the fifth-shorter rule (CIV-3852, CIV-4223)', () => {
  const withToward = (every: number) => load().map((f: any) => f.properties.headsign === 'Providence via W Main Rd'
    ? { ...f, properties: { ...f.properties, stopPeriodDeparturesToward: { '1340': { amPeak: every } } } } : f);

  it('reads the departures that go to its destination when they come at least a fifth more often', () => {
    expect(rowsAt(withToward(40))['Providence via W Main Rd']).toBe(40);
  });

  it('keeps its own trips\' value when the destination\'s departures are less than a fifth more often', () => {
    expect(rowsAt(withToward(55))['Providence via W Main Rd']).toBe(65);
  });
});
