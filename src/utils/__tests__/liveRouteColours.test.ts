import { describe, expect, it } from 'vitest';
import { liveRouteColours } from '../liveRouteColours';
import { localRouteHeadwayColor } from '../../components/Interval/map/routeStyle';
import { routeFilterHeadway } from '../../../shared/routeHeadwayFilter';
import { periodKeyForHour } from '../../../shared/config';

// CIV-2191: Studio Live's lines take the main map's colour for the period it is now, from the map's own reading.
const shape = (routeShortName: string, pmPeak: number): GeoJSON.Feature => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
  properties: { routeId: routeShortName, directionId: 0, tier: '10', headway: 10, routeShortName, headwayByPeriod: { midday: 10, pmPeak } },
});

describe('Live route colours from the main map (CIV-2191)', () => {
  const HOUR = 17; // PM peak
  const period = periodKeyForHour(HOUR)!;
  const AT = { band: 'all' as const, hour: HOUR, day: null };
  const fc: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      shape('501', 6),
      shape('501', 12),
      shape('506', 25),
      shape('999', 5),
    ],
  };

  it("colours each route as the main map reads it this period, its most frequent shape winning", () => {
    const colours = liveRouteColours(fc, ['501', '506'], AT, 'default');
    expect(routeFilterHeadway(fc.features[0].properties!, period)).toBe(6);
    expect(colours.get('501')).toBe(localRouteHeadwayColor(6, 'default'));
    expect(colours.get('501')).not.toBe(localRouteHeadwayColor(25, 'default'));
    expect(colours.get('506')).toBe(localRouteHeadwayColor(routeFilterHeadway(fc.features[2].properties!, period), 'default'));
    expect(colours.has('999')).toBe(false);
  });

  it('follows the colour-vision setting', () => {
    const colours = liveRouteColours(fc, ['506'], AT, 'friendly');
    expect(colours.get('506')).toBe(localRouteHeadwayColor(routeFilterHeadway(fc.features[2].properties!, period), 'friendly'));
  });

  it('leaves every route grey before the shapes load', () => {
    expect(liveRouteColours(undefined, ['501'], AT, 'default').size).toBe(0);
  });
});

// CIV-5470 (Ryan on Studio Live YRT: "why are these grey lol omg"): Live's routes are GTFS route ids. YRT's ids differ from
// its short names ("605" is the Orange line), so matching on the short name alone left every YRT route grey.
describe('Live route colours match route ids, the band shown and the day (CIV-5470)', () => {
  const yrt = (routeId: string, routeShortName: string, day: string, midday: number, pmPeak: number): GeoJSON.Feature => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: { routeId, routeShortName, day, directionId: 0, tier: '10', headway: 10, headwayByPeriod: { midday, pmPeak } },
  });
  const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [
    yrt('605', 'orange', 'Weekday', 8, 30),
    yrt('605', 'orange', 'Saturday', 40, 40),
    yrt('22', '22', 'Weekday', 15, 15),
  ] };

  it('colours a YRT-shaped route whose id is not its short name', () => {
    const colours = liveRouteColours(fc, ['605', '22'], { band: 'midday', hour: 17, day: 'Weekday' }, 'default');
    expect(colours.get('605')).toBe(localRouteHeadwayColor(routeFilterHeadway(fc.features[0].properties!, 'midday'), 'default'));
    expect(colours.has('22')).toBe(true);
    expect(colours.has('orange')).toBe(false);
  });

  it('reads the band shown, not the hour on the clock, and the agency hour only for the whole day', () => {
    const midday = liveRouteColours(fc, ['605'], { band: 'midday', hour: 17, day: 'Weekday' }, 'default');
    const now = liveRouteColours(fc, ['605'], { band: 'all', hour: 17, day: 'Weekday' }, 'default');
    expect(midday.get('605')).toBe(localRouteHeadwayColor(routeFilterHeadway(fc.features[0].properties!, 'midday'), 'default'));
    expect(now.get('605')).toBe(localRouteHeadwayColor(routeFilterHeadway(fc.features[0].properties!, 'pmPeak'), 'default'));
  });

  it("reads only the agency's day: Saturday's shape never colours a weekday", () => {
    const weekday = liveRouteColours(fc, ['605'], { band: 'midday', hour: 12, day: 'Weekday' }, 'default');
    const saturday = liveRouteColours(fc, ['605'], { band: 'midday', hour: 12, day: 'Saturday' }, 'default');
    expect(weekday.get('605')).toBe(localRouteHeadwayColor(routeFilterHeadway(fc.features[0].properties!, 'midday'), 'default'));
    expect(saturday.get('605')).toBe(localRouteHeadwayColor(routeFilterHeadway(fc.features[1].properties!, 'midday'), 'default'));
  });
});

// CIV-5490: Live keeps a letter branch's own id (YRT 60102 "blue B"); the map folds it into its parent (601 "blue") and the
// agency file records the fold, so the branch takes its parent line's colour instead of drawing grey.
describe('a letter branch folded into its parent takes the parent line colour (CIV-5490)', () => {
  const blue = (routeId: string, midday: number): GeoJSON.Feature => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: { routeId, routeShortName: 'blue', day: 'Weekday', directionId: 0, tier: '10', headway: 10, headwayByPeriod: { midday } },
  });
  const at = { band: 'midday' as const, hour: 12, day: 'Weekday' as const };

  it('colours 60102 from 601 when the file records the fold, and leaves it grey when it does not', () => {
    const fc = { type: 'FeatureCollection', features: [blue('601', 7)], letterBranches: [{ branch: '60102', parent: '601' }] } as GeoJSON.FeatureCollection;
    const colours = liveRouteColours(fc, ['601', '60102'], at, 'default');
    expect(colours.get('60102')).toBe(colours.get('601'));
    expect(colours.get('60102')).toBe(localRouteHeadwayColor(routeFilterHeadway(fc.features[0].properties!, 'midday'), 'default'));
    const unrecorded = { type: 'FeatureCollection', features: [blue('601', 7)] } as GeoJSON.FeatureCollection;
    expect(liveRouteColours(unrecorded, ['60102'], at, 'default').has('60102')).toBe(false);
  });

  it('a fold for a route Live does not record changes nothing', () => {
    const fc = { type: 'FeatureCollection', features: [blue('601', 7)], letterBranches: [{ branch: '60102', parent: '601' }] } as GeoJSON.FeatureCollection;
    expect([...liveRouteColours(fc, ['601'], at, 'default').keys()]).toEqual(['601']);
  });
});
