import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

// CIV-5435 (accuracy first): TTC 47's "swaps" were late buses that lined up with a later trip its own bus ran. A run far off
// its own trip is reassigned only to a trip no other vehicle ran that service day; otherwise it stays on its own, late.
describe('a late bus is not a swap (CIV-5435)', () => {
  const src = readFileSync('scripts/live/segment-delay/runs.ts', 'utf8');
  it('records which vehicles ran each trip on each service date before matching runs', () => {
    expect(src.indexOf('const vehiclesOnTrip = new Map')).toBeGreaterThan(-1);
    expect(src.indexOf('const vehiclesOnTrip = new Map')).toBeLessThan(src.indexOf("for (const [key, samples] of runs) {\n  const rawTripId"));
  });
  it('skips, as a swap target, a trip another vehicle ran that day', () => {
    expect(src).toMatch(/if \(c\.trip_id === tripId \|\| !services\.includes\(c\.service_id\)\) continue;\s*\/\/ CIV-5435[^\n]*\n\s*if \(ranByAnother\(svcDate, c\.trip_id, vehicleId\)\) continue;/);
  });
});
