import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../../shared/stopRoutes';
import type { UnevenStops } from '../../shared/unevenStops';
import { unevenPeriods } from '../unevenStops';
import { keepUsedUneven } from '../unevenUsed';

// CIV-7566: the build keeps a mark only where a stop card line changes for it, so the stop-times file doesn't grow for nothing.
const at = (times: string) => times.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
/** Hamilton 41 to Meadowlands Terminal at stop 3252, weekday 6–9 AM: "every 13" with waits up to 23. */
const BUSES = at('6:09 6:32 6:52 7:12 7:32 7:38 7:48 7:52 8:07 8:22 8:24 8:31 8:35 8:37 8:52');
const marks = unevenPeriods(BUSES, [{ amPeak: 13 }]);

const row = (stopUneven: UnevenStops, more: Record<string, unknown> = {}) => ({ type: 'Feature', geometry: { type: 'LineString' }, properties: {
  routeId: '41', routeShortName: '41', agencySlug: 'hamilton', day: 'Weekday', directionId: 0, headsign: 'MEADOWLANDS TERMINAL', stretchRole: 'tail', stretchIndex: 0,
  stopOrder: ['s', 't', 'end'], stopHeadways: { s: 13, t: 40 }, stopPeriodHeadways: { s: { amPeak: 13 }, t: { amPeak: 40 } }, headwayByPeriod: { amPeak: 13 },
  stopOwnDepartures: { s: { amPeak: 15 }, t: { amPeak: 5 } }, stopOwnPeriodHeadways: { s: { amPeak: 13 }, t: { amPeak: 40 } }, departuresByHour: { 6: 3, 7: 5, 8: 7 }, stopUneven, ...more,
} as Record<string, unknown> });
const card = (feature: ReturnType<typeof row>, stop: string) => buildStopRoutes({
  siblingIdsByAgency: { hamilton: new Set([stop]) }, routesByAgency: { hamilton: new Set(['41']) },
  layers: { hamilton: { type: 'FeatureCollection', features: [feature] } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period: 'amPeak' });

describe('keepUsedUneven (CIV-7566)', () => {
  it('keeps the mark a line gives its range for, and drops the one no line uses', () => {
    expect(marks.amPeak).toMatchObject({ low: 13, longest: 23 });
    // At t the row shows 40, slower than any number that fails; "toward" is never read there or at s.
    const feature = row({ s: { own: marks, toward: { amPeak: { low: 9, longest: 31 } } }, t: { own: { amPeak: { low: 20, longest: 44, upTo: 25 } } } });
    const before = [card(feature, 's'), card(feature, 't')];
    expect(before[0][0].branches[0].uneven).toEqual({ low: 13, longest: 23 });
    expect(keepUsedUneven([feature], 'hamilton')).toEqual({ marks: 3, kept: 1 });
    expect(feature.properties.stopUneven).toEqual({ s: { own: marks } });
    expect([card(feature, 's'), card(feature, 't')]).toEqual(before);
  });
  it('keeps the mark of a line that gives its trips instead', () => {
    const feature = row({ s: { own: { amPeak: { low: 0, longest: 90 } } } });
    expect(card(feature, 's')[0].branches[0].uneven).toBe('no number');
    expect(keepUsedUneven([feature], 'hamilton')).toEqual({ marks: 1, kept: 1 });
  });
  it('leaves nothing behind where no mark is used, and changes nothing else', () => {
    const feature = row({ t: { own: { amPeak: { low: 20, longest: 44, upTo: 25 } } } }), { stopUneven: _, ...rest } = structuredClone(feature.properties);
    expect(keepUsedUneven([feature], 'hamilton')).toEqual({ marks: 1, kept: 0 });
    expect(feature.properties).toEqual(rest);
  });
  it('a day with marks is not read for another day', () => {
    const saturday = row({ s: { own: marks } }, { day: 'Saturday', stopHeadways: { s: 40 }, stopPeriodHeadways: { s: { amPeak: 40 } }, headwayByPeriod: { amPeak: 40 }, stopOwnPeriodHeadways: { s: { amPeak: 40 } } });
    const weekday = row({ s: { own: { amPeak: { ...marks.amPeak!, upTo: 20 } } } });
    keepUsedUneven([weekday, saturday], 'hamilton');
    expect(weekday.properties.stopUneven).toBeDefined();
  });
  // CIV-6243 brings back lines the card leaves out; without the mark, one would give a number for buses that come unevenly.
  it('keeps the own mark of a row the card has no line for, and never its other one', () => {
    const none = { stopHeadways: { s: 13 }, stopPeriodHeadways: { s: { amPeak: 13 } }, stopOwnDepartures: { s: { amPeak: 15 }, t: {} }, stopOwnPeriodHeadways: { s: { amPeak: 13 } } };
    const feature = row({ t: { own: marks, toward: marks } }, none);
    expect(card(feature, 't').flatMap(route => route.branches)).toEqual([]);
    const before = card(feature, 's');
    expect(keepUsedUneven([feature], 'hamilton')).toEqual({ marks: 2, kept: 1 });
    expect(feature.properties.stopUneven).toEqual({ t: { own: marks } });
    expect([card(feature, 't').flatMap(route => route.branches), card(feature, 's')]).toEqual([[], before]);
  });
});
