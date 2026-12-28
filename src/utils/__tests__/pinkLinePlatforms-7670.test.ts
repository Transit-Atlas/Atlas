import { describe, expect, it } from 'vitest';
import { computeFrequencySegmentOverlay } from '../../../shared/frequencySegments';

// CIV-7670: CTA's Pink Line runs out and back as one trip, so each station has its two platforms at one place on the line: 12 toward the
// Loop and 10 toward 54th/Cermak on weekday evenings. The last three stops, in the Loop, read 10.
const stopOrder = ['30082', '30083', '40420', '30117', '30118', '40600', '40380', '40260', '40040'];
const stopPositions = [0.1, 0.1, 0.1, 0.4, 0.4, 0.4, 0.8, 0.9, 1];
const waits = [12, 10, 10, 12, 10, 10, 10, 10, 10];
const layers = (agencySlug: string, routeId: string) => ({
  [agencySlug]: {
    type: 'FeatureCollection' as const,
    features: [{
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: [[0, 0], [10, 0]] },
      properties: {
        agencySlug, routeId, directionId: 1, headsign: '54th/Cermak', day: 'Weekday', tier: '10', stopOrder, stopPositions,
        headwayByPeriod: { evening: 10 }, stopPeriodHeadways: Object.fromEntries(stopOrder.map((id, i) => [id, { evening: waits[i] }])),
      },
    }],
  },
});
const pieces = (agencySlug: string, routeId: string) => computeFrequencySegmentOverlay(layers(agencySlug, routeId), 'evening', 10)
  .segments.map(s => s.geometry.coordinates.map(([x]) => Number(x.toFixed(2))));

describe('the Pink Line at the 10-minute filter (CIV-7670)', () => {
  it('draws one piece, from half way before the first station with no slower platform: none where the platform toward the Loop is slower', () => {
    expect(pieces('cta', 'Pink')).toEqual([[6, 10]]);
  });
  it('leaves other lines as they were (CIV-7715)', () => {
    expect(pieces('cta', 'Brn').length).toBeGreaterThan(1);
  });
});
