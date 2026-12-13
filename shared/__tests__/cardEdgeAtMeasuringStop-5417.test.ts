// CIV-5417 (Atlas-Internal#1689): the route card's "until" / "from" words read the stretch's measuring stop, as its number does and the
// settled rule says (CIV-3676). TransLink 99 eastbound to Commercial-Broadway, weekday Midday (release-mxlfarou): its drop-off-only
// last stop read "every 4 min until 9:18 AM, then every 16 min" while every 4 pass Heather St, steady.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { rowTrips } from '../rowTrips';
import { rowCardPeriodEdge } from '../measuringStop';

const row = JSON.parse(readFileSync(join(__dirname, '../../src/utils/__tests__/fixtures/translink-99-weekday-east-5417.json'), 'utf8')) as ShapeProperties;

describe('the card\'s edge words read the measuring stop (CIV-5417)', () => {
  it('TransLink 99 eastbound Midday: no "until 9:18 AM, then every 16" from the last stop', () => {
    expect(row.rowPeriodEdge?.midday).toMatchObject({ until: 558, then: 16 });
    expect(rowCardPeriodEdge(row, 'midday')).toBeUndefined();
    const t = rowTrips(row, 'midday', { branchReadings: true });
    expect(t.partPeriod ?? null).toBeNull();
    expect(t.value).toBe(4);
  });

  it('a measuring-stop edge is read where there is one', () => {
    const edge = { until: 600, every: 5, then: 12 };
    expect(rowCardPeriodEdge({ ...row, rowMeasuringStopEdge: { midday: edge } } as ShapeProperties, 'midday')).toEqual(edge);
  });

  it('with no field (older data) the row keeps its last-stop edge', () => {
    expect(rowCardPeriodEdge({ ...row, rowMeasuringStopEdge: undefined } as ShapeProperties, 'midday')).toMatchObject({ until: 558 });
  });
});
