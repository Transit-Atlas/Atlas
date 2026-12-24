import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../../shared/cardTypes';
import { headwayToTierColor } from '../../../shared/colors';
import { compareSide } from '../../../shared/effectiveHeadway';
import { routeListDisplay, routeListFilterDisplay } from '../../../shared/routeListDisplay';
import translink394 from './fixtures/translink-394-weekday-7036.json';

/** Atlas-Internal#2196 (CIV-5966: the list's dot keeps the map's colour). Rows from the published release, cut to the fields read. */
const rows = translink394 as unknown as ShapeProperties[];

describe('a route list dot is grey where the map has no number (#2196)', () => {
  it('TransLink 394 weekday 6 to 9 AM keeps its words beside a grey dot', () => {
    expect(routeListFilterDisplay(rows, 'amPeak').headway).toBeNull();
    const list = routeListDisplay(rows, 'amPeak');
    expect(list.edgeText).toMatch(/^every 31 min until/);
    expect(list.headway).toBe(31);
    expect(headwayToTierColor(list.colorHeadway ?? list.headway)).toBe(headwayToTierColor(null));
  });
  it('a compare row keeps the number: the grey is only the dot', () => {
    const list = routeListDisplay(rows, 'amPeak');
    expect(compareSide({ ...list, edge: { ...list.edge!, before: 95 } }).headway).toBe(31);
  });
});
