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

  it('no trips at the measuring stop in a period: the stop most trips pass (CIV-5405) before the last stop', () => {
    const last = { until: 1200, every: 20, then: 40 };
    const sub = { until: 1188, every: 20, then: 40, stop: 'S1' };
    // A period the measuring stop has no reading for, so the card falls back.
    const periods = ['early', 'am', 'midday', 'pm', 'evening', 'late', 'overnight'] as const;
    const k = periods.find(q => rowCardPeriodEdge({ ...row, rowMeasuringStopEdge: {}, rowPeriodEdge: { [q]: last } } as unknown as ShapeProperties, q as never) === last);
    expect(k).toBeDefined();
    const withSub = { ...row, rowMeasuringStopEdge: {}, rowPeriodEdge: { [k!]: last }, rowSubstituteEdge: { [k!]: sub } } as unknown as ShapeProperties;
    expect(rowCardPeriodEdge(withSub, k as never, { substitute: true })).toEqual(sub);
    // Words only: the steadiness rule behind the map filter (rowHeadwayRules) reads without the stand-in, so the map doesn't move.
    expect(rowCardPeriodEdge(withSub, k as never)).toEqual(last);
  });

  it('with no field (older data) the row keeps its last-stop edge', () => {
    expect(rowCardPeriodEdge({ ...row, rowMeasuringStopEdge: undefined } as ShapeProperties, 'midday')).toMatchObject({ until: 558 });
  });
});
