// CIV-7591 with CIV-7590: the build marks a stop whose times are the measuring stop's from every bus that comes, so where some end there the mark goes.
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { rowOwnEdgeAtStop } from '../stopEdgeWords';
import { rowLeavingFrom } from '../stopLeavingValues';

/** Every 60 min until 9:23 PM at the measuring stop M, and marked the same at S, where the 9:23 ends and the last bus people can board is the 8:23. */
const row = (edges: object) => ({
  agencySlug: 'x', routeId: '1', day: 'Weekday', rowMeasuringStopEdge: { evening: { every: 60, until: 1283 } }, stopPeriodHeadways: { S: { evening: 60 } },
  stopPeriodEdges: { S: { same: ['midday', 'evening'] } }, stopOwnDepartures: { S: { evening: 3 } },
  stopLeavingValues: { S: { trips: { evening: 2 }, periods: { evening: 60 }, edges } },
}) as unknown as ShapeProperties;
const WORDS = 'every 60 min until 9:23 PM';

describe('the "same times" mark where some buses end', () => {
  it('goes for the part of the day when they do, and stays for the others', () => {
    expect(rowLeavingFrom(row({ evening: [1163, 1223, 2] }), ['S'], 'evening').stopPeriodEdges?.S?.same).toEqual(['midday']);
  });
  it('so the line never names the bus that ends there', () => {
    const p = rowLeavingFrom(row({ evening: [1163, 1223, 2] }), ['S'], 'evening');
    expect(rowOwnEdgeAtStop(p, 'evening', 'S', WORDS)?.until).not.toBe(1283);
  });
  it('legitimate: where none end then, the marked times still show', () => {
    const p = rowLeavingFrom(row({ midday: [600, 660, 2] }), ['S'], 'evening');
    expect(p.stopPeriodEdges?.S?.same).toEqual(['evening']);
    expect(rowOwnEdgeAtStop(p, 'evening', 'S', WORDS)?.until).toBe(1283);
  });
});
