/**
 * Transit-Atlas/Atlas-Internal#1595 (CIV-5164): King County E Line weekday southbound read last "8 PM" beside its own
 * lastAtLineStop of 4:09 AM: its rows stop counting at 8 PM, its trips run to 3:52 AM. Each direction's last, and the line's,
 * now come from the timetable as their first does. Kingston 2's "B - Bus Terminal" trips matched no row ("Bus Terminal"), and
 * both its directions had no name.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { directionSpansFor } from './atlasData/cardLines';
import { withTimetableLast } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as RouteRows['rows'];
const context = { directionLabels: { '0': 'Westbound', '1': 'Eastbound' } };
const names = () => null;

describe("each direction's last trip comes from the timetable too (#1595)", () => {
  it('a later timetable last replaces the one the rows read, an earlier one never does', () => {
    expect(withTimetableLast({ last: '8 PM' }, 1672)).toEqual({ last: '3:52 AM (after midnight)' });
    expect(withTimetableLast({ last: '3:49 AM (after midnight)' }, 1672)).toEqual({ last: '3:52 AM (after midnight)' });
    expect(withTimetableLast({ last: '11 PM' }, 1300)).toEqual({ last: '11 PM' });
    expect(withTimetableLast({ last: 'during the 11 PM hour' }, 1395)).toEqual({ last: '11:15 PM' });
    expect(withTimetableLast({ last: 'during the 11 PM hour' }, 1300)).toEqual({ last: 'during the 11 PM hour' });
    expect(withTimetableLast({ last: null }, 1300)).toEqual({ last: null });
    expect(withTimetableLast({ last: '8 PM' }, null)).toEqual({ last: '8 PM' });
  });

  it("a direction's last after its rows' last is the timetable's, the other direction's unchanged", () => {
    const before = directionSpansFor({ rows }, context, names);
    const spans = directionSpansFor({ rows }, context, names, new Map([['Union Station GO', [400, 1672]]]));
    expect(spans.find(s => s.direction === 'Eastbound')!.last).toBe('3:52 AM (after midnight)');
    expect(spans.find(s => s.direction === 'Westbound')).toEqual(before.find(s => s.direction === 'Westbound'));
  });

  it('a timetable headsign with a short branch prefix counts for its row', () => {
    const spans = directionSpansFor({ rows }, context, names, new Map([['B - Union Station GO', [250, 1672]]]));
    const east = spans.find(s => s.direction === 'Eastbound')!;
    expect([east.first, east.last]).toEqual(['4:10 AM', '3:52 AM (after midnight)']);
  });

  it('a direction the card names nowhere is named by where all its trips go', () => {
    const spans = directionSpansFor({ rows }, undefined, names);
    const heads = (d: number) => [...new Set(rows.filter(p => p && Number(p.directionId) === d).map(p => p!.headsign))];
    for (const [d, s] of spans.entries()) expect(s.direction).toBe(heads(d).length === 1 ? `to ${heads(d)[0]}` : null);
  });

  it("route_frequency's service span reads the timetable's last", () => {
    const src = (readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8') + readFileSync(join(import.meta.dirname, 'routeSpanTools.ts'), 'utf8'));
    expect(src).toMatch(/data\.withTimetableLast\(/);
  });
});
