/**
 * #710: a part-week route's summary names its weekdays, so MCP answers can say them; a route
 * whose rows carry no weekdayDays (older data, or Saturday/Sunday) names none.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import { type RouteRows, summarize } from './atlasData/routes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-52-saturday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const rows = FIXTURE.features.map(f => f.properties as unknown as ShapeProperties);

const routeRows = (withDays: boolean): RouteRows => ({
  key: '52',
  name: String(rows[0].routeShortName ?? '52'),
  shortName: String(rows[0].routeShortName ?? ''),
  longName: rows[0].routeLongName ?? null,
  mode: 'bus',
  rows: withDays ? rows.map(r => ({ ...r, weekdayDays: ['Thursday', 'Friday'] })) : rows,
});

describe('MCP route summaries name part-week weekdays (#710)', () => {
  it('carries the weekdays from the route rows', () => {
    expect(rows.length).toBeGreaterThan(0);
    expect(summarize(routeRows(true), 'ttc').weekdayDays).toEqual(['Thursday', 'Friday']);
  });

  it('names none where the rows publish no weekdays', () => {
    expect(summarize(routeRows(false), 'ttc').weekdayDays).toBeUndefined();
  });
});
