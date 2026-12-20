import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// CIV-6060 (#1873): TTC 133 southbound (direction 0) is read at 1379. The middle stop, 11597, is skipped by the version
// without Centenary Hospital, which runs the whole weekday AM peak, so that period had no figure though a bus came every 12.
// Dry run 50573320848: at 1379 the AM peak reads every 12, which GTFS confirms (15 departures, every trip serves 1379).
describe('TTC 133 reference stop (CIV-6060)', () => {
  it('keeps the override at 1379 for direction 0', () => {
    const ttc = JSON.parse(readFileSync(resolve(__dirname, '../../config/agencies/ttc.json'), 'utf8'));
    const entry = (ttc.refStopOverrides ?? []).find((o: { routeShortName: string; directionId: number }) => o.routeShortName === '133' && o.directionId === 0);
    expect(entry?.stopId).toBe('1379');
  });
});
