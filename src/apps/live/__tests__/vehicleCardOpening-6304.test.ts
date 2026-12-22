import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { vehicleCardOpening } from '../liveVehicles/vehicleCardBack';

// CIV-6304 step 4 (Ryan: "Do we need to refactor anything in Studio to share code with the regular map?"): a vehicle's card
// opens by one rule on Live and Studio's Live (where it came from, and the camera's fly and focus), never typed twice.
const v = { id: 'b1', lat: 43.6, lon: -79.4 };

describe('vehicleCardOpening (CIV-6304)', () => {
  it('comes from the route only while its own route card is open; fly and focus share one time', () => {
    expect(vehicleCardOpening(v, true, 5)).toEqual({ from: 'route', fly: { lat: 43.6, lon: -79.4, ts: 5 }, focus: { id: 'b1', lat: 43.6, lon: -79.4, ts: 5 } });
    expect(vehicleCardOpening(v, false, 5).from).toBe('map');
  });
  it('every place that opens a vehicle card goes through it', () => {
    const files = ['../liveVehicles/useLiveMapActions.ts', '../LiveVehicles.tsx', '../../studio/useStudioLiveVehicles.ts'];
    for (const f of files) {
      const src = readFileSync(join(__dirname, f), 'utf8');
      expect(src, f).toContain('vehicleCardOpening(');
      expect(src, f).not.toMatch(/setVehicleFly\(\{ lat:/);
      expect(src, f).not.toMatch(/setFocusedVehicle\(\{ id: (?:v|vehicle)\.id/);
    }
  });
});
