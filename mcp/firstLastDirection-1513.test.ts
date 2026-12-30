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

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as RouteRows['rows'];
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

  it('and is the last bus people can board there, not where the last trip gets in, while the line still runs past the direction\'s last (LIRR 1 on Sunday: 1:36, not 1:42; CIV-7530)', () => {
    const at = (last: number, stop = 'CL') => directionSpansFor(route, labels, nameOf, null, null, null, null, { boarded: () => ({ last, stop }) } as never).find(s => s.direction === 'Westbound')!.lastAtLineStop;
    expect(at(1440 + 15)).toEqual({ stop: 'Clarkson GO', time: '12:15 AM (after midnight)' });
    expect(at(1440 + 23)).toEqual({ stop: 'Clarkson GO', time: '12:23 AM (after midnight)' });
    // Before the direction's own last, or read at another stop, it explains nothing.
    expect(at(1380)).toBeUndefined();
    expect(at(1440 + 15, 'UN')).toBeUndefined();
    expect(at(Infinity)).toBeUndefined();
  });

  it('a one-direction route gets none', () => {
    expect(directionSpansFor({ ...route, rows: rows.filter(r => r.directionId === 0) }, labels, nameOf)).toEqual([]);
  });

  it('has its own note', () => {
    expect(MCP_ANSWER_NOTES.directionSpans).toContain('lastAtLineStop');
  });
});
