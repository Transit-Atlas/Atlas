/**
 * Atlas-Internal#1513 (Round 5 AG4): route_frequency gives each direction's first and last trip, read from the same reading as the
 * whole-line span (serviceSpan over the direction's rows) and named as the route card names the directions. GO Lakeshore West
 * weekday: the last westbound trip leaves Union at 11:47 PM and the card's Late "until 12:23 AM" is that trip's departure at the
 * stretch's reference stop, so the two figures are one trip.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RouteRows } from './atlasData/routes';
import { directionSpansFor, cardLinesFor } from './atlasData/cardLines';
import { serviceSpan } from './atlasData/figures';
import { MCP_ANSWER_NOTES } from './answerNotes';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as RouteRows['rows'];
const route = { rows, shortName: 'LW' } as RouteRows;
const names: Record<string, string> = { UN: 'Union Station GO', AL: 'Aldershot GO', CL: 'Clarkson GO' };
const nameOf = (id: string) => names[id] ?? null;
const labels = { directionLabels: { '0': 'Westbound', '1': 'Eastbound' } };

describe('first and last trip per direction (#1513)', () => {
  const spans = directionSpansFor(route, labels, nameOf);

  it('gives one entry per direction, named as the card names it', () => {
    expect(spans.map(s => s.direction).sort()).toEqual(['Eastbound', 'Westbound']);
  });

  it('each direction reads the same serviceSpan the whole line does, over its own rows', () => {
    for (const [id, name] of [[0, 'Westbound'], [1, 'Eastbound']] as const) {
      const own = serviceSpan({ ...route, rows: rows.filter(r => r.directionId === id) });
      const got = spans.find(s => s.direction === name)!;
      expect([got.first, got.last]).toEqual([own!.first, own!.last]);
    }
  });

  it('westbound runs from 6:10 AM at Union to its last trip at 11:47 PM; eastbound ends 11:05 PM', () => {
    const west = spans.find(s => s.direction === 'Westbound')!;
    expect(west).toMatchObject({ first: '6:10 AM', last: '11:47 PM', from: 'Union Station GO' });
    expect(spans.find(s => s.direction === 'Eastbound')!.last).toBe('11:05 PM');
  });

  it('the whole line\'s last trip is the later of the directions\' lasts', () => {
    expect(serviceSpan(route)!.last).toBe('11:47 PM');
  });

  it('the card\'s Late "until 12:23 AM" is the same last trip\'s departure at the stretch\'s stop, given beside it', () => {
    const west = spans.find(s => s.direction === 'Westbound')!;
    expect(west.lastAtLineStop).toEqual({ stop: 'Clarkson GO', time: '12:23 AM (after midnight)' });
    const late = cardLinesFor(route, 'late', labels).find(d => d.direction === 'Westbound')!;
    expect(late.lines.some(l => l.value.endsWith('until 12:23 AM'))).toBe(true);
  });

  it('a one-direction route gets none', () => {
    expect(directionSpansFor({ ...route, rows: rows.filter(r => r.directionId === 0) }, labels, nameOf)).toEqual([]);
  });

  it('has its own note', () => {
    expect(MCP_ANSWER_NOTES.directionSpans).toContain('lastAtLineStop');
  });

  // #1576 (Ottawa 7: both directions "during the 5 AM hour" beside the route's 4:30 AM first): a direction's own first trip
  // from the timetable, by GTFS direction, replaces the card's hour, as the route's service.first does.
  it('takes each direction\'s own first trip from the timetable where it has one, before the card\'s 5 AM start', () => {
    const own = directionSpansFor(route, labels, nameOf, new Map([[0, { first: 4 * 60 + 30, mayBeNightTail: false, dayFirst: null }], [1, { first: null, mayBeNightTail: false, dayFirst: null }]]));
    expect(own.find(s => s.direction === 'Westbound')!.first).toBe('4:30 AM');
    expect(own.find(s => s.direction === 'Eastbound')!.first).toBe(spans.find(s => s.direction === 'Eastbound')!.first);
    // A later timetable first never replaces the card's exact one (the same rule as the whole line's).
    const later = directionSpansFor(route, labels, nameOf, new Map([[0, { first: 7 * 60, mayBeNightTail: false, dayFirst: null }]]));
    expect(later.find(s => s.direction === 'Westbound')!.first).toBe('6:10 AM');
  });
});
