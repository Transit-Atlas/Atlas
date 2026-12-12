import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FULL_PRECISION_KEYS, storedJson, storedMinutes } from '../storedJson';

// CIV-5206: routes read to the second stored float noise (a max gap of 13.000000000000057, an edge of 503.3333333333333).
describe('stored minute values keep 2 decimals (CIV-5206)', () => {
  it('rounds noise and thirds, and keeps whole numbers and halves', () => {
    expect(storedMinutes(13.000000000000057)).toBe(13);
    expect(storedMinutes(503.3333333333333)).toBe(503.33);
    expect(storedMinutes(8.399999999999977)).toBe(8.4);
    expect(storedMinutes(5.5)).toBe(5.5);
    expect(storedMinutes(17)).toBe(17);
    expect(storedMinutes(-0.0000001)).toBe(0);
  });

  it('rounds minute values at any depth and leaves places at full precision', () => {
    const feature = {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[-79.475411, 43.779605], [-79.47571, 43.77974]] },
      properties: {
        maxGapByPeriod: { midday: 13.000000000000057 },
        periodTopGaps: { amPeak: [16.999999999999943, 20.53333333333336] },
        stretchPeriodEdge: { amPeak: { from: 480.8333333333333 } },
        stopPositions: [0.0526, 0.09651],
        fullLine: [[-79.4836, 43.650041]],
      },
    };
    const out = JSON.parse(storedJson({ features: [feature], stops: [{ lat: 43.779605, lon: -79.475709, wait: 7.4999999999 }] }));
    expect(out.features[0].geometry.coordinates).toEqual(feature.geometry.coordinates);
    expect(out.features[0].properties).toEqual({
      maxGapByPeriod: { midday: 13 },
      periodTopGaps: { amPeak: [17, 20.53] },
      stretchPeriodEdge: { amPeak: { from: 480.83 } },
      stopPositions: [0.0526, 0.09651],
      fullLine: [[-79.4836, 43.650041]],
    });
    expect(out.stops[0]).toEqual({ lat: 43.779605, lon: -79.475709, wait: 7.5 });
    expect([...FULL_PRECISION_KEYS]).toEqual(expect.arrayContaining(['coordinates', 'stopPositions', 'lat', 'lon']));
  });

  it('writes every stored agency file through storedJson', () => {
    const src = readFileSync(new URL('../agencyFeeds.ts', import.meta.url), 'utf8');
    const ret = src.slice(src.indexOf('  return {\n    ...primary,'));
    const block = ret.slice(0, ret.indexOf('\n  };'));
    expect(block).toMatch(/geojson: storedJson\(/);
    expect(block.match(/storedJson\(/g)?.length).toBeGreaterThanOrEqual(8);
    expect(block).not.toMatch(/JSON\.stringify\(/);
  });
});
