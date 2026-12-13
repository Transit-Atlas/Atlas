import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { periodFigure, startPartwayRow } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';

// CIV-5058: since CIV-4956 the top of a route's range can be a "from X" row of buses that start partway, which is no part
// of the route. GO 12 weekday (release of 2026-12-11): PM peak "every 30–66 min", 66 from "from Dundas St. @ Hwy. 407 Park & Ride".
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-12-weekday-civ5058.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const go12 = { key: '12', name: '12', shortName: '12', longName: 'Niagara Falls / Burlington', mode: 'Bus', rows: FIXTURE.features.map(f => f.properties) } as unknown as RouteRows;

describe('a range topped by a start-partway row names that row (CIV-5058)', () => {
  it('names the card\'s "from" row instead of "the quietest part"', () => {
    const f = periodFigure(go12, 'pmPeak');
    expect(f.shown).toBe('every 30–66 min');
    expect(f.meaning).toBe('every 30 min on the busiest part of the route, every 66 min on the trips that start partway along it (the card\'s "from Dundas St. @ Hwy. 407 Park & Ride" row)');
  });
  it('names no row where no "from" row has the figure', () => {
    expect(startPartwayRow(go12, 'pmPeak', 66)).toBe('from Dundas St. @ Hwy. 407 Park & Ride');
    expect(startPartwayRow(go12, 'pmPeak', 30)).toBeNull();
    expect(startPartwayRow(go12, 'pmPeak', null)).toBeNull();
  });
});
