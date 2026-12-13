/**
 * Transit-Atlas/Atlas-Internal#1606 (CIV-5174): Kingston 2 "to Bus Terminal" read first 4:42 AM and last 11:54 PM from the
 * timetable but kept its row's one break (7:42-10:57 PM): the row saw only two of its four trips. Where the timetable sets a
 * direction's first or last, its breaks are read from the same starts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { directionSpansFor, startBreaks } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as RouteRows['rows'];
const context = { directionLabels: { '0': 'Westbound', '1': 'Eastbound' } };

describe("a direction's breaks match its timetable first and last (#1606)", () => {
  it('a break is a run of empty clock hours between two starts', () => {
    expect(startBreaks([282, 1170, 1377, 1434])).toEqual(['4:42 AM–7:30 PM', '7:30 PM–10:57 PM']);
    expect(startBreaks([360, 400, 450, 500])).toEqual([]);
    expect(startBreaks([])).toEqual([]);
  });

  it('reads them from the starts only where the timetable moved the first or last', () => {
    const before = directionSpansFor({ rows }, context, () => null);
    const moved = directionSpansFor({ rows }, context, () => null, new Map([['Union Station GO', [250, 1170, 1434]]]));
    expect(moved.find(s => s.direction === 'Eastbound')!.breaks).toEqual(['4:10 AM–7:30 PM', '7:30 PM–11:54 PM']);
    expect(moved.find(s => s.direction === 'Westbound')).toEqual(before.find(s => s.direction === 'Westbound'));
  });
});
