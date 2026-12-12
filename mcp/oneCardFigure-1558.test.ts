/**
 * Transit-Atlas/Atlas-Internal#1558 (West Coast Express at Waterfront: the stop card's "every 35" beside thisRoute's "every 38"
 * for the same five trains, and the route card's "every 35 min from 4:19 PM" though the first train leaves Waterfront at 3:50).
 * The one-route reading gives counts only where the card has the route's row (the card's figure is the frequency), and a card
 * line with a clock time names the stop it is read at.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allRoutesReading } from './tripData';
import { cardLinesFor } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';
import { MCP_ANSWER_NOTES } from './answerNotes';

// Waterfront's five eastbound trains on a weekday (GTFS, 2026-12-15): 3:50, 4:20, 4:50, 5:30 and 6:20 PM.
const wce = [{ towards: ['Mission City'], starts: [950, 980, 1010, 1050, 1100] }];

describe('one figure per stop and route (#1558)', () => {
  it('the one-route reading gives trips and departures only, never its own frequency, where the card has a row', () => {
    const r = allRoutesReading(wce, true, true);
    const pm = r.stops[0].periods['PM peak (3–7 PM)'] as Record<string, unknown>;
    expect(pm).toEqual({ trips: 5, departures: 5 });
    expect(r.rule).toMatch(/stop card's figure/);
  });

  it('keeps its own frequency where the card has no row for the route (the reading is then the only figure)', () => {
    const pm = allRoutesReading(wce, true, false).stops[0].periods['PM peak (3–7 PM)'] as Record<string, unknown>;
    expect(pm.every).toBeDefined();
  });

  it('a card line with a clock time names the stop it is read at', () => {
    const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as RouteRows['rows'];
    const names: Record<string, string> = { UN: 'Union Station GO', AL: 'Aldershot GO', CL: 'Clarkson GO' };
    const late = cardLinesFor({ rows }, 'late', { directionLabels: { '0': 'Westbound', '1': 'Eastbound' } }, id => names[id] ?? null);
    const west = late.find(d => d.direction === 'Westbound')!;
    expect(west.lines.some(l => /\d (AM|PM)/.test(l.value))).toBe(true);
    expect(west.readAt).toBe('Clarkson GO');
    expect(MCP_ANSWER_NOTES.cardLines).toContain('readAt');
  });
});
