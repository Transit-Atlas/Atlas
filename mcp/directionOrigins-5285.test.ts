/**
 * CIV-5285 (Atlas-Internal#1644): GO Barrie weekday southbound starts at Allandale Waterfront (8 trips, the first at 5:13 AM),
 * Aurora (7) and Bradford (1), but route_frequency named the direction "from Aurora GO", whichever row came first. A direction
 * whose trips start at different stops now names each (origins) and no single from, by the same rule the card's "from A" row
 * labels use (rowsShareOrigin), so the MCP and the card agree.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RouteRows } from './atlasData/routes';
import { directionSpansFor } from './atlasData/cardLines';
import { directionOrigins, rowsShareOrigin } from '../shared/rowOriginLabel';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as RouteRows['rows'];
const names: Record<string, string> = { UN: 'Union Station GO', AL: 'Aldershot GO', CL: 'Clarkson GO' };
const nameOf = (id: string) => names[id] ?? null;
const labels = { directionLabels: { '0': 'Westbound', '1': 'Eastbound' } };

// A copy of an eastbound row that starts at Clarkson: the direction's trips now start at two stops.
const east = rows.find(r => r.directionId === 1 && r.stopOrder?.length)!;
const mixed = [...rows, { ...east, stopOrder: ['CL', ...east.stopOrder!.slice(1)] }] as RouteRows['rows'];

describe('a direction whose trips start at different stops (#1644)', () => {
  it('directionOrigins gives each first stop once, in row order', () => {
    expect(directionOrigins(rows.filter(r => r.directionId === 1))).toEqual(['AL']);
    expect(directionOrigins(mixed.filter(r => r.directionId === 1))).toEqual(['AL', 'CL']);
  });

  it('names each start and no single from', () => {
    const span = directionSpansFor({ rows: mixed, shortName: 'LW' } as RouteRows, labels, nameOf).find(s => s.direction === 'Eastbound')!;
    expect(span.from).toBeNull();
    expect(span.origins).toEqual(['Aldershot GO', 'Clarkson GO']);
  });

  it('a direction with one start keeps its from and gets no origins', () => {
    const spans = directionSpansFor({ rows, shortName: 'LW' } as RouteRows, labels, nameOf);
    expect(spans.find(s => s.direction === 'Westbound')).toMatchObject({ from: 'Union Station GO' });
    expect(spans.find(s => s.direction === 'Eastbound')).toMatchObject({ from: 'Aldershot GO' });
    expect(spans.every(s => s.origins === undefined)).toBe(true);
  });

  it('agrees with the card: several origins exactly where the card labels its rows "from A"', () => {
    for (const set of [rows, mixed]) for (const d of [0, 1]) {
      const own = set.filter(r => r.directionId === d);
      expect(directionOrigins(own).length > 1).toBe(!rowsShareOrigin(own));
    }
  });
});
