import { describe, expect, it } from 'vitest';
import { buildStopRoutes, stopRowHeadway } from '../stopRoutes';
import ripta54json from '../../src/utils/__tests__/fixtures/ripta-54-weekday-dir0.json';

// CIV-5408: CIV-4832 B (Ryan, 2026-12-09: "a number only when 3 or more buses come there"; with fewer the row reads its trips and
// their hours). RIPTA 54 at Canal after Smith (17400), weekday, release-mxlfarou: Greystone's 1-2 buses there were counted on the
// route but had no row at all.
const ripta54 = ripta54json as unknown as GeoJSON.FeatureCollection;
const rows = (period: 'amPeak' | 'midday' | 'pmPeak') => buildStopRoutes({
  siblingIdsByAgency: { ripta: new Set(['17400']) }, routesByAgency: { ripta: new Set(['54']) }, layers: { ripta: ripta54 }, day: 'Weekday', period,
})[0].branches;

describe('a destination with 1 or 2 buses at the stop gets a row with words, no number (CIV-5408)', () => {
  it('midday: Greystone (2 buses there) has its row beside CCRI Lincoln (7)', () => {
    const b = rows('midday');
    expect(b.map(r => r.headsign)).toEqual(['Hospital District via CCRI Lincoln', 'Hospital District via Greystone']);
    const greystone = b[1];
    expect(stopRowHeadway(greystone, 'midday')).toBeNull();
    expect(greystone.tripsText).toMatch(/^1 trip|^2 trips/);
    expect(stopRowHeadway(b[0], 'midday')).toBe(45);
  });

  it('a period with none of its buses there gets no row (PM peak)', () => {
    expect(rows('pmPeak').map(r => r.headsign)).toEqual(['Hospital District via CCRI Lincoln']);
  });
});
