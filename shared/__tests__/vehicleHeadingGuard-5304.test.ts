// CIV-5304 (Ryan: "why are vehicles here circle but other routes use a arrow idgi"): a Live vehicle points along the feed's
// bearing, else its directional shape's heading, else the way it moved; a dot only when none is known. Every marker reads
// the one function.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { movedBearing, vehicleHeading } from '../liveHeading';
import { inferLiveDirection } from '../liveDirection';

describe('vehicleHeading (CIV-5304)', () => {
  it('takes the feed, then the shape, then the movement', () => {
    expect(vehicleHeading({ bearing: 90, shapeBearing: 0, movedBearing: 180 })).toBe(90);
    expect(vehicleHeading({ bearing: null, shapeBearing: 10, movedBearing: 180 })).toBe(10);
    expect(vehicleHeading({ bearing: null, shapeBearing: null, movedBearing: 180 })).toBe(180);
    expect(vehicleHeading({ bearing: null })).toBeNull();
    expect(vehicleHeading({ bearing: -1, shapeBearing: NaN })).toBeNull();
  });
  it('a move north reads 0, jitter reads nothing', () => {
    expect(movedBearing({ lat: 43.8, lon: -79.42 }, { lat: 43.801, lon: -79.42 })).toBeCloseTo(0, 0);
    expect(movedBearing({ lat: 43.8, lon: -79.42 }, { lat: 43.80001, lon: -79.42 })).toBeNull();
  });
  it('a vehicle on a northbound shape gets its heading', () => {
    const shape = { type: 'Feature' as const, properties: { directionId: 0, headsign: 'North' }, geometry: { type: 'LineString' as const, coordinates: [[-79.42, 43.80], [-79.42, 43.82]] } };
    const m = inferLiveDirection({ lat: 43.81, lon: -79.42, bearing: null, directionId: null, headsign: null }, [shape]);
    expect(m.shapeBearing).toBeCloseTo(0, 0);
  });
});

describe('every Live marker uses vehicleHeading', () => {
  const read = (p: string) => readFileSync(resolve(__dirname, '..', '..', p), 'utf8');
  it('the map layer and the HTML marker', () => {
    for (const f of ['src/components/Interval/map/useLiveVehiclesLayer.ts', 'src/lib/mapHtml.ts']) {
      const src = read(f);
      expect(src).toMatch(/vehicleHeading\(/);
      expect(src).not.toMatch(/\bv(?:ehicle)?\.bearing\b/);
    }
  });
});
