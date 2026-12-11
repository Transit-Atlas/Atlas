import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fixStopCoordinates, type StopCoordinateFix } from '../stop-coordinate-fixes.js';
import type { GtfsData } from '../../../types/gtfs.js';

const stop = (stop_id: string, stop_lat: string, stop_lon: string) => ({ stop_id, stop_name: stop_id, stop_lat, stop_lon });

// Brownsville Metro's TL-822 as its feed publishes it (#2056), beside a neighbouring downtown stop.
const feed = (lon = '97.4929880000'): GtfsData => ({
  stops: [stop('TL-821', '25.9105000000', '-97.4950000000'), stop('TL-822', '25.9120150000', lon)],
} as unknown as GtfsData);
const brownsville = JSON.parse(readFileSync(new URL('../../../config/agencies/brownsville.json', import.meta.url), 'utf8')) as { stopCoordinateFixes: StopCoordinateFix[] };

describe('hand-checked stop position fixes (CIV-3660)', () => {
  it("puts Brownsville's TL-822 back in downtown Brownsville and leaves every other stop as published", () => {
    const { gtfs, fixed, stale } = fixStopCoordinates(feed(), brownsville.stopCoordinateFixes);
    expect(fixed).toBe(1);
    expect(stale).toEqual([]);
    expect(gtfs.stops.map(s => [s.stop_id, s.stop_lat, s.stop_lon])).toEqual([
      ['TL-821', '25.9105000000', '-97.4950000000'],
      ['TL-822', '25.9120150000', '-97.4929880000'],
    ]);
  });

  it('only flips the sign: the fixed stop keeps the published digits', () => {
    for (const f of brownsville.stopCoordinateFixes) {
      expect(f.toLat).toBe(f.fromLat);
      expect(f.toLon).toBe(`-${f.fromLon}`);
    }
  });

  it('leaves a feed that fixed the stop itself as published, and reports the entry as stale', () => {
    const { gtfs, fixed, stale } = fixStopCoordinates(feed('-97.4929880000'), brownsville.stopCoordinateFixes);
    expect(fixed).toBe(0);
    expect(stale).toEqual(brownsville.stopCoordinateFixes);
    expect(gtfs.stops[1].stop_lon).toBe('-97.4929880000');
  });
});
