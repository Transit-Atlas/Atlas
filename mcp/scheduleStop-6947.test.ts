/** Atlas-Internal#2157 (CIV-6947): a time only the schedule line gives ("every 61 min from 3 PM to 6:29 PM") names the stop it is read at. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardPeriodFor } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';

// ABQ RIDE 52, Saturday (release-mxyshaqh).
const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/abqride-52-saturday-6947.json'), 'utf8')) as RouteRows['rows'];
const read = (nameOf: (id: string) => string | null) => cardPeriodFor({ rows }, 'pmPeak', undefined, nameOf);

describe("the stop a schedule line's own time is read at", () => {
  it('is named on the direction with that time, and not on one that only has the ends of the part of the day', () => {
    const { schedule, cardLines } = read(id => `stop ${id}`);
    expect(schedule).toBe('to Downtown: Every 61 min from 3 PM to 6:29 PM; to Coors & Rio Bravo: Every 60 min from 3 PM to 7 PM');
    const stretch = Object.values((rows[0] as unknown as { stretchMeta: Record<string, { refStop?: string; span?: { last: number } }> }).stretchMeta).find(s => s?.span?.last === 18 * 60 + 29);
    expect(cardLines.map(d => d.readAt)).toEqual([`stop ${stretch!.refStop}`, undefined]);
  });
  it('is left out where the stop has no name', () => {
    expect(read(() => null).cardLines.every(d => !('readAt' in d))).toBe(true);
  });
});
