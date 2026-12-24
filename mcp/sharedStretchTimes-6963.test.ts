/** Atlas-Internal#2163 (CIV-6963): a shared stretch's schedule line gives the stretch's own first and last times, never a branch's. Rows from release-mxyshaqh. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardPeriodFor } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/shared-stretch-times-6963.json'), 'utf8')) as Record<string, RouteRows['rows']>;
const evening = (route: string) => cardPeriodFor({ rows: rows[route] }, 'evening', undefined, id => id);

describe("a shared stretch's own first and last times", () => {
  it('Centro Sy 68: to 10:27 PM at the stretch\'s stop, not 10:39 at one only the 168 serves', () => {
    const { schedule, cardLines } = evening('centroSy68');
    expect(schedule).toContain('Shared stretch: Every 80 min from 7 PM to 10:27 PM');
    expect(cardLines.find(d => d.lines[0].label === 'Shared stretch')?.readAt).toBe('331');
  });
  it('Bee-Line 2: the stretch runs past 11 PM, though a branch ends at 7:51', () => {
    expect(evening('beeline2').schedule).toContain('Shared stretch: Every 23 min from 7 PM to 11 PM');
  });
  it('Maryland 81 on Sunday: from 6 AM, since the stretch already runs, not from the first bus of a branch', () => {
    const { schedule } = cardPeriodFor({ rows: rows.maryland81 }, 'amPeak', undefined, id => id);
    expect(schedule).toContain('from 6 AM to 9 AM');
    expect(schedule).not.toContain('8:16 AM');
  });
  it('Maryland 53 on weekdays: southbound ends at the 1:12 AM bus, though nothing in that direction has both a first and a last', () => {
    const { schedule } = cardPeriodFor({ rows: rows.maryland53 }, 'late', undefined, id => id);
    expect(schedule).toContain('Every 70 min from 11 PM to 1:12 AM');
  });
});
