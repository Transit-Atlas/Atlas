import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { buildStopRoutes, stopRowHeadway } from '../../../shared/stopRoutes';

// CIV-6578 (#1880; accuracy first, Ryan 2026-12-09): a variant destination whose own buses are the only ones of their direction
// at a stop in the period gets its row. Features from the live release (release-mxwueu8k), cut to the stop.
const load = (name: string) => JSON.parse(readFileSync(join(__dirname, `fixtures/${name}.json`), 'utf8')).features;

function rowsAt(features: any[], slug: string, stopId: string, period: 'midday' | 'evening') {
  normalizeRouteFilterFeatures(features);
  const routes = buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set([stopId]) },
    routesByAgency: { [slug]: new Set([features[0].properties.routeId]) },
    layers: { [slug]: { type: 'FeatureCollection', features } },
    day: 'Weekday',
    period,
  });
  return Object.fromEntries(routes.flatMap(r => r.branches.map(b => [b.headsign, { every: stopRowHeadway(b, period), trips: b.tripsText }])));
}

const stripOwnCounts = (features: any[]) => features.map((f: any) => {
  const { stopOwnDepartures: _a, stopOwnPeriodHeadways: _b, ...properties } = f.properties;
  return { ...f, properties };
});

describe('a variant destination whose own buses are the only ones at the stop gets its row (CIV-6578)', () => {
  // SEPTA 98 at stop 246, weekday midday: all 12 of its buses toward Norristown there (9:22 AM to 2:53 PM, GTFS for
  // 2026-12-22) are a variant pattern, and the main row toward Norristown never stops there. The card listed only Blue Bell.
  it('SEPTA 98 at 246, midday: Norristown Transit Center is listed with its own 12 buses there, beside Blue Bell', () => {
    const rows = rowsAt(load('septa-98-246-weekday'), 'septa', '246', 'midday');
    expect(Object.keys(rows).sort()).toEqual(['Blue Bell', 'Norristown Transit Center']);
    // 3 or more buses there read as a number (CIV-4832 B: "with a number only when 3 or more buses come there"): "every 30 min".
    expect(rows['Norristown Transit Center'].every).toBe(30);
    expect(rows['Norristown Transit Center'].trips).toMatch(/^12 trips from 9\sAM\u2060–\u20603\sPM$/);
  });

  it('without its own buses counted at the stop, the variant stays off the card as before', () => {
    const rows = rowsAt(stripOwnCounts(load('septa-98-246-weekday')), 'septa', '246', 'midday');
    expect(rows['Norristown Transit Center']).toBeUndefined();
    expect(rows['Blue Bell']).toBeDefined();
  });

  // CTA 60 toward downtown at stop 6302, weekday evening: the main row to Harbor Drive & Randolph runs there, so its variant to
  // Washington & State adds no row of its own.
  it('where the direction\'s main row runs at the stop in the period, the card keeps only the main row', () => {
    expect(Object.keys(rowsAt(load('cta-60-6302-weekday'), 'cta', '6302', 'evening'))).toEqual(['Harbor Drive & Randolph']);
  });
});
