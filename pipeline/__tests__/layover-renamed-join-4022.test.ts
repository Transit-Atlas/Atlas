import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { zipDir } from './fixtureZip';
import { agencyTestOptions } from './agencyTestOptions';

// CIV-4022: a trip renamed after its last open stop (its own last stop is a closed layover) joins the pattern that already
// carries that name. LA Metro 92 Saturday direction 1: 3 trips end at the closed "Terminal 28 - West Lot" and are named
// "Main / Olympic"; as their own pattern they won the Main / Olympic slot and the 6 trips that end there dropped (33 of 40
// trips shown). Fixture: route 92 Saturday direction 1 only, from the 2026-06-07 feed, columns trimmed.

describe('LA Metro 92: trips renamed off a closed layover join the same-named pattern (CIV-4022)', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-04T12:00:00') }); });
  afterAll(() => { vi.useRealTimers(); });

  it('Saturday direction 1 shows all 40 trips: Main / Olympic keeps its own 6 and gains the 3 renamed ones', async () => {
    const result = await processGtfsBuffer(await zipDir(resolve(__dirname, 'fixtures', 'lacmta-92-layover')), undefined, agencyTestOptions('lacmta'));
    const sat = JSON.parse(result.geojson).features.map((f: any) => f.properties)
      .filter((p: any) => p.stopId == null && !p.isCorridor && String(p.directionId) === '1' && p.day === 'Saturday');
    expect(sat.some((p: any) => p.headsign === 'Terminal 28 - West Lot')).toBe(false);
    // Before CIV-4022 the 04:27 trip (05:17 at Main / Olympic) also dropped (39); now every feed trip shows.
    expect(sat.reduce((n: number, p: any) => n + (p.departuresInDay ?? 0), 0)).toBe(40);
    const olympic = sat.filter((p: any) => p.headsign === 'Main / Olympic');
    expect(olympic).toHaveLength(1);
    expect(olympic[0].departuresInDay).toBe(9);
    expect(olympic[0].departuresByHour?.['5']).toBe(1);
  }, 60_000);
});
