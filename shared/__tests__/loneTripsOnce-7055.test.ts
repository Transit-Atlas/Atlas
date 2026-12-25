import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import type { PeriodKey } from '../config';
import { buildStopRoutes } from '../stopRoutes';

/** One row's words on a stop card, spaces plain. */
function words(agency: string, stops: string[], period: PeriodKey, day: string, row: Partial<ShapeProperties>): (string | undefined)[] {
  const layers = { [agency]: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties: { day, directionId: 0, ...row } }] } };
  return buildStopRoutes({
    siblingIdsByAgency: { [agency]: new Set(stops) }, routesByAgency: { [agency]: new Set([row.routeId!]) }, layers: layers as never, day: day as never, period,
  }).flatMap(route => route.branches).map(b => b.tripsText?.replace(/\u2060/g, '').replace(/\u00a0/g, ' '));
}

describe('a stop card counts a lone trip once (CIV-7055)', () => {
  const vine: Partial<ShapeProperties> = {
    routeId: '11', headsign: 'Redwood Park n Ride', departuresInDay: 15,
    departuresByHour: { 8: 1, 9: 2, 10: 1, 11: 1, 12: 1, 13: 1, 14: 1, 15: 1, 16: 1, 17: 1, 18: 1, 19: 2, 20: 1 },
    stopHeadways: { '0:7283904': 54, '1:89237': 54 }, stopLoneDepartures: { '0:7283904': [1132, 1185, 1240] },
    stopPeriodCoverageHeadways: { '0:7283904': { pmPeak: 232, evening: 140 } },
  };

  it("does not add it to the row's trips elsewhere on the route (Vine 11 at La Homa Dr, weekday 7-11 PM: 2 buses, read 4)", () => {
    expect(words('vine', ['0:7283904', '1:89237'], 'evening', 'Weekday', vine)).toEqual(['2 trips from 7–9 PM']);
  });

  it("does not add it to the stop's own first and last bus, which hold it (Collier 24 at Basik & US 41, weekday midday: 1 bus, read 2)", () => {
    expect(words('collier', ['0:91'], 'midday', 'Weekday', {
      routeId: '24', headsign: 'GOVT Center', departuresByHour: { 9: 1, 11: 1, 12: 1, 13: 1, 14: 1 }, stopHeadways: { '0:91': 120 },
      stopLoneDepartures: { '0:91': [675] }, stopPeriodEdges: { '0:91': { midday: [675, 675, 1] } },
    })).toEqual(['1 trip from 11 AM–12 PM']);
  });

  it("keeps the stop's own first and last bus where they count more than the lone trips", () => {
    expect(words('beeline', ['957'], 'pmPeak', 'Weekday', {
      routeId: '40', headsign: 'Mount Vernon', departuresByHour: { 15: 4, 17: 4 }, stopHeadways: { 957: 60 },
      stopLoneDepartures: { 957: [1074, 1127] }, stopPeriodEdges: { 957: { pmPeak: [921, 1127, 3] } },
    })[0]).toMatch(/^3 trips from /);
  });

  it('reads a lone trip written in clock time after midnight (SEPTA T3 at Darby Transit Center, Saturday 11 PM-2 AM)', () => {
    expect(words('septa', ['305'], 'late', 'Saturday', {
      routeId: 'T3', headsign: '13th-Market', departuresByHour: { 24: 1, 25: 1 }, stopHeadways: { 305: 60 },
      stopLoneDepartures: { 305: [46, 82] }, stopPeriodCoverageHeadways: { 305: { late: 106 } },
    })).toEqual(['2 trips from 12–2 AM']);
  });

  it("still adds it where the row's usual buses come to the stop too", () => {
    const both: Partial<ShapeProperties> = { routeId: '800', headsign: 'Richmond BART', departuresByHour: { 7: 1 }, stopHeadways: { 2245: 60 }, stopLoneDepartures: { 2245: [390] } };
    expect(words('actransit', ['2245'], 'amPeak', 'Weekday', { ...both, stopOwnDepartures: { 2245: { amPeak: 1 } } })[0]).toMatch(/^2 trips from /);
    expect(words('actransit', ['2245'], 'amPeak', 'Weekday', { ...both, stopOrder: ['2245', '9'] })[0]).toMatch(/^2 trips from /);
  });
});
