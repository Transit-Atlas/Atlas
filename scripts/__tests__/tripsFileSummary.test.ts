import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countTrips, tripsFileTotals } from '../feeds/trips-file-summary';

describe('trips-file summary (CIV-3130)', () => {
  it('counts trips and those carrying their last stop id', () => {
    const json = JSON.stringify({ t1: { d: 0, h: 'Broadview', e: '14016' }, t2: { d: 1, h: null }, t3: { d: 0, h: 'X', e: '' } });
    expect(countTrips(json)).toEqual({ trips: 3, withLastStop: 1 });
  });
  it('totals the agencies, with a live total only when every live size is known', () => {
    const a = { slug: 'ttc', trips: 10, withLastStop: 9, bytes: 900, liveBytes: 800 };
    const b = { slug: 'go', trips: 4, withLastStop: 4, bytes: 300, liveBytes: null };
    expect(tripsFileTotals([a])).toMatchObject({ agencies: 1, trips: 10, withLastStop: 9, bytes: 900, liveBytes: 800 });
    const both = tripsFileTotals([a, b]);
    expect(both).toMatchObject({ agencies: 2, trips: 14, withLastStop: 13, bytes: 1200, liveBytes: null });
    expect(both.rows.map(r => r.slug)).toEqual(['go', 'ttc']);
  });
});

it('a dry run never asks storage for each live file (CIV-7818)', () => {
  const line = readFileSync('.github/workflows/rebuild-release.yml', 'utf8').split('\n').find(l => l.includes('trips-file-summary.ts'))!;
  expect(line).toContain('--no-live');
});
