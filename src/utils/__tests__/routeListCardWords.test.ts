import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { routeListCellText } from '../../../shared/effectiveHeadway';
import { routeListDisplay, routeListFilterDisplay } from '../../../shared/routeListDisplay';
import oc6json from './fixtures/octranspo-6-weekday.json';
import mbta65json from './fixtures/mbta-65-weekday.json';

// OC Transpo 6 Rockcliffe, weekday (public release, per-stop fields left out).
const oc6Features = (oc6json as unknown as GeoJSON.FeatureCollection).features;
const oc6 = oc6Features.map(f => f.properties as unknown as ShapeProperties);

// CIV-1300 (#1311, Ryan "1"): lists and agency pages read the route card's own words, never a worst wait as "every N".
describe('route lists read the card\'s words for an unsteady period', () => {
  it('OC Transpo 6 weekday midday: the card reads "every 15 min, with one 32 min gap", and so does the list (was "every 32")', () => {
    expect(routeListFilterDisplay(oc6, 'midday').headway).toBe(32);
    const list = routeListDisplay(oc6, 'midday');
    expect(list).toMatchObject({ headway: 15, colorHeadway: 32, edgeText: 'every 15 min, with one 32 min gap' });
    expect(routeListCellText(list, true)).toBe('every 15 min, with one 32 min gap');
  });
});


// #1684: MBTA 65 weekday (local main run pinned to 2026-11-19, per-stop fields left out).
const mbta65 = (mbta65json as unknown as GeoJSON.FeatureCollection).features.map(f => f.properties as unknown as ShapeProperties);

describe('a list range reads the number of a row whose words name a time (#1684)', () => {
  // The other direction from 6:39 AM too: with its real 5:10 AM start, the time is one direction's only (CIV-6933, below).
  const together = mbta65.map(p => {
    const main = p.stretchMeta?.main;
    if (p.directionId !== 1 || !main?.departuresByHour) return p;
    const departuresByHour = Object.fromEntries(Object.entries(main.departuresByHour).filter(([hour]) => Number(hour) >= 7));
    return { ...p, stretchMeta: { ...p.stretchMeta, main: { ...main, span: { ...main.span, first: 420 }, departuresByHour } } } as ShapeProperties;
  });
  it('MBTA 65 weekday AM peak: the Brighton Center row reads "every 16 min from 6:39 AM"; the list range is 8–16 (was 8–14)', () => {
    const list = routeListDisplay(together, 'amPeak');
    expect([list.sharedHeadway, list.headway]).toEqual([8, 16]);
    // CIV-2969 (Ryan 2026-12-02, "1"): the map colours the route a tier slower for that late start, so the row names it.
    expect(routeListCellText(list)).toBe('every 16 min from 6:39 AM');
  });
  it('MBTA 65 as it runs, the other way since 5:10 AM: no time, and the range ends at the map\'s figure (CIV-6933, CIV-2967)', () => {
    const list = routeListDisplay(mbta65, 'amPeak');
    expect([list.sharedHeadway, list.headway, list.edgeText]).toEqual([8, 28, undefined]);
  });
});

// CIV-3194 (#1945, Ryan 2026-11-28 "1"; supersedes CIV-2228 / #1771's "always the slower"): when a period's service changes
// partway ("every 4 min until 9:17 AM, then every 6 min"), the list's number alone is the slower one only where the slow part
// changes the map's colour. Published release release-mwurc2jb, per-stop fields left out.
import stm1json from './fixtures/stm-1-weekday.json';
import cta53json from './fixtures/cta-53-saturday.json';
const rowsOf = (fc: unknown) => (fc as GeoJSON.FeatureCollection).features.map(f => f.properties as unknown as ShapeProperties);

describe('a change partway through a period reads the slower number only where it changes the map colour (CIV-3194)', () => {
  it('STM 1 weekday midday reads "every 4 min": its later every 6 keeps the map at 10', () => {
    expect(routeListCellText(routeListDisplay(rowsOf(stm1json), 'midday'))).toBe('every 4 min');
  });
  // #1825: with the branch readings always on, Ford City's row reads its own "every 18 min until 12:13 AM", so its number is 18, not 20.
  // CIV-5403 (Ryan, 2026-12-13, "1 and next"): the range's fast end (Ford City's 18) runs only until 12:13 AM, so the list keeps its "until".
  it('CTA 53 Saturday late reads "every 18 min until 12:13 AM, then every 31 min" (was "every 18–31"; every 7 only until 11:33 PM, then every 31)', () => {
    expect(routeListCellText(routeListDisplay(rowsOf(cta53json), 'late'))).toBe('every 18 min until 12:13 AM, then every 31 min');
  });
});
