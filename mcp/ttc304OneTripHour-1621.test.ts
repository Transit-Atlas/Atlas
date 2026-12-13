/**
 * Atlas-Internal#1621: TTC 304 Saturday 1-2 AM, route_frequency's hourly column read "every 9 min" (the gap from its one trip to
 * the next, after 2 AM) beside Late "no service". An hour with fewer than two trips where the column is read has no gap of its
 * own, so it reads its trips. Published rows from release-mxlfarou (route 304, Saturday).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hourlyFrequency } from './atlasData/branches';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-304-saturday-1621.json'), 'utf8')).map((f: { properties: unknown }) => f.properties);

describe('a one-trip hour reads its trips, not a gap (#1621)', () => {
  it('TTC 304 Saturday 1-2 AM has no "every" figure in any column', () => {
    const out = hourlyFrequency({ key: '304', name: '304', shortName: '304', longName: 'King', mode: 'Streetcar', rows }, 25 * 60, 26 * 60) as Array<{ byHour: Array<{ every: string }> }>;
    const words = out.flatMap(c => c.byHour.map(h => h.every));
    expect(words.some(w => /^every /.test(w))).toBe(false);
    expect(words).toContain('some trips (1), but no regular frequency');
  });
});
