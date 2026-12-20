import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { diffStopCards, loadStopCardCode, ROUTE_LIST_ROW, stopCardRows } from '../audit/stopCardDiffs.js';

// CIV-6400: ABQ Ride route 11 (4340) on Saturday, with its stop point at 1587 (Lomas @ University) and that stop's edges,
// cut from release-mxuic1o6. The app's stop card lists 11 there for 6–9 AM as "Irregular" (trips, no number); the compare
// read it as "no row", which sent two fixes after a route the card never dropped.
const fixture = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/abqride-11-saturday-1587.json'), 'utf8'));

describe('the compare builds the stop card\'s route list (CIV-6400)', () => {
  it('ABQ Ride 11 on Saturday 6–9 AM at stop 1587 reads "Irregular", as the card lists it', async () => {
    const code = await loadStopCardCode();
    const rows = stopCardRows(code, 'abqride', fixture.agency.features, fixture.stopEdges);
    expect(rows.get(`11|Saturday|amPeak|${ROUTE_LIST_ROW}`)?.get('1587')).toEqual({ figure: null, words: 'Irregular' });
    expect(rows.get('11|Saturday|amPeak|Downtown')?.get('1587')).toBeUndefined();
  });

  it('a route-list row that goes missing shows as a change, never as no change', async () => {
    const code = await loadStopCardCode();
    const withList = stopCardRows(code, 'abqride', fixture.agency.features, fixture.stopEdges);
    const without = stopCardRows({ ...code, periodBits: undefined }, 'abqride', fixture.agency.features, fixture.stopEdges);
    const found = diffStopCards('abqride', withList, without);
    expect(found.diffs).toContainEqual(expect.objectContaining({ where: `11 Saturday to ${ROUTE_LIST_ROW}, amPeak`, base: 'no figure, Irregular', change: 'no row' }));
  });
});
